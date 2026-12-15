import datetime
import os
import tempfile
import unittest
from unittest.mock import MagicMock, patch

import flask
import yaml

from webapp.case_studies import (
    ALLOWED_LANGUAGES,
    filter_case_studies,
    get_case_study_tags,
    get_static_case_studies,
    merge_case_studies,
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
            self.assertIn(
                entry["language"],
                ALLOWED_LANGUAGES,
                f"{entry['path']}: unexpected language",
            )

    def test_active_is_a_boolean_string(self):
        for entry in self.entries:
            self.assertIn(
                str(entry["active"]).lower(),
                ("true", "false"),
                f"{entry['path']}: active must be \"true\" or \"false\"",
            )

    def test_created_is_a_date(self):
        for entry in self.entries:
            created = datetime.datetime.fromisoformat(str(entry["created"]))
            self.assertIsNotNone(created.tzinfo, entry["path"])

    def test_every_entry_has_a_template(self):
        for entry in self.entries:
            slug = entry["path"].rsplit("/", 1)[-1]
            self.assertEqual(entry["path"], f"/case-study/{slug}")
            template = os.path.join(CASE_STUDY_TEMPLATES_DIR, f"{slug}.html")
            self.assertTrue(
                os.path.isfile(template),
                f"{entry['path']}: missing template {template}",
            )

    def test_every_template_has_an_entry(self):
        paths = {entry["path"] for entry in self.entries}
        for filename in os.listdir(CASE_STUDY_TEMPLATES_DIR):
            if not filename.endswith(".html"):
                continue
            if filename in NON_PAGE_TEMPLATES:
                continue
            slug = filename[: -len(".html")]
            self.assertIn(
                f"/case-study/{slug}",
                paths,
                f"{filename}: missing entry in {CASE_STUDIES_FILE}",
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

    def test_missing_file_returns_empty_list(self):
        self.assertEqual(
            get_static_case_studies("/nonexistent/case-studies.yaml"), []
        )


class TestMergeCaseStudies(unittest.TestCase):
    def test_static_entry_wins_over_discourse_with_same_path(self):
        static = [
            {
                "topic_name": "Static",
                "path": "/case-study/shared",
                "created": datetime.datetime(
                    2026, 1, 2, tzinfo=datetime.timezone.utc
                ),
            }
        ]
        discourse = [
            {
                "topic_name": "Legacy",
                "path": "/case-study/shared",
                "created": datetime.datetime(
                    2026, 1, 1, tzinfo=datetime.timezone.utc
                ),
            }
        ]
        (merged,) = merge_case_studies(static, discourse)
        self.assertEqual(merged["topic_name"], "Static")

    def test_sorted_by_created_newest_first(self):
        static = [
            {
                "topic_name": "Newer static",
                "path": "/case-study/newer",
                "active": "true",
                "created": datetime.datetime(
                    2026, 2, 1, tzinfo=datetime.timezone.utc
                ),
            }
        ]
        discourse = [
            {
                "topic_name": "Older legacy",
                "path": "/engage/older",
                "active": "true",
                "created": datetime.datetime(
                    2025, 2, 1, tzinfo=datetime.timezone.utc
                ),
            },
            {
                "topic_name": "Newest legacy",
                "path": "/engage/newest",
                "active": "true",
                "created": datetime.datetime(
                    2026, 3, 1, tzinfo=datetime.timezone.utc
                ),
            },
        ]
        merged = merge_case_studies(static, discourse)
        self.assertEqual(
            [entry["topic_name"] for entry in merged],
            ["Newest legacy", "Newer static", "Older legacy"],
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
        merged = merge_case_studies([], entries)
        self.assertEqual(merged[0]["path"], "/engage/active")

    def test_missing_created_sorts_last(self):
        discourse = [
            {"topic_name": "No date", "path": "/engage/no-date"},
            {
                "topic_name": "Dated",
                "path": "/engage/dated",
                "created": datetime.datetime(
                    2020, 1, 1, tzinfo=datetime.timezone.utc
                ),
            },
        ]
        merged = merge_case_studies([], discourse)
        self.assertEqual(merged[-1]["topic_name"], "No date")


class TestFilterCaseStudies(unittest.TestCase):
    def setUp(self):
        self.entries = [
            _entry("/case-study/a", language="en", tags="Cloud, Kubernetes"),
            _entry("/case-study/b", language="de"),
            _entry("/case-study/c", language="en", active="false"),
        ]

    def test_no_filters_includes_inactive(self):
        filtered = filter_case_studies(self.entries)
        self.assertEqual(
            [entry["path"] for entry in filtered],
            ["/case-study/a", "/case-study/b", "/case-study/c"],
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

    def _legacy_entry(self, path, created, **extra):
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
    def test_merges_filters_and_paginates(
        self, mock_static, mock_render_template
    ):
        mock_static.return_value = [
            {
                "topic_name": "Static",
                "path": "/case-study/static",
                "created": datetime.datetime(
                    2026, 1, 2, tzinfo=datetime.timezone.utc
                ),
                "active": "true",
                "type": "case study",
            }
        ]
        engage_docs = MagicMock()
        engage_docs.api.base_url = "https://discourse.ubuntu.com/"
        engage_docs.get_index.return_value = (
            [
                self._legacy_entry("/case-study/static", (2025, 1, 1)),
                self._legacy_entry("/engage/legacy", (2026, 1, 1)),
            ],
            2,
            2,
            2,
        )
        engage_docs.get_engage_pages_tags.return_value = {"cloud"}

        with self.app.test_request_context("/case-study"):
            build_case_study_index(engage_docs)()

        engage_docs.get_index.assert_called_once_with(
            1000, 0, key="type", value="case study"
        )
        context = mock_render_template.call_args[1]
        metadata = context["metadata"]
        # The static entry wins over the legacy topic with the same
        # path; the remaining legacy page is rewritten to ubuntu.com
        self.assertEqual(
            [entry["topic_name"] for entry in metadata],
            ["Static", "/engage/legacy"],
        )
        self.assertEqual(
            metadata[1]["path"], "https://ubuntu.com/engage/legacy"
        )
        self.assertEqual(context["total_pages"], 1)

    @patch("webapp.views.flask.render_template")
    @patch("webapp.views.get_static_case_studies")
    def test_language_filter_applies_to_both_sources(
        self, mock_static, mock_render_template
    ):
        mock_static.return_value = [
            {
                "topic_name": "Static DE",
                "path": "/case-study/static-de",
                "created": datetime.datetime(
                    2026, 1, 2, tzinfo=datetime.timezone.utc
                ),
                "language": "de",
                "active": "true",
                "type": "case study",
            }
        ]
        engage_docs = MagicMock()
        engage_docs.api.base_url = "https://discourse.ubuntu.com/"
        engage_docs.get_index.return_value = (
            [self._legacy_entry("/engage/legacy-en", (2026, 1, 1))],
            1,
            1,
            1,
        )
        engage_docs.get_engage_pages_tags.return_value = set()

        with self.app.test_request_context("/case-study?language=de"):
            build_case_study_index(engage_docs)()

        metadata = mock_render_template.call_args[1]["metadata"]
        self.assertEqual(
            [entry["topic_name"] for entry in metadata], ["Static DE"]
        )

    @patch("webapp.views.flask.render_template")
    @patch("webapp.views.get_static_case_studies", return_value=[])
    def test_fetches_all_discourse_batches(self, mock_static, mock_render):
        engage_docs = MagicMock()
        first_batch = [
            self._legacy_entry(f"/engage/{i}", (2025, 1, 1))
            for i in range(1000)
        ]
        last_entry = self._legacy_entry("/engage/last", (2024, 1, 1))
        engage_docs.get_index.side_effect = [
            (first_batch, 1001, 1001, 1001),
            ([last_entry], 1001, 1001, 1001),
        ]
        engage_docs.get_engage_pages_tags.return_value = set()

        with self.app.test_request_context("/case-study?page=48"):
            build_case_study_index(engage_docs)()

        self.assertEqual(engage_docs.get_index.call_count, 2)
        engage_docs.get_index.assert_any_call(
            1000, 1000, key="type", value="case study"
        )
        self.assertEqual(mock_render.call_args[1]["total_pages"], 48)
        self.assertEqual(
            mock_render.call_args[1]["metadata"][-1]["path"],
            "https://ubuntu.com/engage/last",
        )

    @patch("webapp.views.flask.render_template")
    @patch("webapp.views.get_static_case_studies", return_value=[])
    def test_reuses_legacy_metadata_without_mutating_it(
        self, mock_static, mock_render
    ):
        engage_docs = MagicMock()
        engage_docs.get_index.return_value = (
            [self._legacy_entry("/engage/example", (2026, 1, 1))],
            1,
            1,
            1,
        )
        engage_docs.get_engage_pages_tags.return_value = {"cloud"}
        view = build_case_study_index(engage_docs)

        for path in ("/case-study", "/case-study?tag=cloud"):
            with self.app.test_request_context(path):
                view()

        engage_docs.get_index.assert_called_once()
        engage_docs.get_engage_pages_tags.assert_called_once()
        self.assertEqual(
            engage_docs.get_index.return_value[0][0]["path"],
            "/engage/example",
        )


class TestCaseStudyMetadataEndpoints(unittest.TestCase):
    def test_json_metadata_contains_static_case_studies(self):
        response = app.test_client().get("/case-study/metadata.json")
        self.assertEqual(response.status_code, 200)

        data = response.get_json()
        with open(CASE_STUDIES_FILE) as case_studies_file:
            expected = yaml.safe_load(case_studies_file)
        self.assertEqual(data["total_count"], len(expected))
        self.assertEqual(len(data["pages"]), len(expected))
        self.assertEqual(
            {page["path"] for page in data["pages"]},
            {entry["path"] for entry in expected},
        )
        for page in data["pages"]:
            self.assertEqual(page["type"], "case study")
            datetime.datetime.fromisoformat(page["created"])

    def test_yaml_metadata_matches_the_source_file(self):
        response = app.test_client().get("/case-study/case-studies.yaml")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.mimetype, "application/yaml")

        with open(CASE_STUDIES_FILE) as case_studies_file:
            expected = yaml.safe_load(case_studies_file)
        self.assertEqual(yaml.safe_load(response.get_data()), expected)


class TestCaseStudyPreviewRobots(unittest.TestCase):
    def test_preview_urls_are_noindex(self):
        for path in ("/case-study?preview", "/case-study/esa?preview"):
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
