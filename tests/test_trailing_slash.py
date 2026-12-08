import unittest
from urllib.parse import urlparse

from webapp.app import app


def location_path(response):
    """Path and query of the Location header (flask-base sends absolute)"""
    parsed = urlparse(response.headers["Location"])
    return parsed.path + (f"?{parsed.query}" if parsed.query else "")


class TestTrailingSlashRedirect(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()

    def test_trailing_slash_redirects_permanently(self):
        response = self.client.get("/maas/")

        self.assertEqual(response.status_code, 301)
        self.assertEqual(location_path(response), "/maas")

    def test_nested_path_and_query_string_are_kept(self):
        response = self.client.get("/careers/all/?page=2&q=ubuntu")

        self.assertEqual(response.status_code, 301)
        self.assertEqual(
            location_path(response), "/careers/all?page=2&q=ubuntu"
        )

    def test_root_is_not_redirected(self):
        response = self.client.get("/")

        self.assertNotIn(response.status_code, (301, 302))
