import unittest
from contextlib import ExitStack
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import requests
import responses
from requests.exceptions import ConnectionError, HTTPError, ReadTimeout

from webapp.app import (
    app,
    build_job_application_questions,
    is_remote,
    job_details,
)


class TestIsRemote(unittest.TestCase):
    def test_is_remote(self):
        self.assertTrue(is_remote({"location": None}))
        self.assertTrue(is_remote({"location": "Home Based - EMEA"}))
        self.assertFalse(is_remote({"location": "Paris, France"}))


class TestJobApplicationQuestions(unittest.TestCase):
    def test_builds_form_model_from_v3_questions(self):
        questions = [
            {
                "answer_type": "short_text",
                "description": None,
                "label": "First name",
                "name": "first_name",
                "private": False,
                "required": True,
            },
            {
                "answer_type": "short_text",
                "description": "Include the country code",
                "label": "Phone Number",
                "name": "phone_number",
                "private": True,
                "required": False,
            },
            {
                "answer_type": "boolean",
                "description": None,
                "label": "Can you travel?",
                "name": "question_1",
                "options": [],
                "private": False,
                "required": True,
            },
            {
                "answer_type": "multi_select",
                "description": None,
                "label": "Regions",
                "name": "question_2",
                "options": [
                    {"id": 10, "label": "Americas"},
                    {"id": 20, "label": "EMEA"},
                ],
                "private": False,
                "required": False,
            },
            {
                "answer_type": "hidden",
                "label": "Internal value",
                "name": "internal_value",
            },
        ]

        result = build_job_application_questions(questions)

        self.assertEqual(
            [question["submission_name"] for question in result],
            ["first_name", "phone", "question_1", "question_2[]"],
        )
        self.assertEqual(result[1]["label"], "Phone")
        self.assertTrue(result[1]["private"])
        self.assertEqual(
            result[2]["options"],
            [
                {"value": 0, "label": "No"},
                {"value": 1, "label": "Yes"},
            ],
        )
        self.assertTrue(result[3]["multiple"])
        self.assertEqual(
            result[3]["options"],
            [
                {"value": 10, "label": "Americas"},
                {"value": 20, "label": "EMEA"},
            ],
        )

    def test_rejects_unknown_v3_question_type(self):
        with self.assertRaisesRegex(ValueError, "unsupported Harvest V3"):
            build_job_application_questions(
                [
                    {
                        "answer_type": "future_type",
                        "label": "Future question",
                        "name": "question_3",
                    }
                ]
            )

    def test_job_template_renders_form_model_and_omits_missing_date(self):
        job = {
            "active": True,
            "first_published_at": None,
            "id": 1234,
            "live": True,
            "questions": [
                {
                    "answer_type": "multi_select",
                    "description": None,
                    "label": "Regions",
                    "name": "question_2",
                    "options": [
                        {"id": 10, "label": "Americas"},
                        {"id": 20, "label": "EMEA"},
                    ],
                    "private": True,
                    "required": True,
                }
            ],
            "skills": [],
            "title": "Test role",
        }
        harvest = MagicMock()
        harvest.get_job_post.return_value = job
        greenhouse = MagicMock()
        greenhouse.get_vacancy.return_value = MagicMock(
            content="<p>Job content</p>",
            location="Home based - Worldwide",
        )

        with app.test_request_context("/careers/1234/test-role"):
            response = job_details(MagicMock(), greenhouse, harvest, "1234")
            rendered = response.get_data(as_text=True)

        self.assertIn('name="question_2[]"', rendered)
        self.assertIn('<option value="10">Americas</option>', rendered)
        self.assertIn('<option value="20">EMEA</option>', rendered)
        self.assertNotIn('"datePosted"', rendered)


class TestJobApplicationSubmission(unittest.TestCase):
    submit_url = (
        "https://boards-api.greenhouse.io/v1/boards/Canonical/jobs/1234"
    )

    def setUp(self):
        self.client = app.test_client()

        stack = ExitStack()
        self.addCleanup(stack.close)
        stack.enter_context(patch.dict(app.config, {"TESTING": True}))
        stack.enter_context(patch("webapp.greenhouse.GREENHOUSE_DEBUG", False))
        self.job_post = stack.enter_context(
            patch(
                "webapp.app.HarvestV3.get_job_post",
                side_effect=lambda job_id: {
                    "id": job_id,
                    "active": True,
                    "live": True,
                    "questions": [],
                    "skills": [],
                    "title": "Test role",
                },
            )
        )
        stack.enter_context(
            patch(
                "webapp.app.Greenhouse.get_vacancy",
                return_value=SimpleNamespace(
                    content="<p>Test role</p>", location="Paris, France"
                ),
            )
        )
        self.verify_captcha = stack.enter_context(
            patch("webapp.app.verify_recaptcha", return_value=True)
        )

    def submit(self):
        return self.client.post(
            "/careers/1234",
            data={"first_name": "Test", "recaptcha_token": "test-token"},
            content_type="multipart/form-data",
        )

    def test_transport_failure_shows_unconfirmed_submission(self):
        for error, status in ((ReadTimeout, 504), (ConnectionError, 503)):
            with (
                self.subTest(error=error.__name__),
                responses.RequestsMock() as http,
            ):
                http.post(self.submit_url, body=error("mock failure"))

                response = self.submit()

                self.assertEqual(response.status_code, status)
                self.assertTrue(response.cache_control.no_store)
                self.assertIn(b"Submission not confirmed", response.data)
                self.assertNotIn(b"mock failure", response.data)
                self.assertNotIn(b"has been received", response.data)
                self.assertEqual(len(http.calls), 1)

    def test_lookup_failure_does_not_send_application(self):
        upstream = requests.Response()
        upstream.status_code = 500
        self.job_post.side_effect = HTTPError(response=upstream)

        with (
            patch.dict(app.config, {"PROPAGATE_EXCEPTIONS": False}),
            responses.RequestsMock() as http,
        ):
            response = self.submit()

            self.assertEqual(response.status_code, 502)
            self.assertTrue(response.cache_control.no_store)
            self.assertIn(
                b"Your application was not submitted.", response.data
            )
            self.assertIn(b'href="/careers/1234"', response.data)
            self.verify_captcha.assert_not_called()
            self.assertEqual(len(http.calls), 0)

    def test_greenhouse_500_shows_unconfirmed_submission(self):
        with responses.RequestsMock() as http:
            http.post(self.submit_url, status=500)

            response = self.submit()

            self.assertEqual(response.status_code, 502)
            self.assertTrue(response.cache_control.no_store)
            self.assertIn(b"Submission not confirmed", response.data)
            self.assertNotIn(b"has been received", response.data)
            self.assertEqual(len(http.calls), 1)

    def test_success_still_shows_confirmation(self):
        with responses.RequestsMock() as http:
            http.post(self.submit_url, status=200)

            response = self.submit()

            self.assertEqual(response.status_code, 200)
            self.assertIn(b"has been received", response.data)
            self.assertEqual(len(http.calls), 1)

    def test_failed_captcha_does_not_submit(self):
        self.verify_captcha.return_value = False
        with responses.RequestsMock() as http:
            response = self.submit()

            self.assertIn(b"Verification failed", response.data)
            self.assertEqual(len(http.calls), 0)


class TestCacheControlHeaders(unittest.TestCase):
    def setUp(self):
        app.testing = True
        self.client = app.test_client()

    def test_html_page_defaults_to_one_hour_max_age(self):
        """
        Pages that don't set their own Cache-Control should get
        the app-wide 1 hour default, not flask-base's 60 seconds
        """
        response = self.client.get("/legal")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.cache_control.max_age, 3600)

    def test_explicit_max_age_is_preserved(self):
        """
        Views that set their own Cache-Control max-age should not
        be overridden by the 1 hour default
        """
        response = self.client.get("/sitemap.xml")

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.cache_control.public)
        self.assertEqual(response.cache_control.max_age, 43200)

    def test_status_endpoints_are_not_cached(self):
        response = self.client.get("/_status/check")

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.cache_control.no_store)
        self.assertIsNone(response.cache_control.max_age)

    def test_html_responses_vary_by_cookie(self):
        """
        HTML bodies are rewritten based on the "utms" cookie
        (append_utms_cookie_to_ubuntu_links), so shared caches must
        key HTML responses on the Cookie header
        """
        response = self.client.get("/legal")

        self.assertEqual(response.status_code, 200)
        self.assertIn("Cookie", response.vary)

    def test_non_html_responses_do_not_vary_by_cookie(self):
        response = self.client.get("/sitemap.xml")

        self.assertEqual(response.status_code, 200)
        self.assertNotIn("Cookie", response.vary)


class TestJobDetailsLocationOverride(unittest.TestCase):
    """
    job_details() should override the single Harvest location with the
    Greenhouse board location, which may contain multiple regions joined
    by ";".
    """

    def _run_job_details(self, harvest_job, vacancy_location):
        harvest = MagicMock()
        harvest.get_job_post.return_value = harvest_job

        greenhouse = MagicMock()
        vacancy = MagicMock()
        vacancy.content = "<p>Job content</p>"
        vacancy.location = vacancy_location
        greenhouse.get_vacancy.return_value = vacancy

        captured = {}

        def fake_render_template(template_name, **context):
            captured.update(context)
            return ""

        with app.test_request_context("/careers/1234/some-role"):
            with patch(
                "webapp.app.flask.render_template",
                side_effect=fake_render_template,
            ):
                job_details(MagicMock(), greenhouse, harvest, "1234")

        return captured

    def test_multi_location_string_overrides_harvest_location(self):
        harvest_job = {
            "active": True,
            "live": True,
            "location": "Home based - EMEA",
        }
        captured = self._run_job_details(
            harvest_job,
            "Home Based - Americas; Home based - EMEA",
        )

        self.assertEqual(
            captured["job"]["location"],
            "Home Based - Americas; Home based - EMEA",
        )

    def test_single_location_is_overridden_with_board_value(self):
        harvest_job = {
            "active": True,
            "live": True,
            "location": "Home based - EMEA",
        }
        captured = self._run_job_details(harvest_job, "Home Based - Americas")

        self.assertEqual(captured["job"]["location"], "Home Based - Americas")

    def test_missing_board_location_is_preserved_as_unknown(self):
        harvest_job = {
            "active": True,
            "live": True,
        }
        captured = self._run_job_details(harvest_job, None)

        self.assertIsNone(captured["job"]["location"])
        self.assertTrue(captured["job"]["is_remote"])

    def test_missing_harvest_location_does_not_error(self):
        harvest_job = {
            "active": True,
            "live": True,
            "location": None,
        }
        captured = self._run_job_details(
            harvest_job,
            "Home Based - Americas; Home based - EMEA",
        )

        self.assertEqual(
            captured["job"]["location"],
            "Home Based - Americas; Home based - EMEA",
        )
