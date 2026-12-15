import unittest
from urllib.parse import urlparse

import flask

from webapp.app import app


def legacy_hook():
    return next(
        function
        for function in app.after_request_funcs[None]
        if getattr(function, "__name__", "") == "legacy_missing_pages"
    )


def location_path(response):
    """Path and query of the Location header (flask-base sends absolute)"""
    parsed = urlparse(response.headers["Location"])
    return parsed.path + (f"?{parsed.query}" if parsed.query else "")


class TestMissingDocsToHub(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()

    def test_missing_doc_slug_goes_to_the_docs_hub(self):
        for hub in ("/juju/docs", "/microk8s/docs", "/maas/docs"):
            path = f"{hub}/a-page-that-never-existed"
            with self.subTest(path=path):
                response = self.client.get(path)

                self.assertEqual(response.status_code, 301)
                self.assertEqual(location_path(response), hub)

    def test_redirect_is_only_cached_briefly(self):
        response = self.client.get("/juju/docs/a-page-that-never-existed")

        self.assertEqual(response.cache_control.max_age, 300)

    def test_hub_itself_is_not_redirected(self):
        for hub in ("/juju/docs", "/microk8s/docs", "/maas/docs"):
            with self.subTest(hub=hub):
                self.assertEqual(self.client.get(hub).status_code, 200)

    def test_head_requests_are_changed_too(self):
        response = self.client.head("/juju/docs/a-page-that-never-existed")

        self.assertEqual(response.status_code, 301)
        self.assertEqual(location_path(response), "/juju/docs")
        self.assertEqual(
            self.client.head("/juju/charmed-osm").status_code, 410
        )

    def test_only_get_and_head_are_changed(self):
        response = self.client.post("/juju/docs/a-page-that-never-existed")

        self.assertNotEqual(response.status_code, 301)

    def test_dotted_slugs_and_old_html_pages_go_to_the_hub(self):
        for path, hub in (
            ("/juju/docs/how-to-upgrade-2.9", "/juju/docs"),
            ("/maas/docs/some-old-page.html", "/maas/docs"),
            ("/microk8s/docs/Foo.Bar", "/microk8s/docs"),
        ):
            with self.subTest(path=path):
                response = self.client.get(path)

                self.assertEqual(response.status_code, 301)
                self.assertEqual(location_path(response), hub)

    def test_missing_files_are_not_redirected(self):
        for path in (
            "/maas/docs/images/does-not-exist.png",
            "/juju/docs/files/does-not-exist.pdf",
            "/microk8s/docs/Logo.PNG",
        ):
            with self.subTest(path=path):
                self.assertEqual(self.client.get(path).status_code, 404)

    def test_only_a_404_is_changed(self):
        hook = legacy_hook()

        for status in (200, 301, 302, 410, 500):
            with app.test_request_context("/juju/docs/some-page"):
                response = hook(flask.make_response("", status))

            self.assertEqual(response.status_code, status)

    def test_charmed_osm_is_gone_only_when_missing(self):
        hook = legacy_hook()

        with app.test_request_context("/juju/charmed-osm"):
            self.assertEqual(
                hook(flask.make_response("", 404)).status_code, 410
            )
            self.assertEqual(
                hook(flask.make_response("", 200)).status_code, 200
            )

    def test_other_missing_pages_still_404(self):
        for path in ("/juju/a-page-that-never-existed", "/no-such-page"):
            with self.subTest(path=path):
                self.assertEqual(self.client.get(path).status_code, 404)

    def test_old_juju_olm_docs_no_longer_point_at_a_404(self):
        response = self.client.get("/juju/docs/olm")

        self.assertEqual(response.status_code, 301)
        self.assertEqual(location_path(response), "/juju/docs")

        response = self.client.get("/juju/docs/olm/a-page-that-never-existed")

        self.assertEqual(
            location_path(response), "/juju/docs/a-page-that-never-existed"
        )

    def test_retired_charmed_osm_page_is_gone(self):
        self.assertEqual(self.client.get("/juju/charmed-osm").status_code, 410)

    def test_error_pages_name_the_bug_report_link(self):
        for path in ("/no-such-page", "/juju/charmed-osm"):
            with self.subTest(path=path):
                body = self.client.get(path).get_data(as_text=True)

                self.assertIn(
                    'aria-label="File a bug on the canonical.com GitHub '
                    'repository"',
                    body,
                )

    def test_maas_install_is_permanent(self):
        response = self.client.get("/maas/install")

        self.assertEqual(response.status_code, 301)
        self.assertEqual(
            location_path(response), "/maas/docs/how-to-install-maas"
        )
