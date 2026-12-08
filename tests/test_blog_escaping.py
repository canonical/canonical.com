import unittest
from html.parser import HTMLParser
from unittest.mock import patch

from webapp.app import app, blog_views, unescape_html

# The WordPress REST API returns term names already entity-encoded
WP_TAG_NAME = "security &amp; compliance"
EXPECTED_TEXT = "security & compliance"


class _PageParser(HTMLParser):
    """Collect <title>, meta content attributes and tag chip text."""

    def __init__(self):
        super().__init__()
        self.meta = {}
        self.title = ""
        self.chips = []
        self.h1s = []
        self._in = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "meta":
            key = attrs.get("property") or attrs.get("name")
            if key:
                self.meta[key] = attrs.get("content")
        elif tag == "title":
            self._in = "title"
        elif tag == "h1":
            self._in = "h1"
            self.h1s.append("")
        elif tag == "span" and "p-chip__value" in attrs.get("class", ""):
            self._in = "chip"
            self.chips.append("")

    def handle_endtag(self, tag):
        if tag in ("title", "h1", "span"):
            self._in = None

    def handle_data(self, data):
        if self._in == "title":
            self.title += data
        elif self._in == "h1":
            self.h1s[-1] += data
        elif self._in == "chip":
            self.chips[-1] += data


def _parse(response):
    parser = _PageParser()
    parser.feed(response.get_data(as_text=True))
    return parser


class TestUnescapeHtmlFilter(unittest.TestCase):
    def test_decodes_entities(self):
        self.assertEqual(unescape_html(WP_TAG_NAME), EXPECTED_TEXT)

    def test_handles_none(self):
        self.assertEqual(unescape_html(None), "")

    def test_registered_as_template_filter(self):
        self.assertIs(app.jinja_env.filters["unescape_html"], unescape_html)


class TestBlogTagEscaping(unittest.TestCase):
    def setUp(self):
        app.testing = True
        self.client = app.test_client()

    def _get_tag_page(self, tag_name):
        context = {
            "current_page": 1,
            "total_pages": 1,
            "total_posts": 0,
            "articles": [],
            "title": "Blog",
            "tag": {"id": 1, "name": tag_name, "slug": "test-tag"},
        }
        with patch.object(type(blog_views), "get_tag", return_value=context):
            response = self.client.get("/blog/tag/test-tag")
        self.assertEqual(response.status_code, 200)
        return response

    def test_tag_page_is_not_double_escaped(self):
        response = self._get_tag_page(WP_TAG_NAME)
        html = response.get_data(as_text=True)
        page = _parse(response)

        self.assertNotIn("&amp;amp;", html)
        expected_title = f'Blog posts tagged "{EXPECTED_TEXT}"'
        self.assertEqual(page.title.strip(), f"{expected_title} | Canonical")
        self.assertIn(expected_title, [h.strip() for h in page.h1s])

    def test_tag_page_meta_titles_keep_quotes_inside_attribute(self):
        response = self._get_tag_page(WP_TAG_NAME)
        page = _parse(response)

        expected = f'Blog posts tagged "{EXPECTED_TEXT}" | Canonical'
        self.assertEqual(page.meta.get("og:title"), expected)
        self.assertEqual(page.meta.get("twitter:title"), expected)

    def test_tag_page_escapes_markup_in_tag_name(self):
        response = self._get_tag_page('x" onmouseover="alert(1)<b>')
        html = response.get_data(as_text=True)

        self.assertNotIn('onmouseover="alert(1)', html)
        self.assertNotIn("<b>", html)


class TestBlogArticleTagChips(unittest.TestCase):
    def setUp(self):
        app.testing = True
        self.client = app.test_client()

    def test_article_tag_chip_is_not_double_escaped(self):
        article = {
            "id": 1,
            "slug": "test-article",
            "title": {"rendered": "Test article"},
            "content": {"rendered": "<p>Body</p>"},
            "excerpt": {"raw": "Excerpt"},
            "date": "1 January 2026",
            "date_gmt": "2026-01-01T00:00:00",
            "modified_gmt": "2026-01-01T00:00:00",
            "author": {
                "id": 1,
                "name": "Author",
                "slug": "author",
                "avatar_urls": {"96": ""},
            },
            "image": None,
            "group": None,
        }
        context = {
            "article": article,
            "tags": [{"id": 1, "name": WP_TAG_NAME, "slug": "test-tag"}],
            "related_articles": [],
        }
        with patch.object(
            type(blog_views), "get_article", return_value=context
        ):
            response = self.client.get("/blog/test-article")

        self.assertEqual(response.status_code, 200)
        self.assertNotIn("&amp;amp;", response.get_data(as_text=True))
        self.assertEqual(
            [c.strip() for c in _parse(response).chips], [EXPECTED_TEXT]
        )


if __name__ == "__main__":
    unittest.main()
