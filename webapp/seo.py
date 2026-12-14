from urllib.parse import urlencode

import flask

# Query parameters that select different content (blog, case study and
# archive listings), so a URL carrying them keeps its own canonical.
# Everything else (utm_*, gh_src, _ga, q, s, ...) is dropped, otherwise any
# external link can mint a self-canonical duplicate. Careers filters are
# applied client-side over identical HTML and are deliberately not listed.
CANONICAL_QUERY_PARAMS = frozenset(
    {"page", "tag", "language", "category", "group", "month", "year"}
)

# Parameters that only ever hold a number; a free-text value here would let a
# spam link create an indexable variant of any page.
NUMERIC_QUERY_PARAMS = frozenset({"page", "month", "year"})

# Paths served with X-Robots-Tag: noindex. /navigation is the no-JS menu that
# every page links to; it must be crawlable for the header to be seen.
NOINDEX_PATHS = frozenset(
    {"/search", "/navigation", "/navigation/navigation-nojs"}
)

# Values that select the same content as omitting the parameter, so ?page=1
# shares the canonical of the base URL.
DEFAULT_QUERY_PARAM_VALUES = {"page": 1}


def canonical_url():
    """The request URL without its query string, plus allowlisted params.

    The homepage never keeps a query string.
    """
    request = flask.request
    base = request.base_url
    if request.path == "/":
        return base

    params = []
    for key in sorted(CANONICAL_QUERY_PARAMS & set(request.args)):
        for value in request.args.getlist(key):
            if not value:
                continue
            if key in NUMERIC_QUERY_PARAMS and not value.isdecimal():
                continue
            if value.isdecimal() and DEFAULT_QUERY_PARAM_VALUES.get(
                key
            ) == int(value):
                continue
            params.append((key, value))

    if not params:
        return base
    return f"{base}?{urlencode(params)}"
