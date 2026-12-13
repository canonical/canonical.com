# Standard library
import flask
import requests
import math
import datetime
import yaml
import json
import logging
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlparse, urlunparse, unquote
from geopy.geocoders import Nominatim
from geopy.distance import geodesic
from cachetools import TTLCache, cached
import re

from webapp.case_studies import (
    filter_case_studies,
    get_case_study_tags,
    get_legacy_case_study_templates,
    get_public_case_studies,
    get_static_case_studies,
    is_case_study_published,
    sort_case_studies,
)
from webapp.utils.constants import CACHE_TTL

logger = logging.getLogger(__name__)


def json_asset_query(file_name):
    """
    A JSON endpoint to request JSON assets from the asset manager
    """
    try:
        response = requests.get(
            url=f"https://assets.ubuntu.com/v1/{file_name}",
            timeout=15,
        )
        json = response.json()
    except requests.exceptions.Timeout:
        flask.current_app.extensions["sentry"].captureException()
        return flask.jsonify({"error": "Asset request timed out"}), 504
    except requests.HTTPError:
        flask.current_app.extensions["sentry"].captureException()
        return flask.jsonify({"error": "Asset not found"}), 404

    return flask.jsonify(json)


# Case studies
def build_case_study_index():
    def case_study_index():
        page = flask.request.args.get("page", default=1, type=int)
        preview = flask.request.args.get("preview")
        language = flask.request.args.get("language", default=None, type=str)
        tag = flask.request.args.get("tag", default=None, type=str)
        limit = 21
        offset = (page - 1) * limit

        case_studies = sort_case_studies(get_static_case_studies())
        filtered_case_studies = filter_case_studies(
            case_studies, language=language, tag=tag
        )
        current_total = len(filtered_case_studies)
        total_pages = math.ceil(current_total / limit)
        metadata = filtered_case_studies[offset : offset + limit]

        return flask.render_template(
            "case-study/index.html",
            metadata=metadata,
            page=page,
            preview=preview,
            language=language,
            posts_per_page=limit,
            total_pages=total_pages,
            current_page=page,
            tags=get_case_study_tags(case_studies),
        )

    return case_study_index


def case_study_metadata_json():
    """Expose published case-study cards for other Canonical sites."""
    pages = get_public_case_studies()
    return flask.jsonify({"total_count": len(pages), "pages": pages})


def case_study_metadata_yaml():
    """Expose published case-study cards as YAML."""
    response = flask.make_response(
        yaml.safe_dump(
            get_public_case_studies(), sort_keys=False, allow_unicode=True
        )
    )
    response.headers["Content-Type"] = "application/yaml; charset=utf-8"
    response.cache_control.max_age = CACHE_TTL
    return response


def serve_case_study(page_path):
    """Serve a published static case study from its YAML entry."""
    requested_path = f"/case-study/{page_path}"
    entry = next(
        (
            entry
            for entry in get_static_case_studies()
            if entry["path"] == requested_path
            and entry.get("active") != "false"
        ),
        None,
    )
    if not entry:
        flask.abort(404)
    return flask.render_template(f"case-study/{page_path}.html")


def serve_legacy_case_study(legacy_path):
    """Serve a migrated case study at its original /engage URL."""
    original_path = f"/engage/{legacy_path}"
    cleaned_path = "/".join(part.strip() for part in original_path.split("/"))
    if cleaned_path != original_path and is_case_study_published(cleaned_path):
        return flask.redirect(cleaned_path, code=301)
    template = get_legacy_case_study_templates().get(original_path)
    if not template or not is_case_study_published(original_path):
        flask.abort(404)
    return flask.render_template(template)


def redirect_legacy_case_study(legacy_path):
    """Redirect the interim /case-study/legacy URL to the original URL."""
    template = f"case-study/legacy/{legacy_path}.html"
    legacy_templates = get_legacy_case_study_templates()
    for original_path, template_path in legacy_templates.items():
        if template_path == template and is_case_study_published(
            original_path
        ):
            return flask.redirect(original_path, code=301)
    flask.abort(404)


# Events
# Cache geocoding results for 24 hours (86400 seconds)
geocode_cache = TTLCache(maxsize=1000, ttl=86400)


@cached(cache=geocode_cache)
def geocode_location(location_name, timeout=3):
    """Geocode a location and cache the result"""
    try:
        geolocator = Nominatim(user_agent="canonical-events")
        result = geolocator.geocode(location_name, timeout=timeout)
        return result
    except Exception:
        return None


def _prefix_engage_path(event):
    path = event.get("path", "")
    if path.startswith("/engage"):
        event["path"] = "https://ubuntu.com" + path


def build_events_index(engage_docs):
    def events_index():
        limit = 50
        search_query = flask.request.args.get("q", default=None, type=str)

        (
            metadata,
            count,
            active_count,
            current_total,
        ) = engage_docs.get_index(
            limit, offset=None, tag_value=None, key="type", value="event"
        )
        # Filter out events without topic_name
        metadata = [event for event in metadata if event.get("topic_name")]
        total_pages = math.ceil(current_total / limit)
        is_location_search = False
        clean_search = search_query.strip() if search_query else None

        # Search by location or keyword
        if clean_search:
            # Geolocation search
            try:
                search_location = geocode_location(search_query)
                if search_location:
                    is_location_search = True
                    search_coords = (
                        search_location.latitude,
                        search_location.longitude,
                    )

                    # Get coordinates of all event_locations if available
                    for event in metadata:
                        location = event.get("event_location")
                        if location:
                            try:
                                event_location = geocode_location(location)
                                if event_location:
                                    event_coords = (
                                        event_location.latitude,
                                        event_location.longitude,
                                    )
                                    distance = geodesic(
                                        search_coords, event_coords
                                    ).km
                                    event["distance"] = round(distance, 2)
                            except Exception:
                                logger.debug(
                                    "Could not compute distance for %r",
                                    location,
                                    exc_info=True,
                                )

                    # Filter and sort events by distance
                    metadata = [
                        event for event in metadata if "distance" in event
                    ]
                    metadata.sort(
                        key=lambda x: x.get("distance", float("inf"))
                    )
            except Exception:
                is_location_search = False

            # Keyword search
            if not is_location_search:
                search_lower = search_query.lower()
                metadata = [
                    event
                    for event in metadata
                    if (
                        search_lower in event.get("topic_name", "").lower()
                        or search_lower
                        in event.get("event_location", "").lower()
                    )
                ]

            # Convert to DD Month YYYY format
            today = datetime.datetime.now().date()
            valid_events = []
            for events in metadata:
                _prefix_engage_path(events)
                date = events.get("event_date", None)
                if date:
                    try:
                        event_date = datetime.datetime.strptime(
                            date, "%d/%m/%Y"
                        ).date()
                        # Filter past events
                        if event_date >= today:
                            formatted_date = event_date.strftime("%d %B %Y")
                            events["event_date"] = formatted_date
                            valid_events.append(events)
                    except ValueError:
                        pass
            metadata = valid_events

        # Default events
        else:
            today = datetime.datetime.now().date()
            valid_events = []
            for events in metadata:
                _prefix_engage_path(events)
                # Convert date to DD Month YYYY format
                date = events.get("event_date", None)
                if date:
                    try:
                        event_date = datetime.datetime.strptime(
                            date, "%d/%m/%Y"
                        ).date()
                        # Filter past events
                        if event_date >= today:
                            formatted_date = event_date.strftime("%d %B %Y")
                            events["event_date"] = formatted_date
                            valid_events.append(events)
                    except ValueError:
                        pass
            metadata = valid_events

        # Sort by earliest upcoming event
        metadata.sort(
            key=lambda x: datetime.datetime.strptime(
                x.get("event_date", "31 December 1999"), "%d %B %Y"
            ),
        )

        return flask.render_template(
            "events/index.html",
            forum_url=engage_docs.api.base_url,
            metadata=metadata,
            posts_per_page=limit,
            total_pages=total_pages,
            query=search_query,
        )

    return events_index


def build_canonical_days_index(engage_docs):
    def canonical_days_index():
        limit = 50
        (
            metadata,
            count,
            active_count,
            current_total,
        ) = engage_docs.get_index(
            limit,
            offset=None,
            tag_value="roadshow",
            key="type",
            value="roadshow",
        )
        total_pages = math.ceil(current_total / limit)

        for events in metadata:
            # Prefix all engage paths with full URL
            path = events.get("path", "")
            if path.startswith("/engage"):
                events["path"] = "https://ubuntu.com" + path

            # Convert date to DD Month YYYY format
            date = events.get("event_date")
            if date:
                formatted_date = datetime.datetime.strptime(
                    date, "%d/%m/%Y"
                ).strftime("%d %B %Y")
                events["event_date"] = formatted_date

        # Only show events with event metadata
        valid_events = []
        for events in metadata:
            if (
                events.get("event_location")
                and events.get("event_region")
                and events.get("event_date")
            ):
                # Check if event_date is in the future then append
                event_date = datetime.datetime.strptime(
                    events["event_date"], "%d %B %Y"
                ).date()
                today = datetime.datetime.now().date()
                if event_date >= today:
                    valid_events.append(events)
        metadata = valid_events

        # Sort by earliest event
        metadata.sort(
            key=lambda x: datetime.datetime.strptime(
                x.get("event_date", "31 December 1999"), "%d %B %Y"
            ),
            reverse=False,
        )

        return flask.render_template(
            "events/canonical-days.html",
            forum_url=engage_docs.api.base_url,
            metadata=metadata,
            posts_per_page=limit,
            total_pages=total_pages,
        )

    return canonical_days_index


def append_utms_cookie_to_ubuntu_links(response):
    """
    Append utms cookie parameter to all ubuntu.com links in HTML responses
    """
    if response.mimetype == "text/html" and response.is_sequence:
        # The body of HTML responses varies by the "utms" cookie, so
        # shared caches (e.g. content-cache) must not serve a variant
        # built for one cookie value to other users
        response.vary.add("Cookie")

        cookie_value = flask.request.cookies.get("utms")

        if cookie_value:
            # Decode the URI encoded cookie value
            cookie_value = unquote(cookie_value)
            data = response.get_data(as_text=True)

            # Find all href attributes pointing to ubuntu.com
            pattern = r'href=["\']([^"\']*ubuntu\.com[^"\']*)["\']'

            def add_cookie_to_url(match):
                url = match.group(1)
                # Parse URL to properly handle fragments (hash)
                parsed = urlparse(url)

                # Determine separator: use & if query params exist, otherwise ?
                separator = "&" if parsed.query else "?"

                # Build new query string with cookie value
                new_query = (
                    f"{parsed.query}{separator}{cookie_value}"
                    if parsed.query
                    else cookie_value
                )

                # Reconstruct URL with updated query string
                new_url = urlunparse(
                    (
                        parsed.scheme,
                        parsed.netloc,
                        parsed.path,
                        parsed.params,
                        new_query,
                        parsed.fragment,
                    )
                )

                return f'href="{new_url}"'

            data = re.sub(pattern, add_cookie_to_url, data)
            response.set_data(data)

    return response


@lru_cache(maxsize=1)
def _load_lastmod_manifest():
    """Load templates/lastmod-manifest.json (built by
    scripts/generate-lastmod-manifest.py), since production ships no .git
    to read history from directly."""
    manifest_path = (
        Path(flask.current_app.root_path).parent
        / "templates"
        / "lastmod-manifest.json"
    )
    try:
        with open(manifest_path) as manifest_file:
            return json.load(manifest_file)
    except (OSError, json.JSONDecodeError):
        return {}


def get_file_last_modified(file_path):
    """Date (YYYY-MM-DD) file_path (under templates/) was last changed,
    from the lastmod manifest, falling back to filesystem mtime for a
    file the manifest doesn't know about yet."""
    templates_dir = Path(flask.current_app.root_path).parent / "templates"
    rel_path = file_path.relative_to(templates_dir).as_posix()

    manifest = _load_lastmod_manifest()
    if rel_path in manifest:
        return manifest[rel_path]

    return datetime.datetime.fromtimestamp(file_path.stat().st_mtime).strftime(
        "%Y-%m-%d"
    )


def get_articles_from_category(category_dir, category_slug):
    """
    Get articles from markdown files in a category directory.

    Args:
        category_dir: Path object to the category directory
        category_slug: The slug of the category

    Returns:
        A list of article dictionaries, sorted from most to least
        recently published (by the `publish_date` frontmatter field).
        Articles missing `publish_date` sort to the end.
    """
    articles = []

    for md_file in category_dir.glob("*.md"):
        try:
            with open(md_file, "r", encoding="utf-8") as f:
                content = f.read()

            # Parse YAML frontmatter
            if content.startswith("---"):
                parts = content.split("---", 2)
                if len(parts) >= 2:
                    try:
                        frontmatter = yaml.safe_load(parts[1])
                        context = frontmatter.get("context", {}) or {}
                        article_slug = md_file.stem

                        publish_date = context.get("publish_date")
                        # yaml may parse ISO dates into date/datetime objects;
                        # accept strings too and normalise.
                        if isinstance(publish_date, datetime.datetime):
                            publish_date = publish_date.date()
                        elif isinstance(publish_date, str):
                            try:
                                publish_date = datetime.date.fromisoformat(
                                    publish_date
                                )
                            except ValueError:
                                logger.warning(
                                    f"Invalid publish_date in {md_file}: "
                                    f"{publish_date!r}"
                                )
                                publish_date = None

                        # Build article metadata
                        article = {
                            "hero_title": context.get(
                                "hero_title", md_file.stem
                            ),
                            "description": context.get("description", ""),
                            "url": (
                                f"/knowledge/{category_slug}/"
                                f"{article_slug}"
                            ),
                            "tag": context.get("tag", ""),
                            "publish_date": publish_date,
                            "last_modified": get_file_last_modified(md_file),
                        }
                        articles.append(article)
                    except yaml.YAMLError:
                        logger.error(f"YAML parsing error in {md_file}")
        except Exception as e:
            logger.error(f"Error reading {md_file}: {e}")

    # Sort most → least recently published. Articles without a publish_date
    # fall to the end; ties break alphabetically by hero_title for stability.
    articles.sort(
        key=lambda a: (
            a["publish_date"] is None,
            -(a["publish_date"].toordinal() if a["publish_date"] else 0),
            a["hero_title"].lower(),
        )
    )

    return articles


def get_knowledge_sections():
    """
    Traverse all directories within knowledge/ and
    extract title, description, and articles from each category.

    Returns:
        A list of dictionaries with 'slug', 'title', 'description',
        and 'articles' keys
    """
    templates_dir = Path(flask.current_app.root_path).parent / "templates"
    knowledge_dir = templates_dir / "knowledge"

    sections = []

    if knowledge_dir.exists():
        # Iterate through all subdirectories in knowledge/
        for category_dir in sorted(knowledge_dir.iterdir()):

            # Skip non-directories and files starting with underscore
            if not category_dir.is_dir() or category_dir.name.startswith("_"):
                continue

            index_file = category_dir / "index.html"

            if index_file.exists():
                try:
                    with open(index_file, "r", encoding="utf-8") as f:
                        content = f.read()

                    # Extract title and description using regex
                    title_match = re.search(
                        r"{%\s*set\s+title\s*=\s*['\"]([^'\"]+)['\"]", content
                    )
                    title = (
                        title_match.group(1)
                        if title_match
                        else category_dir.name
                    )
                    description_match = re.search(
                        r"{%\s*set\s+description\s*=\s*['\"]([^'\"]+)['\"]",
                        content,
                    )
                    description = (
                        description_match.group(1) if description_match else ""
                    )

                    # Get articles from markdown files
                    articles = []
                    if category_dir.exists():
                        articles = get_articles_from_category(
                            category_dir, category_dir.name
                        )

                    # A section page changes when its own template changes,
                    # or when any of the articles it lists change.
                    last_modified = get_file_last_modified(index_file)
                    if articles:
                        last_modified = max(
                            last_modified,
                            *(a["last_modified"] for a in articles),
                        )

                    sections.append(
                        {
                            "slug": category_dir.name,
                            "title": title,
                            "description": description,
                            "articles": articles,
                            "last_modified": last_modified,
                        }
                    )

                except Exception as e:
                    flask.current_app.logger.warning(
                        f"Error retrieving knowledge section "
                        f"{category_dir.name}: {e}"
                    )

    return sections


def get_parent_last_modified(index_file, child_dates=()):
    """Last-modified date for a parent/index page: the most recent of its
    own template and child_dates (e.g. last-modified dates of the pages
    it links to)."""
    last_modified = get_file_last_modified(index_file)
    if child_dates:
        last_modified = max(last_modified, *child_dates)

    return last_modified


def build_knowledge_index():
    """
    Build the main knowledge index by scanning all category directories
    for hero titles and descriptions.

    Returns:
        A view function that renders the main index with all categories
    """

    def knowledge_index():
        sections = get_knowledge_sections()
        return flask.render_template("knowledge/index.html", sections=sections)

    return knowledge_index


def build_knowledge_category_index(category_slug):
    """
    Build a knowledge category index by scanning markdown files
    in the category directory.

    Args:
        category_slug: The slug of the category (e.g., 'ubuntu-and-linux')

    Returns:
        A view function that renders the index with article metadata
    """

    def knowledge_category_index():
        templates_dir = Path(flask.current_app.root_path).parent / "templates"
        category_dir = templates_dir / "knowledge" / category_slug

        articles = []

        # Scan for markdown files in the category directory
        if category_dir.exists():
            articles = get_articles_from_category(category_dir, category_slug)

        return flask.render_template(
            f"knowledge/{category_slug}/index.html", articles=articles
        )

    return knowledge_category_index


def google_ads_verification():
    """
    Serve the Google Ads account-access verification token from the domain
    root. Google fetches /Google-Ads.txt directly and does not reliably
    follow redirects, so this is served in place via a dedicated route.
    Keep the backing file blank when there is no active access request to
    avoid publishing an outdated instruction.
    """
    return flask.send_from_directory(
        flask.current_app.static_folder, "files/Google-Ads.txt"
    )
