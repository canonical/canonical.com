# Standard library
import datetime
import logging
import re
from functools import lru_cache

# Packages
import yaml
from canonicalwebteam.discourse.app import URL_METADATA_KEYS
from canonicalwebteam.discourse.parsers.base_parser import (
    LANGUAGE_MAP,
    normalize_link,
)

logger = logging.getLogger(__name__)

CASE_STUDIES_FILE = "case-studies.yaml"

# Language codes offered by the /case-study index language filter
ALLOWED_LANGUAGES = {
    "en",
    "zh-TW",
    "de",
    "es",
    "fr",
    "it",
    "kr",
    "pt",
    "ru",
    "tr",
}

_EPOCH = datetime.datetime.min.replace(tzinfo=datetime.timezone.utc)


def _parse_created(value):
    """Parse `created` as a timezone-aware datetime."""
    if isinstance(value, datetime.datetime):
        parsed = value
    elif isinstance(value, datetime.date):
        parsed = datetime.datetime.combine(value, datetime.time.min)
    else:
        parsed = datetime.datetime.fromisoformat(str(value))
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=datetime.timezone.utc)
    return parsed


def _normalise_entry(entry):
    """Match the shape the Discourse parser produced for legacy pages."""
    normalised = dict(entry)
    normalised["type"] = "case study"
    for key in URL_METADATA_KEYS:
        if key in normalised:
            normalised[key] = normalize_link(normalised[key])
    for key in ("path", "original_path"):
        if key in normalised:
            normalised[key] = "/".join(
                part.strip() for part in normalised[key].split("/")
            )
    if "language" in normalised:
        language = normalised["language"]
        normalised["language"] = LANGUAGE_MAP.get(
            str(language).strip().lower(), language
        )
    active = normalised.get("active", "true")
    if isinstance(active, bool):
        active = str(active).lower()
    else:
        active = str(active).strip()
    # Preserve legacy capitalisation; it affects ordering and preview links.
    normalised["active"] = active
    normalised["created"] = _parse_created(normalised.get("created"))
    return normalised


@lru_cache(maxsize=4)
def get_static_case_studies(path=CASE_STUDIES_FILE):
    """Load static case study metadata from case-studies.yaml."""
    try:
        with open(path) as case_studies_file:
            entries = yaml.safe_load(case_studies_file) or []
    except FileNotFoundError:
        logger.warning("Static case studies file not found: %s", path)
        return []

    return [_normalise_entry(entry) for entry in entries]


def get_legacy_case_study_templates():
    """Map original /engage URLs to their migrated template paths."""
    templates = {}
    for entry in get_static_case_studies():
        original_path = entry.get("original_path")
        if not original_path:
            continue
        relative_path = original_path.removeprefix("/engage/")
        parts = [
            part.strip() for part in relative_path.split("/") if part.strip()
        ]
        templates[original_path] = (
            "case-study/legacy/" + "/".join(parts) + ".html"
        )
    return templates


def is_case_study_published(path):
    """Return whether a migrated case study is publicly accessible."""
    return any(
        entry.get("original_path") == path and entry.get("active") != "false"
        for entry in get_static_case_studies()
    )


def get_public_case_studies():
    """Return published, normalized card metadata for API consumers."""
    fields = (
        "topic_name",
        "path",
        "subtitle",
        "tags",
        "meta_image",
        "language",
        "created",
        "type",
    )
    pages = []
    for entry in sort_case_studies(get_static_case_studies()):
        if entry.get("active") == "false":
            continue
        page = {key: entry[key] for key in fields if key in entry}
        page["created"] = entry["created"].isoformat()
        pages.append(page)
    return pages


def rewrite_case_study_sitemap(xml_sitemap):
    """Use original /engage URLs and omit inactive legacy pages."""
    templates = get_legacy_case_study_templates()
    original_by_template = {
        template: original for original, template in templates.items()
    }
    pattern = re.compile(
        r"<url>\s*<loc>(?P<url>https://canonical\.com/"
        r"case-study/legacy/[^<]+)</loc>.*?</url>",
        re.DOTALL,
    )

    def replace(match):
        interim_url = match.group("url")
        interim_template = (
            interim_url.removeprefix("https://canonical.com/") + ".html"
        )
        original_path = original_by_template.get(interim_template)
        if not original_path:
            return match.group(0)
        if not is_case_study_published(original_path):
            return ""
        return match.group(0).replace(
            interim_url, f"https://canonical.com{original_path}"
        )

    return pattern.sub(replace, xml_sitemap)


def rewrite_case_study_parser_tree(tree):
    """Apply original legacy URLs to a directory_parser tree."""
    templates = get_legacy_case_study_templates()
    original_by_template = {
        "/" + template.removesuffix(".html"): original
        for original, template in templates.items()
    }

    def visit(node):
        name = node.get("name")
        original_path = original_by_template.get(name)
        if original_path:
            if not is_case_study_published(original_path):
                return None
            node["name"] = original_path
        node["children"] = [
            child
            for child in (visit(child) for child in node.get("children", []))
            if child is not None
        ]
        return node

    return visit(tree)


def sort_case_studies(entries):
    """Sort active entries first, then newest `created` first."""
    return sorted(
        entries,
        key=lambda entry: (
            entry.get("active") == "true",
            entry.get("created") or _EPOCH,
        ),
        reverse=True,
    )


def filter_case_studies(entries, language=None, tag=None):
    """Exclude inactive entries, then apply language and tag filters."""
    filtered = []
    for entry in entries:
        if entry.get("active") == "false":
            continue
        if language:
            entry_language = str(entry.get("language") or "").lower()
            if entry_language != language.lower():
                continue
        if tag:
            entry_tags = str(entry.get("tags") or "").lower()
            if tag.strip().lower() not in entry_tags:
                continue
        filtered.append(entry)
    return filtered


def get_case_study_tags(entries, discourse_tags=()):
    """Union of local and optional Discourse tags, cleaned and sorted."""
    tags = {tag.strip() for tag in discourse_tags if tag.strip()}
    for entry in entries:
        if entry.get("tags"):
            tags.update(tag.strip() for tag in entry["tags"].split(","))
    return sorted({tag for tag in tags if tag})
