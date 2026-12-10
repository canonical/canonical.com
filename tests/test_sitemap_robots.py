# Standard library
import os
import re
import unittest
from pathlib import Path
from unittest import mock
from xml.etree import ElementTree

# Local
from webapp import sitemap_filter
from webapp.app import app, blog_views, maas_blog_views
from webapp.sitemap_filter import RobotsRules, is_listable, robots_rules
from tests.test_blog_sitemap import FakeResponse, sitemap_urls

ROOT = Path(__file__).parent.parent
SITE = "https://canonical.com"
SITEMAP_NS = "{http://www.sitemaps.org/schemas/sitemap/0.9}"


class TestRobotsRules(unittest.TestCase):
    def blocked(self, robots, path):
        return RobotsRules(robots).blocked_for_any_group(path)

    def test_disallow_matches_by_prefix(self):
        robots = "User-agent: *\nDisallow: /careers/results\n"

        self.assertTrue(self.blocked(robots, "/careers/results"))
        self.assertTrue(self.blocked(robots, "/careers/results/x"))
        self.assertFalse(self.blocked(robots, "/careers"))

    def test_longest_rule_wins_and_allow_wins_a_tie(self):
        robots = (
            "User-agent: *\n"
            "Disallow: /docs\n"
            "Allow: /docs/public\n"
            "Disallow: /a\n"
            "Allow: /a\n"
        )

        self.assertFalse(self.blocked(robots, "/docs/public/page"))
        self.assertTrue(self.blocked(robots, "/docs/private"))
        self.assertFalse(self.blocked(robots, "/a"))

    def test_wildcards_and_end_anchor(self):
        robots = "User-agent: *\nDisallow: /*/thank-you\nDisallow: /x$\n"

        self.assertTrue(self.blocked(robots, "/blog/thank-you-cc"))
        self.assertTrue(self.blocked(robots, "/x"))
        self.assertFalse(self.blocked(robots, "/x/y"))

    def test_each_group_is_checked(self):
        robots = (
            "User-agent: *\n"
            "Disallow: /a\n"
            "User-agent: GPTBot\n"
            "User-agent: ClaudeBot\n"
            "Disallow: /b\n"
        )

        self.assertTrue(self.blocked(robots, "/a"))
        self.assertTrue(self.blocked(robots, "/b"))
        self.assertFalse(self.blocked(robots, "/c"))

    def test_empty_disallow_blocks_nothing(self):
        self.assertFalse(self.blocked("User-agent: *\nDisallow:\n", "/a"))


class TestListablePages(unittest.TestCase):
    def test_blocked_pages_are_not_listable(self):
        for path in (
            "/careers/results",
            "/microcloud/thank-you",
            "/partners/thank-you",
            "/tests/_form-generator",
        ):
            with self.subTest(path=path):
                self.assertFalse(is_listable(path))

    def test_noindex_pages_are_not_listable(self):
        for path in ("/search", "/navigation", "/navigation/navigation-nojs"):
            with self.subTest(path=path):
                self.assertFalse(is_listable(path))

    def test_redirected_pages_are_not_listable(self):
        self.assertFalse(is_listable("/partners/contact-us"))

    def test_normal_pages_are_listable(self):
        for path in ("/", "/contact-us", "/careers", "/maas"):
            with self.subTest(path=path):
                self.assertTrue(is_listable(path))


class TestSitemapTreeFilter(unittest.TestCase):
    def setUp(self):
        app.testing = True
        self.client = app.test_client()
        patch = mock.patch.object(
            sitemap_filter.directory_parser.app,
            "get_git_last_modified_time",
            return_value=None,
        )
        patch.start()
        self.addCleanup(patch.stop)

    def listed_paths(self, node, paths=None):
        paths = [] if paths is None else paths
        if "sitemap_exclude" not in node:
            paths.append(node["name"] or "/")
        for child in node["children"]:
            self.listed_paths(child, paths)
        return paths

    def test_sitemap_parser_lists_only_listable_pages(self):
        response = self.client.get("/sitemap_parser")

        self.assertEqual(response.status_code, 200)
        paths = self.listed_paths(response.get_json())
        self.assertIn("/contact-us", paths)
        self.assertEqual([path for path in paths if not is_listable(path)], [])

    def test_generated_sitemap_omits_unlistable_pages(self):
        with app.test_request_context():
            xml = sitemap_filter.generate_sitemap(
                str(ROOT / "templates"), SITE, exclude_paths=["templates"]
            )

        locs = re.findall(r"<loc>(.*?)</loc>", xml)
        self.assertIn(f"{SITE}/contact-us", locs)
        for unwanted in (
            "/navigation/navigation-nojs",
            "/careers/results",
            "/microcloud/thank-you",
        ):
            self.assertNotIn(SITE + unwanted, locs)

    def test_partners_sitemap_omits_the_thank_you_page(self):
        response = self.client.get("/partners/sitemap.xml")

        self.assertEqual(response.status_code, 200)
        self.assertNotIn(f"{SITE}/partners/thank-you", sitemap_urls(response))


class TestAdvertisedSitemapsAreCrawlable(unittest.TestCase):
    """A URL must not be both advertised and blocked by robots.txt"""

    def test_sitemaps_are_not_blocked(self):
        robots = (ROOT / "robots.txt").read_text(encoding="utf-8")
        listed = re.findall(r"^Sitemap:\s*(\S+)", robots, re.M)
        index = ElementTree.fromstring(
            (ROOT / "templates" / "sitemap-index.xml").read_bytes()
        )
        listed += [loc.text for loc in index.iter(f"{SITEMAP_NS}loc")]
        sitemaps = {url[len(SITE) :] for url in listed}  # noqa: E203

        self.assertIn("/blog/sitemap.xml", sitemaps)
        self.assertEqual(
            sorted(
                path
                for path in sitemaps
                if robots_rules().blocked_for_any_group(path)
            ),
            [],
        )


class TestNavigationAndContactUs(unittest.TestCase):
    def setUp(self):
        app.testing = True
        self.client = app.test_client()

    def get(self, path):
        with mock.patch.dict(os.environ, {"FLASK_ENV": "production"}):
            return self.client.get(path)

    def test_navigation_is_crawlable_but_noindex(self):
        self.assertFalse(robots_rules().blocked_for_any_group("/navigation"))

        for path in ("/navigation", "/navigation/navigation-nojs"):
            with self.subTest(path=path):
                response = self.get(path)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(
                    response.headers.get("X-Robots-Tag"), "noindex"
                )

    def test_contact_us_is_crawlable_with_title_and_description(self):
        self.assertFalse(robots_rules().blocked_for_any_group("/contact-us"))

        response = self.get("/contact-us")
        html = response.get_data(as_text=True)

        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.headers.get("X-Robots-Tag"))
        self.assertRegex(html, r"<title>[^<]*Contact us[^<]*</title>")
        self.assertRegex(
            html,
            r'<meta name="description"\s+content="[^"]*Contact information',
        )


class TestBlogSitemapSkipsBlockedSlugs(unittest.TestCase):
    def setUp(self):
        app.testing = True
        self.client = app.test_client()
        self.sitemaps = [
            app.view_functions["blog_sitemap"].sitemap,
            app.view_functions["maas_blog_sitemap"].sitemap,
        ]
        for sitemap in self.sitemaps:
            sitemap.clear_cache()
            self.addCleanup(sitemap.clear_cache)

    def request_sitemap(self, views, path, slugs):
        patch = mock.patch.object(
            views.api, "request", return_value=FakeResponse(slugs)
        )
        patch.start()
        self.addCleanup(patch.stop)
        return sitemap_urls(self.client.get(path))

    def test_slugs_blocked_by_a_robots_prefix_are_omitted(self):
        slugs = ["thank-you-cc", "archive-of-news", "ordinary-post"]

        self.assertEqual(
            self.request_sitemap(blog_views, "/blog/sitemap.xml", slugs),
            [f"{SITE}/blog/ordinary-post"],
        )

    def test_maas_blog_slugs_are_checked_against_the_maas_path(self):
        slugs = ["archive-of-news", "ordinary-post"]

        self.assertEqual(
            self.request_sitemap(
                maas_blog_views, "/maas/blog/sitemap.xml", slugs
            ),
            [f"{SITE}/maas/blog/ordinary-post"],
        )


if __name__ == "__main__":
    unittest.main()
