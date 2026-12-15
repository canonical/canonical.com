# Standard library
import datetime
import logging
from functools import lru_cache

# Packages
import yaml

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
    """Match the shape the Discourse parser produces for legacy pages."""
    normalised = dict(entry)
    normalised["type"] = "case study"
    # The card template compares against the string "false"
    normalised["active"] = str(normalised.get("active", "true")).lower()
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


def merge_case_studies(static_entries, discourse_entries):
    """
    Merge static and legacy metadata, active first, newest `created` first.
    Static entries win over Discourse topics with the same path.
    """
    static_paths = {entry["path"] for entry in static_entries}
    merged = list(static_entries) + [
        entry
        for entry in discourse_entries
        if entry.get("path") not in static_paths
    ]
    merged.sort(
        key=lambda entry: (
            entry.get("active") == "true",
            entry.get("created") or _EPOCH,
        ),
        reverse=True,
    )
    return merged


def filter_case_studies(entries, language=None, tag=None):
    """
    Apply the index filters: exact language match, case-insensitive
    tag substring (like Discourse's `tags ~* tag`). Preview controls
    the card links, not which entries appear.
    """
    filtered = []
    for entry in entries:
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


def get_case_study_tags(static_entries, discourse_tags):
    """Union of static and Discourse tags, cleaned and sorted."""
    tags = {tag.strip() for tag in discourse_tags if tag.strip()}
    for entry in static_entries:
        if entry.get("tags"):
            tags.update(tag.strip() for tag in entry["tags"].split(","))
    return sorted({tag for tag in tags if tag})
