import datetime
import os
import tempfile
import unittest
from unittest.mock import patch

import flask
import yaml

from webapp.case_studies import (
    ALLOWED_LANGUAGES,
    filter_case_studies,
    get_case_study_tags,
    get_legacy_case_study_templates,
    get_static_case_studies,
    sort_case_studies,
)
from webapp.views import build_case_study_index
from webapp.app import app

CASE_STUDIES_FILE = "case-studies.yaml"
CASE_STUDY_TEMPLATES_DIR = "templates/case-study"

# Templates in templates/case-study that are not case study pages
NON_PAGE_TEMPLATES = {
    "index.html",
    "base_case-study.html",
    "_case-study-card.html",
    "legacy/base_legacy.html",
}


def _entry(
    path="/case-study/example",
    created="2026-01-01",
    language="en",
    active="true",
    tags=None,
):
    entry = {
        "topic_name": "Example",
        "path": path,
        "language": language,
        "active": active,
    }
    if created is not None:
        entry["created"] = created
    if tags is not None:
        entry["tags"] = tags
    return entry


class TestStaticCaseStudiesFile(unittest.TestCase):
    """case-studies.yaml must stay in sync with the templates."""

    @classmethod
    def setUpClass(cls):
        with open(CASE_STUDIES_FILE) as case_studies_file:
            cls.entries = yaml.safe_load(case_studies_file)
        cls.legacy_templates = get_legacy_case_study_templates()

    def test_paths_are_unique(self):
        paths = [entry["path"] for entry in self.entries]
        self.assertEqual(len(paths), len(set(paths)))

    def test_required_fields(self):
        required = {"topic_name", "path", "created", "language", "active"}
        for entry in self.entries:
            missing = required - set(entry)
            self.assertFalse(
                missing, f"{entry.get('path')}: missing {missing}"
            )

    def test_language_is_allowed(self):
        for entry in self.entries:
            if entry["language"]:
                self.assertIn(
                    entry["language"],
                    ALLOWED_LANGUAGES,
                    f"{entry['path']}: unexpected language",
                )

    def test_active_preserves_legacy_values(self):
        for entry in self.entries:
            self.assertIn(
                entry["active"],
                ("true", "false", "active", "True"),
                f"{entry['path']}: unexpected active value",
            )

    def test_created_is_a_date(self):
        for entry in self.entries:
            created = datetime.datetime.fromisoformat(str(entry["created"]))
            self.assertIsNotNone(created.tzinfo, entry["path"])

    def test_entries_are_in_index_order(self):
        sorted_entries = sort_case_studies(get_static_case_studies())
        self.assertEqual(
            [entry["path"] for entry in self.entries],
            [entry["path"] for entry in sorted_entries],
        )

    def _template_for_entry(self, entry):
        if "original_path" in entry:
            return self.legacy_templates[entry["original_path"]]
        return (
            "case-study/"
            + entry["path"].removeprefix("/case-study/")
            + ".html"
        )

    def test_every_entry_has_a_template(self):
        for entry in self.entries:
            template = os.path.join(
                "templates", self._template_for_entry(entry)
            )
            self.assertTrue(
                os.path.isfile(template),
                f"{entry['path']}: missing template {template}",
            )

    def test_every_template_has_an_entry(self):
        expected_templates = {
            self._template_for_entry(entry) for entry in self.entries
        }
        for root, _, filenames in os.walk(CASE_STUDY_TEMPLATES_DIR):
            for filename in filenames:
                if not filename.endswith(".html") or filename.startswith("_"):
                    continue
                template = os.path.join(root, filename)
                relative_path = os.path.relpath(
                    template, CASE_STUDY_TEMPLATES_DIR
                )
                if relative_path in NON_PAGE_TEMPLATES:
                    continue
                template_name = "case-study/" + relative_path
                self.assertIn(
                    template_name,
                    expected_templates,
                    f"{relative_path}: missing entry in {CASE_STUDIES_FILE}",
                )


class TestGetStaticCaseStudies(unittest.TestCase):
    def _load(self, entries):
        case_studies_file = tempfile.NamedTemporaryFile(
            mode="w", suffix=".yaml", delete=False
        )
        yaml.safe_dump(entries, case_studies_file)
        case_studies_file.close()
        self.addCleanup(os.unlink, case_studies_file.name)
        return get_static_case_studies(case_studies_file.name)

    def test_normalises_entries(self):
        (entry,) = self._load(
            [_entry(created="2026-03-04T12:34:56.123456+00:00", active=False)]
        )
        self.assertEqual(entry["type"], "case study")
        self.assertEqual(entry["active"], "false")
        self.assertEqual(
            entry["created"],
            datetime.datetime(
                2026, 3, 4, 12, 34, 56, 123456, tzinfo=datetime.timezone.utc
            ),
        )

    def test_matches_discourse_metadata_normalisation(self):
        source = _entry(language="English", path="/engage/ adlink")
        source["original_path"] = source["path"]
        source["meta_image"] = "//assets.ubuntu.com/v1/example.png"
        (entry,) = self._load([source])
        self.assertEqual(entry["language"], "en")
        self.assertEqual(entry["path"], "/engage/adlink")
        self.assertEqual(entry["original_path"], "/engage/adlink")
        self.assertEqual(
            entry["meta_image"], "https://assets.ubuntu.com/v1/example.png"
        )

    def test_preserves_legacy_active_capitalisation(self):
        (entry,) = self._load([_entry(active="True")])
        self.assertEqual(entry["active"], "True")

    def test_missing_file_returns_empty_list(self):
        self.assertEqual(
            get_static_case_studies("/nonexistent/case-studies.yaml"), []
        )


class TestSortCaseStudies(unittest.TestCase):
    def test_sorted_by_created_newest_first(self):
        entries = [
            {
                "path": "/case-study/older",
                "active": "true",
                "created": datetime.datetime(
                    2025, 2, 1, tzinfo=datetime.timezone.utc
                ),
            },
            {
                "path": "/case-study/newest",
                "active": "true",
                "created": datetime.datetime(
                    2026, 3, 1, tzinfo=datetime.timezone.utc
                ),
            },
        ]
        sorted_entries = sort_case_studies(entries)
        self.assertEqual(
            [entry["path"] for entry in sorted_entries],
            ["/case-study/newest", "/case-study/older"],
        )

    def test_inactive_entries_sort_after_active_entries(self):
        entries = [
            {
                "path": "/engage/inactive",
                "active": "false",
                "created": datetime.datetime(
                    2026, 3, 1, tzinfo=datetime.timezone.utc
                ),
            },
            {
                "path": "/engage/active",
                "active": "true",
                "created": datetime.datetime(
                    2026, 2, 1, tzinfo=datetime.timezone.utc
                ),
            },
        ]
        sorted_entries = sort_case_studies(entries)
        self.assertEqual(sorted_entries[0]["path"], "/engage/active")

    def test_missing_created_sorts_last(self):
        entries = [
            {"topic_name": "No date", "path": "/engage/no-date"},
            {
                "topic_name": "Dated",
                "path": "/engage/dated",
                "created": datetime.datetime(
                    2020, 1, 1, tzinfo=datetime.timezone.utc
                ),
            },
        ]
        sorted_entries = sort_case_studies(entries)
        self.assertEqual(sorted_entries[-1]["topic_name"], "No date")


class TestFilterCaseStudies(unittest.TestCase):
    def setUp(self):
        self.entries = [
            _entry("/case-study/a", language="en", tags="Cloud, Kubernetes"),
            _entry("/case-study/b", language="de"),
            _entry("/case-study/c", language="en", active="false"),
        ]

    def test_no_filters_excludes_inactive(self):
        filtered = filter_case_studies(self.entries)
        self.assertEqual(
            [entry["path"] for entry in filtered],
            ["/case-study/a", "/case-study/b"],
        )

    def test_language_filter(self):
        filtered = filter_case_studies(self.entries, language="de")
        self.assertEqual(
            [entry["path"] for entry in filtered], ["/case-study/b"]
        )

    def test_tag_filter_is_case_insensitive(self):
        filtered = filter_case_studies(self.entries, tag="kubernetes")
        self.assertEqual(
            [entry["path"] for entry in filtered], ["/case-study/a"]
        )


class TestGetCaseStudyTags(unittest.TestCase):
    def test_combines_and_cleans_tags(self):
        static = [
            _entry("/case-study/a", tags="Kubernetes, Cloud"),
            _entry("/case-study/b", tags="cloud"),
        ]
        tags = get_case_study_tags(static, ["AI/ML", " "])
        self.assertEqual(tags, ["AI/ML", "Cloud", "Kubernetes", "cloud"])


class TestBuildCaseStudyIndex(unittest.TestCase):
    def setUp(self):
        self.app = flask.Flask(__name__)
        self.app_context = self.app.app_context()
        self.app_context.push()

    def tearDown(self):
        self.app_context.pop()

    def _case_study(self, path, created, **extra):
        entry = {
            "topic_name": path,
            "path": path,
            "active": "true",
            "created": datetime.datetime(
                *created, tzinfo=datetime.timezone.utc
            ),
        }
        entry.update(extra)
        return entry

    @patch("webapp.views.flask.render_template")
    @patch("webapp.views.get_static_case_studies")
    def test_sorts_filters_and_paginates_locally(
        self, mock_static, mock_render_template
    ):
        mock_static.return_value = [
            self._case_study("/case-study/older", (2025, 1, 1)),
            self._case_study("/engage/newer", (2026, 1, 1)),
            self._case_study("/engage/inactive", (2026, 2, 1), active="false"),
        ]

        with self.app.test_request_context("/case-study"):
            build_case_study_index()()

        context = mock_render_template.call_args[1]
        self.assertEqual(
            [entry["path"] for entry in context["metadata"]],
            [
                "/engage/newer",
                "/case-study/older",
            ],
        )
        self.assertEqual(context["total_pages"], 1)

    @patch("webapp.views.flask.render_template")
    @patch("webapp.views.get_static_case_studies")
    def test_language_filter(self, mock_static, mock_render_template):
        mock_static.return_value = [
            self._case_study("/engage/german", (2026, 1, 2), language="de"),
            self._case_study("/engage/english", (2026, 1, 1), language="en"),
        ]

        with self.app.test_request_context("/case-study?language=de"):
            build_case_study_index()()

        metadata = mock_render_template.call_args[1]["metadata"]
        self.assertEqual(
            [entry["path"] for entry in metadata],
            ["/engage/german"],
        )

    @patch("webapp.views.flask.render_template")
    @patch("webapp.views.get_static_case_studies")
    def test_second_page(self, mock_static, mock_render_template):
        mock_static.return_value = [
            self._case_study(f"/engage/{i}", (2026, 1, 1)) for i in range(25)
        ]

        with self.app.test_request_context("/case-study?page=2"):
            build_case_study_index()()

        context = mock_render_template.call_args[1]
        self.assertEqual(len(context["metadata"]), 4)
        self.assertEqual(context["total_pages"], 2)


class TestLegacyCaseStudyPages(unittest.TestCase):
    def test_every_legacy_page_renders(self):
        client = app.test_client()
        with open(CASE_STUDIES_FILE) as case_studies_file:
            entries = yaml.safe_load(case_studies_file)

        legacy_entries = [
            entry
            for entry in entries
            if "original_path" in entry and entry["active"] != "false"
        ]
        self.assertEqual(len(legacy_entries), 78)
        for entry in legacy_entries:
            with self.subTest(path=entry["path"]):
                response = client.get(entry["path"])
                self.assertEqual(response.status_code, 200)
                self.assertIn(b"p-engage-page-content", response.data)

    def test_interim_url_redirects_to_original(self):
        response = app.test_client().get(
            "/case-study/legacy/es/sicredi-openstack-case-study"
        )
        self.assertEqual(response.status_code, 301)
        self.assertEqual(
            response.headers["Location"],
            "/engage/es/sicredi-openstack-case-study",
        )

    def test_legacy_page_supports_markdown(self):
        response = app.test_client().get(
            "/engage/es/sicredi-openstack-case-study?format=md"
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.mimetype, "text/markdown")
        self.assertIn("Desafío", response.get_data(as_text=True))

    def test_inactive_pages_are_not_accessible(self):
        client = app.test_client()
        for path in (
            "/engage/es/airlock-azure-ubuntu-pro",
            "/engage/es/"
            "mantenimiento-seguridad-paquetes-php-desactualizados-ubuntu-pro",
            "/case-study/legacy/es/airlock-azure-ubuntu-pro",
        ):
            with self.subTest(path=path):
                self.assertEqual(client.get(path).status_code, 404)

    def test_whitespace_url_redirects_to_clean_url(self):
        client = app.test_client()
        response = client.get("/engage/%20adlink-funcode-case-study")
        self.assertEqual(response.status_code, 301)
        self.assertEqual(
            response.headers["Location"], "/engage/adlink-funcode-case-study"
        )
        self.assertEqual(
            client.get(response.headers["Location"]).status_code, 200
        )

    def test_forms_and_related_resources(self):
        client = app.test_client()
        checks = [
            (
                "/engage/uidai-hpe-microservice-architecture",
                ["6248", "https://ubuntu.com/marketo/submit"],
            ),
            (
                "/engage/rehrig-pacific-secures-edge-AI",
                ["Download Now"],
            ),
            (
                "/engage/it/" "atresmedia-charmed-kubernetes-case-study",
                ["mktoForm_4148", "https://ubuntu.com/marketo/submit"],
            ),
            (
                "/engage/es/lucid-cumplimiento-fedramp-aws",
                [
                    "Additional resources",
                    "https://ubuntu.com/engage/es/ubuntu-pro",
                ],
            ),
        ]
        for path, expected_content in checks:
            with self.subTest(path=path):
                html = client.get(path).get_data(as_text=True)
                for content in expected_content:
                    self.assertIn(content, html)


class TestStaticCaseStudyPages(unittest.TestCase):
    def test_static_pages_render(self):
        client = app.test_client()
        with open(CASE_STUDIES_FILE) as case_studies_file:
            entries = yaml.safe_load(case_studies_file)
        for entry in entries:
            if "original_path" in entry or entry["active"] == "false":
                continue
            with self.subTest(path=entry["path"]):
                self.assertEqual(client.get(entry["path"]).status_code, 200)

    @patch("webapp.views.get_static_case_studies")
    def test_inactive_static_page_is_not_accessible(self, mock_entries):
        mock_entries.return_value = [
            {"path": "/case-study/esa", "active": "false"}
        ]
        response = app.test_client().get("/case-study/esa")
        self.assertEqual(response.status_code, 404)


class TestCaseStudyMetadataEndpoints(unittest.TestCase):
    def test_json_metadata_contains_published_cards(self):
        response = app.test_client().get("/case-study/metadata.json")
        self.assertEqual(response.status_code, 200)

        data = response.get_json()
        with open(CASE_STUDIES_FILE) as case_studies_file:
            source_entries = yaml.safe_load(case_studies_file)
        expected_paths = {
            entry["path"]
            for entry in source_entries
            if entry["active"] != "false"
        }
        self.assertEqual(data["total_count"], 99)
        self.assertEqual(len(data["pages"]), 99)
        self.assertEqual(
            {page["path"] for page in data["pages"]}, expected_paths
        )
        for page in data["pages"]:
            self.assertEqual(page["type"], "case study")
            self.assertNotIn("active", page)
            self.assertNotIn("original_path", page)
            self.assertNotIn("discourse_url", page)
            self.assertNotIn(" ", page["path"])
            datetime.datetime.fromisoformat(page["created"])

    def test_yaml_metadata_matches_the_json_api(self):
        client = app.test_client()
        response = client.get("/case-study/case-studies.yaml")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.mimetype, "application/yaml")

        json_pages = client.get("/case-study/metadata.json").get_json()[
            "pages"
        ]
        self.assertEqual(yaml.safe_load(response.get_data()), json_pages)


class TestCaseStudyPreviewRobots(unittest.TestCase):
    def test_preview_urls_are_noindex(self):
        for path in (
            "/case-study?preview",
            "/case-study/esa?preview",
            "/engage/es/sicredi-openstack-case-study?preview",
        ):
            with self.subTest(path=path):
                with app.test_request_context(path):
                    response = app.process_response(app.make_response("ok"))
                    self.assertEqual(
                        response.headers["X-Robots-Tag"], "noindex"
                    )

        with app.test_request_context("/case-study/esa"):
            response = app.process_response(app.make_response("ok"))
            self.assertNotIn("X-Robots-Tag", response.headers)

    @patch("webapp.handlers.get_flask_env", return_value="staging")
    def test_preview_header_is_preserved_in_non_production(self, _):
        with app.test_request_context("/case-study/esa?preview"):
            response = app.process_response(app.make_response("ok"))
            self.assertEqual(response.headers["X-Robots-Tag"], "noindex")

        with app.test_request_context("/case-study/esa"):
            response = app.process_response(app.make_response("ok"))
            self.assertEqual(response.headers["X-Robots-Tag"], "none")


if __name__ == "__main__":
    unittest.main()
