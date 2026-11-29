"""
Svelte islands: Svelte components rendered into Jinja pages.

`yarn build-islands` (part of `yarn build-js`) renders each island to HTML at
build time and writes static/js/dist/islands/islands-manifest.json. Templates
place an island with ``{{ island("product-finder") }}``. Islands built with
``hydrate: true`` are made interactive in the browser by
static/js/dist/islands/client.js, using the same props the build rendered
them with.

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

    def render(self, name):
        """
        Return the island's root element with its server-rendered HTML.

        If the island isn't in the manifest (not built yet, as in the Python
        tests, or a typo), return an empty root so the page still renders.
        """
        entry = self._load().get("islands", {}).get(name)
        if entry is None:
            if name not in self._warned:
                self._warned.add(name)
                logger.warning(
                    "Svelte island %r is not in %s; run `yarn build-islands`",
                    name,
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

        # The HTML is this repo's own build output, rendered by Svelte, which
        # escaped every value that came from props.
        return (
            Markup('<div class="ds"{}>').format(attributes)
            + Markup(entry["html"])
            + Markup("</div>")
        )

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
