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
        "vanilla": {
            "hydrate": True,
            "territory": "vanilla",
            "html": '<section class="p-section"></section>',
            "props": {},
        },
        "vanilla-static": {
            "hydrate": False,
            "territory": "vanilla",
            "html": '<section class="p-section"></section>',
        },
        "directory": {
            "routes": {
                "": {
                    "title": "Products by category",
                    "description": "Every section",
                    "hydrate": False,
                    "html": "<p>Index</p>",
                },
                "kubernetes": {
                    "title": "Kubernetes products",
                    "description": "Kubernetes section",
                    "hydrate": True,
                    "html": "<p>Kubernetes</p>",
                    "props": {"view": "section"},
                },
            }
        },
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

    def test_vanilla_island_root_is_outside_pragma_territory(self):
        out = str(self.islands.render("vanilla"))
        self.assertTrue(out.startswith('<div data-island="vanilla"'))
        self.assertNotIn('class="ds"', out)
        self.assertIn('<section class="p-section"></section>', out)

    def test_static_vanilla_island_is_a_plain_div(self):
        out = str(self.islands.render("vanilla-static"))
        self.assertEqual(
            out, '<div><section class="p-section"></section></div>'
        )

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

    def test_route_renders_that_routes_html_and_props(self):
        out = str(self.islands.render("directory", "kubernetes"))
        self.assertIn('data-island="directory"', out)
        self.assertIn("<p>Kubernetes</p>", out)
        self.assertIn("&#34;view&#34;:&#34;section&#34;", out)

    def test_index_route_is_the_default_and_can_be_static(self):
        out = str(self.islands.render("directory"))
        self.assertEqual(out, '<div class="ds"><p>Index</p></div>')

    def test_route_metadata_for_views(self):
        self.assertEqual(
            self.islands.route("directory", "kubernetes"),
            {
                "title": "Kubernetes products",
                "description": "Kubernetes section",
                "hydrate": True,
            },
        )
        self.assertEqual(self.islands.routes("directory"), ["", "kubernetes"])

    def test_unknown_route_is_none_so_the_view_can_404(self):
        self.assertIsNone(self.islands.route("directory", "nope"))
        self.assertIsNone(self.islands.route("finder", ""))
        with self.assertLogs("webapp.islands", level="WARNING"):
            out = str(self.islands.render("directory", "nope"))
        self.assertIn('data-island-missing="directory"', out)


if __name__ == "__main__":
    unittest.main()
