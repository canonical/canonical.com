import unittest

from bs4 import BeautifulSoup

from webapp.app import app
from webapp.seo import canonical_url


def canonical_for(path):
    with app.test_request_context(path, base_url="https://canonical.com"):
        return canonical_url()


class TestCanonicalUrl(unittest.TestCase):
    def test_homepage_drops_every_query_string(self):
        for query in ("?q=ocatoto", "?ocatoto", "?s=ocatoto", "?page=2"):
            with self.subTest(query=query):
                self.assertEqual(
                    canonical_for("/" + query), "https://canonical.com/"
                )

    def test_tracking_params_are_dropped(self):
        self.assertEqual(
            canonical_for("/about?utm_source=x&gh_src=y&_ga=z&q=term"),
            "https://canonical.com/about",
        )

    def test_allowlisted_params_are_kept_in_stable_order(self):
        self.assertEqual(
            canonical_for("/blog?utm_source=x&tag=b&page=2&tag=a"),
            "https://canonical.com/blog?page=2&tag=b&tag=a",
        )
        self.assertEqual(
            canonical_for("/case-study?language=de&s=x"),
            "https://canonical.com/case-study?language=de",
        )

    def test_numeric_params_reject_free_text(self):
        self.assertEqual(
            canonical_for("/about?page=ocatoto&year=&month=-1"),
            "https://canonical.com/about",
        )

    def test_careers_filters_are_not_canonical_variants(self):
        for query in (
            "filter=Support%20Engineering",
            "filter=Support+Engineering",
            "filter=engineering&search=x",
        ):
            with self.subTest(query=query):
                self.assertEqual(
                    canonical_for("/careers/all?" + query),
                    "https://canonical.com/careers/all",
                )

    def test_first_page_canonicalises_to_the_base_url(self):
        for path, expected in (
            (
                "/blog/latest-news?page=1",
                "https://canonical.com/blog/latest-news",
            ),
            ("/case-study?page=01", "https://canonical.com/case-study"),
            (
                "/case-study?page=1&language=de",
                "https://canonical.com/case-study?language=de",
            ),
            (
                "/case-study?page=2",
                "https://canonical.com/case-study?page=2",
            ),
            (
                "/case-study?tag=abc",
                "https://canonical.com/case-study?tag=abc",
            ),
        ):
            with self.subTest(path=path):
                self.assertEqual(canonical_for(path), expected)

    def test_rendered_page_uses_the_canonical(self):
        app.testing = True
        client = app.test_client()

        def rendered_canonical(path):
            html = client.get(path).get_data(as_text=True)
            link = BeautifulSoup(html, "html.parser").select_one(
                'link[rel="canonical"]'
            )
            return link["href"]

        self.assertEqual(
            rendered_canonical("/?q=ocatoto&utm_source=x"),
            "http://localhost/",
        )
        self.assertEqual(
            rendered_canonical("/?s=ocatoto"), "http://localhost/"
        )


if __name__ == "__main__":
    unittest.main()
