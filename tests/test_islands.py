import html
import json
import os
import tempfile
import unittest

from webapp.islands import Islands

MANIFEST = {
    "loader": "/static/js/dist/islands/client-abc123.js",
    "islands": {
        "finder": {
            "hydrate": True,
            "html": "<ul><li>Juju &amp; charms</li></ul>",
            "props": {"items": ['Juju & "charms"', "</script>"]},
        },
        "summary": {"hydrate": False, "html": "<p>Static</p>"},
    },
}


class TestIslands(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = os.path.join(self.tmp.name, "islands-manifest.json")
        with open(self.path, "w", encoding="utf-8") as manifest_file:
            json.dump(MANIFEST, manifest_file)
        self.islands = Islands(self.path)

    def tearDown(self):
        self.tmp.cleanup()

    def test_hydrated_island_has_root_props_and_html(self):
        out = str(self.islands.render("finder"))
        self.assertTrue(out.startswith('<div class="ds" data-island="finder"'))
        self.assertIn("<ul><li>Juju &amp; charms</li></ul>", out)
        self.assertTrue(out.endswith("</div>"))

    def test_props_round_trip_through_the_attribute(self):
        out = str(self.islands.render("finder"))
        attribute = out.split('data-props="', 1)[1].split('"', 1)[0]
        # No raw quotes or tags can break out of the attribute...
        self.assertNotIn("<", attribute)
        self.assertNotIn('"', attribute)
        # ...and the browser gets the original JSON back.
        self.assertEqual(
            json.loads(html.unescape(attribute)),
            MANIFEST["islands"]["finder"]["props"],
        )

    def test_static_island_has_no_hydration_attributes(self):
        out = str(self.islands.render("summary"))
        self.assertEqual(out, '<div class="ds"><p>Static</p></div>')

    def test_unknown_island_renders_an_empty_root(self):
        with self.assertLogs("webapp.islands", level="WARNING"):
            out = str(self.islands.render("nope"))
        self.assertEqual(
            out, '<div class="ds" data-island-missing="nope"></div>'
        )

    def test_missing_manifest_does_not_break_the_page(self):
        islands = Islands(os.path.join(self.tmp.name, "missing.json"))
        with self.assertLogs("webapp.islands", level="WARNING"):
            out = str(islands.render("finder"))
        self.assertIn('data-island-missing="finder"', out)

    def test_loader_url_comes_from_the_manifest(self):
        self.assertEqual(
            self.islands.loader(), "/static/js/dist/islands/client-abc123.js"
        )

    def test_loader_is_empty_without_a_build(self):
        islands = Islands(os.path.join(self.tmp.name, "missing.json"))
        self.assertEqual(islands.loader(), "")

    def test_rebuilt_manifest_is_picked_up(self):
        self.islands.render("summary")
        updated = {
            "islands": {"summary": {"hydrate": False, "html": "<p>New</p>"}}
        }
        with open(self.path, "w", encoding="utf-8") as manifest_file:
            json.dump(updated, manifest_file)
        os.utime(self.path, (1, 1))
        self.assertIn("<p>New</p>", str(self.islands.render("summary")))


if __name__ == "__main__":
    unittest.main()
