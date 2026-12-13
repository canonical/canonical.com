import unittest
from unittest.mock import patch, MagicMock
import logging
import re
import os
import tempfile
import xml.etree.ElementTree as ET
from webapp.app import app, build_sitemap_tree
from webapp.sitemaps import knowledge_sitemap, careers_sitemap

logging.getLogger("talisker.context").disabled = True


class TestSitemapTree(unittest.TestCase):
    def setUp(self):
        """
        Set up Flask app for testing
        """

        app.testing = True
        self.client = app.test_client()
        return super().setUp()

    def test_sitemap(self):
        """
        Check that the sitemap tree endpoint returns a valid XML response
        """

        response = self.client.get("/sitemap_tree.xml")
        assert response.status_code == 200
        assert response.headers["Content-Type"] == "application/xml"
        assert "<urlset" in response.data.decode("utf-8")

    def test_case_study_urls_use_original_routes(self):
        with app.app_context(), tempfile.TemporaryDirectory() as directory:
            create_sitemap = build_sitemap_tree().__closure__[0].cell_contents
            xml_sitemap = create_sitemap(
                os.path.join(directory, "sitemap_tree.xml")
            )

        self.assertNotIn("/case-study/legacy/", xml_sitemap)
        self.assertIn(
            "https://canonical.com/engage/es/" "sicredi-openstack-case-study",
            xml_sitemap,
        )
        self.assertIn(
            "https://canonical.com/engage/adlink-funcode-case-study",
            xml_sitemap,
        )
        self.assertNotIn(
            "https://canonical.com/engage/es/airlock-azure-ubuntu-pro",
            xml_sitemap,
        )

    def test_sitemap_parser(self):
        """
        Check that the sitemap parser endpoint returns a valid JSON response
        """

        response = self.client.get("/sitemap_parser")
        assert response.status_code == 200
        assert response.headers["Content-Type"] == "application/json"

    @patch(
        "webapp.app.directory_parser.scan_directory",
        side_effect=Exception("error"),
    )
    def test_get_sitemaps_tree_error(self, mock_scan_directory):
        response = self.client.get("/sitemap_parser")

        assert response.status_code == 500
        assert response.get_json() == {"Error:": "error"}
        mock_scan_directory.assert_called_once()

    def test_sitemap_sites(self):
        """
        Check that sites in sitemap tree are the same as in the sitemap parser
        """

        def extract_urls(data, urls=None):
            """
            Extract URLs from the sitemap parser data
            """
            if urls is None:
                urls = {}

            assert "name" in data
            assert "last_modified" in data
            if "sitemap_exclude" not in data:
                urls[data["name"]] = data["last_modified"]

            if "children" in data:
                for child in data["children"]:
                    extract_urls(child, urls)
            return urls

        xml_response = self.client.get("/sitemap_tree.xml")
        assert xml_response.status_code == 200
        root = ET.fromstring(xml_response.data.decode("utf-8"))

        xml_urls = set()
        for node in root:
            url = node[0].text
            path = re.sub(r"https://canonical.com", "", url)
            xml_urls.add(path)
        assert len(xml_urls) > 0, "No URLs found in sitemap_tree.xml"

        parser_response = self.client.get("/sitemap_parser")
        assert parser_response.status_code == 200

        parser_data = parser_response.get_json()
        parser_urls = extract_urls(parser_data)

        assert len(parser_urls) > 0, "No URLs found in sitemap_parser"
        assert len(parser_urls) == len(
            xml_urls
        ), "Number of URLs in sitemap_tree.xml and sitemap_parser do not match"

        for url in parser_urls:
            assert url in xml_urls, f"URL {url} not found in sitemap_tree.xml"

    def test_sitemap_post_unauthorized(self):
        """
        Check that unauthorized access to the sitemap post endpoint returns 401
        """
        response = self.client.post(
            "/sitemap_tree.xml",
            headers={"Authorization": "Bearer unauthorized-secret"},
        )
        assert response.status_code == 401
        assert b"Unauthorized" in response.data

    def test_sitemap_post_authorized(self):
        """
        Check that authorized access to the sitemap post endpoint returns 200
        """
        os.environ["SITEMAP_SECRET"] = "test-secret"
        response = self.client.post(
            "/sitemap_tree.xml",
            headers={"Authorization": "Bearer test-secret"},
        )
        assert response.status_code == 200
        assert b"Sitemap successfully generated" in response.data

    @patch("webapp.app.directory_parser.generate_sitemap", return_value="")
    @patch("builtins.open")
    @patch("os.getcwd", return_value="/invalid/path")
    def test_create_sitemap_empty(self, mock_getcwd, mock_open, mock_generate):
        """
        Test create_sitemap returns error for empty xml_sitemap
        """
        create_sitemap = build_sitemap_tree().__closure__[0].cell_contents
        result = create_sitemap("/invalid/path/sitemap_tree.xml")
        self.assertEqual(result, ({"error:", "Sitemap is empty"}, 400))

    @patch(
        "webapp.app.directory_parser.generate_sitemap",
        return_value="<urlset/>",
    )
    @patch("builtins.open", unittest.mock.mock_open(read_data="<urlset/>"))
    @patch(
        "webapp.app.os.path.exists",
        side_effect=[False, True],
    )
    def test_sitemap_get_auto_generates(self, mock_exists, mock_generate):
        """
        Test GET /sitemap_tree.xml auto-generates and serves the sitemap
        when the file does not yet exist.
        """
        response = self.client.get("/sitemap_tree.xml")
        assert response.status_code == 200
        assert response.headers["Content-Type"] == "application/xml"
        mock_generate.assert_called_once()

    @patch("webapp.app.directory_parser.generate_sitemap", return_value="")
    @patch("webapp.app.os.path.exists", return_value=False)
    def test_sitemap_unavailable(self, mock_exists, mock_generate):
        """
        Test that GET /sitemap_tree.xml returns 503 when sitemap file
        cannot be generated (still missing after attempted creation).
        """
        response = self.client.get("/sitemap_tree.xml")
        assert response.status_code == 503
        assert response.get_json() == {"error": "Sitemap not available"}

    @patch(
        "webapp.app.directory_parser.generate_sitemap",
        return_value="<urlset/>",
    )
    @patch("builtins.open", unittest.mock.mock_open())
    def test_create_sitemap_success(self, mock_generate):
        """
        Test create_sitemap writes the file and returns the XML string.
        """
        create_sitemap = build_sitemap_tree().__closure__[0].cell_contents
        result = create_sitemap("/some/path/sitemap_tree.xml")
        self.assertEqual(result, "<urlset/>")
        mock_generate.assert_called_once()

    @patch(
        "webapp.app.directory_parser.generate_sitemap",
        side_effect=Exception("fail"),
    )
    @patch("builtins.open")
    @patch("os.getcwd", return_value="/invalid/path")
    def test_create_sitemap_exception(
        self, mock_getcwd, mock_open, mock_generate
    ):
        """
        Test create_sitemap returns error for Exception in generate_sitemap
        """
        create_sitemap = build_sitemap_tree().__closure__[0].cell_contents
        result = create_sitemap("/invalid/path/sitemap_tree.xml")
        self.assertIn("Generate_sitemap error", result[0])
        self.assertEqual(result[1], 500)


class TestKnowledgeSitemap(unittest.TestCase):
    def setUp(self):
        """Set up test client and app context"""
        app.testing = True
        self.client = app.test_client()

    @patch("webapp.sitemaps.get_knowledge_sections")
    def test_knowledge_sitemap_returns_xml(self, mock_get_sections):
        """Test that knowledge_sitemap returns valid XML response"""
        # Mock the sections data
        mock_get_sections.return_value = [
            {
                "slug": "ubuntu-and-linux",
                "title": "Ubuntu and Linux",
                "description": "Learn about Ubuntu and Linux",
                "last_modified": "2026-01-15",
                "articles": [
                    {
                        "hero_title": "Getting Started",
                        "description": "A beginner's guide",
                        "url": "/knowledge/ubuntu-and-linux/getting-started",
                        "tag": "beginner",
                        "last_modified": "2026-01-15",
                    }
                ],
            }
        ]

        # Call the function
        with app.app_context():
            response = knowledge_sitemap()

        # Verify response is a Flask response object
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["Content-Type"], "application/xml")
        self.assertEqual(
            response.headers["Cache-Control"], "public, max-age=43200"
        )

    @patch("webapp.sitemaps.get_knowledge_sections")
    def test_knowledge_sitemap_contains_urls(self, mock_get_sections):
        """Test that knowledge_sitemap contains expected URLs"""
        mock_get_sections.return_value = [
            {
                "slug": "ubuntu-and-linux",
                "title": "Ubuntu and Linux",
                "description": "Learn about Ubuntu and Linux",
                "last_modified": "2026-01-15",
                "articles": [
                    {
                        "hero_title": "Getting Started",
                        "description": "A beginner's guide",
                        "url": "/knowledge/ubuntu-and-linux/getting-started",
                        "tag": "beginner",
                        "last_modified": "2026-01-20",
                    }
                ],
            }
        ]

        with app.app_context():
            response = knowledge_sitemap()

        # Get the XML content
        xml_content = response.get_data(as_text=True)

        # Verify XML structure
        self.assertIn("<?xml version", xml_content)
        self.assertIn("<urlset", xml_content)
        self.assertIn("</urlset>", xml_content)

        # Verify expected URLs are present
        self.assertIn(
            "https://canonical.com/knowledge/ubuntu-and-linux", xml_content
        )
        self.assertIn(
            "https://canonical.com/knowledge/ubuntu-and-linux/getting-started",
            xml_content,
        )

        # Verify every URL has a lastmod tag with a real date
        self.assertEqual(
            xml_content.count("<loc>"), xml_content.count("<lastmod>")
        )
        self.assertIn("<lastmod>2026-01-15</lastmod>", xml_content)
        self.assertIn("<lastmod>2026-01-20</lastmod>", xml_content)

    @patch("webapp.sitemaps.get_knowledge_sections")
    def test_knowledge_sitemap_empty_sections(self, mock_get_sections):
        """Test that knowledge_sitemap handles empty sections gracefully"""
        mock_get_sections.return_value = []

        with app.app_context():
            response = knowledge_sitemap()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["Content-Type"], "application/xml")

        xml_content = response.get_data(as_text=True)
        self.assertIn("<?xml version", xml_content)
        self.assertIn("<urlset", xml_content)

    @patch("webapp.sitemaps.get_knowledge_sections")
    def test_knowledge_sitemap_multiple_sections(self, mock_get_sections):
        """Test that knowledge_sitemap handles multiple sections"""
        mock_get_sections.return_value = [
            {
                "slug": "cloud",
                "title": "Cloud",
                "description": "Cloud computing",
                "last_modified": "2026-02-01",
                "articles": [
                    {
                        "hero_title": "Cloud Basics",
                        "description": "Cloud basics",
                        "url": "/knowledge/cloud/basics",
                        "tag": "cloud",
                        "last_modified": "2026-02-01",
                    }
                ],
            },
            {
                "slug": "security",
                "title": "Security",
                "description": "Security topics",
                "last_modified": "2026-03-01",
                "articles": [
                    {
                        "hero_title": "Security Best Practices",
                        "description": "Security practices",
                        "url": "/knowledge/security/best-practices",
                        "tag": "security",
                        "last_modified": "2026-03-01",
                    }
                ],
            },
        ]

        with app.app_context():
            response = knowledge_sitemap()

        xml_content = response.get_data(as_text=True)

        # Verify both sections are present
        self.assertIn("https://canonical.com/knowledge/cloud", xml_content)
        self.assertIn("https://canonical.com/knowledge/security", xml_content)
        self.assertIn(
            "https://canonical.com/knowledge/cloud/basics", xml_content
        )
        self.assertIn(
            "https://canonical.com/knowledge/security/best-practices",
            xml_content,
        )


class TestStaticSitemapsLastmod(unittest.TestCase):
    def setUp(self):
        app.testing = True
        self.client = app.test_client()

    def assert_every_url_has_lastmod(self, xml_content):
        self.assertEqual(
            xml_content.count("<loc>"), xml_content.count("<lastmod>")
        )
        # A lastmod tag should never be left empty/unresolved
        self.assertNotIn("<lastmod></lastmod>", xml_content)

    def test_home_sitemap_has_lastmod(self):
        response = self.client.get("/sitemap-links.xml")

        self.assertEqual(response.status_code, 200)
        xml_content = response.get_data(as_text=True)
        self.assertIn("https://canonical.com/knowledge", xml_content)
        self.assert_every_url_has_lastmod(xml_content)

    def test_careers_sitemap_departments_have_lastmod(self):
        # Static pages under /careers (index, career-explorer, etc.) are
        # no longer listed here -- they're picked up by the generic
        # /sitemap_tree.xml scan instead. This sitemap only covers what
        # directory_parser can't discover: departments and vacancies.
        greenhouse = MagicMock()
        greenhouse.get_vacancies.return_value = []

        with app.app_context():
            response = careers_sitemap(greenhouse)

        self.assertEqual(response.status_code, 200)
        xml_content = response.get_data(as_text=True)
        self.assertIn("https://canonical.com/careers/engineering", xml_content)
        self.assert_every_url_has_lastmod(xml_content)

    def test_sitemap_tree_includes_careers_with_lastmod(self):
        # /partners is excluded from this scan -- it has its own
        # dedicated sitemap (test_partners_sitemap_has_lastmod below).
        response = self.client.get("/sitemap_tree.xml")

        self.assertEqual(response.status_code, 200)
        xml_content = response.get_data(as_text=True)
        self.assertIn("https://canonical.com/careers", xml_content)
        self.assertNotIn("https://canonical.com/partners", xml_content)
        self.assert_every_url_has_lastmod(xml_content)

    def test_partners_sitemap_has_lastmod(self):
        # Generated by directory_parser (see webapp/sitemaps.py:
        # partners_sitemap), not a hand-maintained page list.
        response = self.client.get("/partners/sitemap.xml")

        self.assertEqual(response.status_code, 200)
        xml_content = response.get_data(as_text=True)
        self.assertIn(
            "https://canonical.com/partners/find-a-partner", xml_content
        )
        self.assert_every_url_has_lastmod(xml_content)


if __name__ == "__main__":
    unittest.main()
