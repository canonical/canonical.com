"""
Svelte islands: Svelte components rendered into Jinja pages.

`yarn build-islands` (part of `yarn build-js`) renders each island to HTML at
build time and writes static/js/dist/islands/islands-manifest.json. Templates
place an island with ``{{ island("product-finder") }}``. Islands built with
``hydrate: true`` are made interactive in the browser by
static/js/dist/islands/client.js, using the same props the build rendered
them with.

An island can also have routes: one build-time render per route, for pages
such as /islands-example/products/<category>. A view checks the route with
``islands.route(name, route)`` and the template places it with
``{{ island(name, route) }}``.

An island's root is ``.ds``, pragma's territory, unless it was built with
``territory: "vanilla"``: then the root is a plain ``<div>`` and Vanilla styles
the island's markup. Pragma components inside it bring their own ``.ds``.

See static/js/islands/README.md.
"""

import json
import logging
import os

from markupsafe import Markup

logger = logging.getLogger(__name__)

DEFAULT_MANIFEST = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "static",
    "js",
    "dist",
    "islands",
    "islands-manifest.json",
)


class Islands:
    """Reads the islands manifest and renders island roots for templates."""

    def __init__(self, manifest_path=DEFAULT_MANIFEST):
        self.manifest_path = manifest_path
        self._manifest = {}
        self._mtime = None
        self._warned = set()

    def _load(self):
        # Re-read when the file changes, so `yarn watch-islands` rebuilds show
        # up without restarting Flask. One stat call per island render.
        try:
            mtime = os.path.getmtime(self.manifest_path)
        except OSError:
            return {}
        if mtime != self._mtime:
            with open(self.manifest_path, encoding="utf-8") as manifest_file:
                self._manifest = json.load(manifest_file)
            self._mtime = mtime
        return self._manifest

    def _entry(self, name, route=None):
        """
        The manifest entry to render: the island itself or, for an island
        with routes, one route ("" is the island's index route).
        """
        island = self._load().get("islands", {}).get(name)
        if island is None:
            return None
        if "routes" in island:
            return island["routes"].get(route or "")
        return island if route is None else None

    def render(self, name, route=None):
        """
        Return the island's root element with its server-rendered HTML.

        If the island or route isn't in the manifest (not built yet, as in the
        Python tests, or a typo), return an empty root so the page still
        renders.
        """
        entry = self._entry(name, route)
        if entry is None:
            label = name if route is None else f"{name} {route!r}"
            if label not in self._warned:
                self._warned.add(label)
                logger.warning(
                    "Svelte island %s is not in %s; run `yarn build-islands`",
                    label,
                    self.manifest_path,
                )
            missing = Markup('<div class="ds" data-island-missing="{}"></div>')
            return missing.format(name)

        attributes = Markup("")
        if entry.get("hydrate"):
            props = json.dumps(entry.get("props", {}), separators=(",", ":"))
            # Markup.format escapes the JSON for the attribute; the browser
            # undoes it when the loader reads element.dataset.props.
            attributes = Markup(' data-island="{}" data-props="{}"').format(
                name, props
            )

        # Pragma's territory is `.ds`; a Vanilla island's root has no class,
        # so the Vanilla adapter's boundary doesn't switch Vanilla off in it.
        if entry.get("territory", "pragma") == "vanilla":
            root = Markup("<div{}>")
        else:
            root = Markup('<div class="ds"{}>')

        # The HTML is this repo's own build output, rendered by Svelte, which
        # escaped every value that came from props. The one exception is
        # compiled Vanilla macros: like the Jinja originals, they insert their
        # arguments as given, so those must be trusted (islands.config.mjs).
        return (
            root.format(attributes) + Markup(entry["html"]) + Markup("</div>")
        )

    def route(self, name, route=""):
        """
        Title, description and hydrate flag of one route of an island with
        routes, or None if the build made no such route: views return a 404.
        """
        island = self._load().get("islands", {}).get(name, {})
        entry = island.get("routes", {}).get(route)
        if entry is None:
            return None
        return {
            "title": entry.get("title", ""),
            "description": entry.get("description", ""),
            "hydrate": bool(entry.get("hydrate")),
        }

    def routes(self, name):
        """Every route the build made for an island, for links or sitemaps."""
        island = self._load().get("islands", {}).get(name, {})
        return list(island.get("routes", {}))

    def loader(self):
        """
        URL of the loader script, or "" if the islands aren't built.

        The file name carries a content hash, so it is linked as is, not
        through versioned_static(): island chunks import the loader by this
        exact URL, and a "?v=" variant would load it a second time.
        """
        return self._load().get("loader", "")


def init_islands(app, manifest_path=DEFAULT_MANIFEST):
    """Make ``island(name)`` and ``island_loader()`` available in templates."""
    islands = Islands(manifest_path)

    @app.context_processor
    def inject_islands():
        return {"island": islands.render, "island_loader": islands.loader}

    return islands
