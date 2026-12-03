import unittest

from bs4 import BeautifulSoup

from webapp.app import app

# Navigation links that used to redirect on every page.
REDIRECTING_PATHS = (
    "/maas/docs",
    "/microstack",
    "/microstack/docs/single-node",
)
FINAL_NAV_PATHS = (
    "/maas/docs/stable/",
    "/openstack",
    "/openstack/docs/latest/tutorial/get-started-with-openstack/",
)


class TestNavigationLinks(unittest.TestCase):
    def setUp(self):
        app.testing = True
        html = app.test_client().get("/").get_data(as_text=True)
        soup = BeautifulSoup(html, "html.parser")
        self.hrefs = [a["href"] for a in soup.select("a[href]")]

    def test_navigation_links_skip_redirects(self):
        for path in REDIRECTING_PATHS:
            with self.subTest(path=path):
                self.assertNotIn(path, self.hrefs)
        for path in FINAL_NAV_PATHS:
            with self.subTest(path=path):
                self.assertIn(path, self.hrefs)

    def test_links_carry_no_tracking_params(self):
        for href in self.hrefs:
            with self.subTest(href=href):
                self.assertNotRegex(href, r"[?&](_gl|_ga|_gcl_\w+)=")


if __name__ == "__main__":
    unittest.main()
