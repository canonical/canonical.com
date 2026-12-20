# Standard library
import calendar
import datetime
import gzip
import hashlib
import json
import logging
import os
import re
from http.client import responses
from pathlib import Path
from typing import List
from urllib.parse import parse_qs, urlencode, urlparse
from flask_cors import cross_origin
from cachetools import TTLCache, cached
import requests
import semver
import random

import bleach
import canonicalwebteam.directory_parser as directory_parser
import flask
import markdown
import yaml
import sentry_sdk

# Packages
from sentry_sdk.integrations.flask import FlaskIntegration
from canonicalwebteam import image_template
from canonicalwebteam.blog import BlogAPI, BlogViews, build_blueprint
from canonicalwebteam.discourse import (
    DiscourseAPI,
    DocParser,
    Docs,
    EngagePages,
    TutorialParser,
    Tutorials,
    ResponseCache,
)
from canonicalwebteam.flask_base.app import FlaskBase
from canonicalwebteam.flask_base.env import get_flask_env
from canonicalwebteam.form_generator import FormGenerator
from canonicalwebteam.search import build_search_view
from canonicalwebteam.templatefinder import TemplateFinder
from jinja2 import ChoiceLoader, FileSystemLoader
from requests.exceptions import ConnectionError, HTTPError, RetryError
from werkzeug.exceptions import HTTPException
from urllib3.exceptions import MaxRetryError
from slugify import slugify

# Local
from canonicalwebteam.markdown_response import MarkdownResponse
from webapp.announcement_bar import should_show_announcement_bar
from webapp.views import (
    json_asset_query,
    build_case_study_index,
    build_events_index,
    build_canonical_days_index,
    append_utms_cookie_to_ubuntu_links,
    build_knowledge_index,
    build_knowledge_category_index,
    google_ads_verification,
)
from webapp.application import application_bp
from webapp.canonical_cla.views import (
    canonical_cla_api_github_login,
    canonical_cla_api_github_logout,
    canonical_cla_api_launchpad_login,
    canonical_cla_api_launchpad_logout,
    canonical_cla_api_proxy,
)
from webapp.careers import (
    DEPARTMENT_LIST,
    group_by_department,
    get_all_departments,
)
from webapp.greenhouse import Greenhouse, HarvestV3
from webapp.handlers import init_handlers
from webapp import llms
from webapp.navigation import (
    build_navigation,
    get_current_page_bubble,
    get_navigation,
    split_list,
)
from webapp.openapi_parser import parse_openapi, read_yaml_from_url
from webapp.partners import Partners
from webapp.recaptcha import load_recaptcha_config, verify_recaptcha
from webapp.requests_session import get_requests_session
from webapp.sitemaps import (
    index_sitemap,
    home_sitemap,
    careers_sitemap,
    partners_sitemap,
    knowledge_sitemap,
)
from webapp.utils.juju_doc_search import (
    DOMAIN_INFO,
    process_and_sort_results,
    search_all_docs,
)
from webapp import ubuntu_pro_description as _upsd
from webapp.utils.constants import CACHE_TTL

logger = logging.getLogger(__name__)

# Sitemaps that are already generated and don't need to be updated.
# Can be seen on /sitemap.xml
with open("dynamic-sitemaps.yaml") as sitemaps_file:
    DYNAMIC_SITEMAPS = yaml.safe_load(sitemaps_file.read())

# LLM-friendly site index (https://llmstxt.org/): templates/llms.txt (hand
# written) plus curated extra links from llms.yaml. Built once at startup,
# like the config above, rather than on every request.
LLMS_TXT = llms.build_llms_txt("templates/llms.txt", "llms.yaml")


# Web tribe websites custom search ID
search_engine_id = "adb2397a224a1fe55"

app = FlaskBase(
    __name__,
    "canonical.com",
    template_folder="../templates",
    static_folder="../static",
    template_404="404.html",
    template_500="500.html",
)

# Markdown endpoint for LLM/crawler optimization
# Serves any page as Markdown via ?format=md query parameter
MarkdownResponse(app)

RECAPTCHA_CONFIG = load_recaptcha_config()
RECAPTCHA_SITE_KEY = RECAPTCHA_CONFIG.get("site_key")
if not RECAPTCHA_SITE_KEY:
    logger.error("RECAPTCHA_SITE_KEY is missing!")


# ChoiceLoader attempts loading templates from each path in successive order
directory_parser_templates = (
    Path(directory_parser.__file__).parent / "templates"
)
loader = ChoiceLoader(
    [
        FileSystemLoader("templates"),
        FileSystemLoader("node_modules/vanilla-framework/templates/"),
        FileSystemLoader("static/js/modules/vanilla-framework/"),
        FileSystemLoader(str(directory_parser_templates)),
    ]
)

# Loader supplied to jinja_loader overwrites default jinja_loader
app.jinja_loader = loader
search_session = get_requests_session()
discourse_session = get_requests_session()
ubuntu_discourse_cache = ResponseCache(ttl=CACHE_TTL)

app.register_blueprint(application_bp, url_prefix="/careers/application")


# Prepare forms
form_template_path = "shared/forms/form-template.html"
form_loader = FormGenerator(app, form_template_path)
form_loader.load_forms()


CANONICAL_HOSTS = ("", "canonical.com", "www.canonical.com")


def get_modal_form(urls):
    """
    Find the first link in urls that opens a contact form modal on another
    canonical.com page ("<page>#get-in-touch"), so the linking page can
    render that modal itself. Returns {"path": <load_form path>,
    "modal_id": <modal element ID>}, or None if no link opens a modal form.
    """
    for url in urls:
        modal_form = _get_link_modal_form(url)
        if modal_form:
            return modal_form

    return None


def _get_link_modal_form(url):
    parsed_url = urlparse(url or "")
    page_path = "/" + parsed_url.path.strip("/")
    if (
        parsed_url.netloc not in CANONICAL_HOSTS
        or parsed_url.fragment != "get-in-touch"
        or page_path == "/"
    ):
        return None

    form_path = _get_page_form_path(page_path)
    if form_path is None:
        return None

    form_file = form_loader.form_metadata[form_path]["file_path"]
    with open(form_file, encoding="utf-8") as form_json:
        form = json.load(form_json)["form"][form_path]

    modal_id = form.get("modalId")
    return {"path": form_path, "modal_id": modal_id} if modal_id else None


def _get_page_form_path(page_path):
    form_info = form_loader.form_metadata.get(page_path)
    if form_info:
        # Child pages use their parent's form
        return form_info.get("parent_path", page_path)

    # Some forms aren't keyed by their page's URL, e.g. the form on
    # /solutions/open-source-security is "/open-source-security", so fall
    # back to the only form defined next to the page's template
    page_dir = form_loader.templates_folder / page_path.lstrip("/")
    form_paths = [
        path
        for path, info in form_loader.form_metadata.items()
        if not info.get("is_child") and info["file_path"].parent == page_dir
    ]
    return form_paths[0] if len(form_paths) == 1 else None


app.jinja_env.globals["get_modal_form"] = get_modal_form


def unique_id(prefix="id"):
    """
    Return an ID that is unique within the current request, such as
    "image-caption-1", for linking elements with aria-describedby.
    """
    counters = flask.g.setdefault("unique_id_counters", {})
    counters[prefix] = counters.get(prefix, 0) + 1
    return f"{prefix}-{counters[prefix]}"


app.jinja_env.globals["unique_id"] = unique_id

# Sentry setup
sentry_dsn = get_flask_env("SENTRY_DSN")
environment = get_flask_env("FLASK_ENV", "production")


def sentry_before_send(event, hint):
    """
    Filter Sentry events.
    Excludes all 4xx errors and upstream connection failures.
    """
    if "exc_info" in hint:
        _, exc_value, _ = hint["exc_info"]
        # Check if the exception is an HTTPException
        # (which includes 4xx errors)
        if (
            isinstance(exc_value, HTTPException)
            and 400 <= exc_value.code < 500
        ):
            # return None to discard the event
            return None
        # Also filter requests.exceptions.HTTPError for 4xx upstream responses
        if isinstance(exc_value, requests.exceptions.HTTPError):
            response = getattr(exc_value, "response", None)
            if response is not None and 400 <= response.status_code < 500:
                return None
        # Sample 5% of transient upstream connection failures
        # (e.g. WordPress API being unavailable)
        if isinstance(exc_value, (MaxRetryError, RetryError, ConnectionError)):
            error_msg = str(exc_value)

            # Sample blog/WordPress API retry errors
            if "/wp-json/wp/v2" in error_msg:
                # Drop 95% of blog API retry errors. This is log sampling,
                # not security, so the standard PRNG is fine.
                if random.random() > 0.05:  # nosec B311
                    return None
    return event


if sentry_dsn:
    sentry_sdk.init(
        dsn=sentry_dsn,
        send_default_pii=True,
        environment=environment,
        integrations=[FlaskIntegration()],
        before_send=sentry_before_send,
    )

init_handlers(app)


@app.route("/")
def index():
    return flask.render_template("index.html")


app.add_url_rule("/sitemap.xml", view_func=index_sitemap)
app.add_url_rule("/sitemap-links.xml", view_func=home_sitemap)
app.add_url_rule("/asset/<file_name>", view_func=json_asset_query)
app.add_url_rule("/Google-Ads.txt", view_func=google_ads_verification)


# OpenStack resources blog section
# tag_ids:
# openstack - 1327
def render_openstack_blogs():
    blogs = BlogViews(
        api=BlogAPI(session=get_requests_session()),
        category_ids=[4878],
        # kubeflow-news, not-ubuntu, langkr
        excluded_tags=[3408, 3960, 4491],
        tag_ids=[1327],
        per_page=4,
        blog_title="OpenStack blogs",
    )
    openstack_articles = blogs.get_index()["articles"]
    sorted_articles = sorted(openstack_articles, key=lambda x: x["date"])
    return flask.render_template(
        "/openstack/resources.html", blogs=sorted_articles
    )


app.add_url_rule("/openstack/resources", view_func=render_openstack_blogs)


with open("navigation.yaml") as nav_file:
    navigation = yaml.safe_load(nav_file.read())

with open("products.yaml") as products_file:
    products = yaml.safe_load(products_file.read())

app.add_url_rule(
    "/search",
    "search",
    build_search_view(
        app=app,
        session=search_session,
        template_path="search.html",
        search_engine_id=search_engine_id,
        featured=navigation,
    ),
)


@app.route("/secure-boot-master-ca.crl")
def secure_boot():
    return flask.send_from_directory(
        "../static/files", "secure-boot-master-ca.crl"
    )


@app.route("/.well-known/security.txt")
def security_txt():
    """
    Security contact details (RFC 9116). Update the Expires field in
    static/files/security.txt before it passes.
    """
    return flask.send_from_directory("../static/files", "security.txt")


@app.route("/juju/docs/search", methods=["GET"])
def search_docs():
    """Main search function that fetches and ranks documentation results."""
    query = flask.request.args.get("q", "").strip()
    if not query:
        return flask.redirect("/juju/docs")

    results = search_all_docs(query)
    sorted_results = process_and_sort_results(results, query)

    return flask.render_template(
        "juju/docs/search.html",
        query=query,
        sorted_results=sorted_results,
        domain_info=DOMAIN_INFO,
    )


@app.route("/juju/latest.json")
@cross_origin()
@cached(cache=TTLCache(maxsize=128, ttl=CACHE_TTL))
def get_latest_versions():
    try:
        result = {}

        # get dashboard version
        dashboard_response = requests.get(
            "/".join(
                [
                    "https://api.github.com",
                    "repos",
                    "canonical",
                    "juju-dashboard",
                    "releases",
                    "latest",
                ]
            ),
            timeout=15,
        )
        dashboard_json_response = dashboard_response.json()
        result["dashboard"] = dashboard_json_response["tag_name"]

        # Get juju versions
        juju_response = requests.get(
            "https://api.github.com/repos/juju/juju/releases", timeout=15
        )
        juju_json_response = juju_response.json()
        juju_versions = []
        for release in juju_json_response:
            if release["draft"] or release["prerelease"]:
                continue
            # get semver
            version = semver.VersionInfo.parse(
                release["tag_name"].replace("juju-", "").lstrip("v")
            )
            # Reduce to latest for each major.minor
            if not list(
                filter(
                    lambda value: version.major == value.major
                    and version.minor == value.minor,
                    juju_versions,
                )
            ):
                juju_versions.append(version)

        # Reformat to a string
        juju_versions = [
            str(version.finalize_version()) for version in juju_versions
        ]
        result["juju"] = sorted(juju_versions)
        return result
    except Exception as e:
        return {"error": str(e)}, 500


# Career departments
@app.route("/careers/results")
def handle_careers_results():
    with get_requests_session() as session:
        greenhouse = Greenhouse.from_session(session)
        return careers_results(greenhouse)


def careers_results(greenhouse):
    vacancies = []

    core_skills = flask.request.args.get("core-skills", "").split(",")
    vacancies = greenhouse.get_vacancies_by_skills(core_skills)

    vacancies_by_department = {slug: [] for slug in DEPARTMENT_LIST}
    for vacancy in vacancies:
        for department in vacancy.departments:
            if department.slug in vacancies_by_department:
                vacancies_by_department[department.slug].append(vacancy)

    context = {
        "departments": DEPARTMENT_LIST.values(),
        "vacancies": vacancies,
        "vacancies_by_department": vacancies_by_department,
        "recaptcha_site_key": RECAPTCHA_SITE_KEY,
    }

    return flask.render_template("careers/results.html", **context)


@app.route("/careers/sitemap.xml")
def handle_careers_sitemap():
    with get_requests_session() as session:
        greenhouse = Greenhouse.from_session(session)
        return careers_sitemap(greenhouse)


@app.route("/careers/feed")
def handle_careers_rss():
    with get_requests_session() as session:
        greenhouse = Greenhouse.from_session(session)
        return careers_rss(greenhouse)


def careers_rss(greenhouse):
    context = {"vacancies": greenhouse.get_vacancies()}

    xml_sitemap = flask.render_template("careers/rss.xml", **context)
    response = flask.make_response(xml_sitemap)
    response.headers["Content-Type"] = "application/xml"

    return response


def is_remote(job_post):
    location = job_post.get("location")
    if location is None:
        logger.error(f"location is None for job_post_id={job_post.get('id')}")
        return True
    location = location.lower()
    if "home based" in location:
        return True

    return False


V3_CONTROL_TYPES = {
    "short_text": "text",
    "attachment": "file",
    "long_text": "textarea",
    "boolean": "select",
    "single_select": "select",
    "multi_select": "select",
}


def build_job_application_questions(questions):
    """Build the application form model from Harvest V3 questions."""
    application_questions = []

    for question in questions:
        answer_type = question.get("answer_type")
        if answer_type == "hidden":
            continue

        if answer_type not in V3_CONTROL_TYPES:
            raise ValueError(
                f"unsupported Harvest V3 question type: {answer_type}"
            )

        submission_name = question["name"]
        label = question["label"]
        if submission_name == "phone_number":
            submission_name = "phone"
            label = "Phone"

        multiple = answer_type == "multi_select"
        if multiple and not submission_name.endswith("[]"):
            submission_name = f"{submission_name}[]"

        if answer_type == "boolean":
            options = [
                {"value": 0, "label": "No"},
                {"value": 1, "label": "Yes"},
            ]
        else:
            options = [
                {"value": option["id"], "label": option["label"]}
                for option in question.get("options", [])
            ]

        application_questions.append(
            {
                "control_type": V3_CONTROL_TYPES[answer_type],
                "description": question.get("description"),
                "label": label,
                "multiple": multiple,
                "options": options,
                "private": question.get("private", False),
                "required": question.get("required", False),
                "submission_name": submission_name,
            }
        )

    return application_questions


@app.route(
    "/careers/<regex('[0-9]+'):job_id>",
    methods=["GET", "POST"],
    defaults={"job_title": None},
)
@app.route(
    "/careers/<regex('[0-9]+'):job_id>/<job_title>", methods=["GET", "POST"]
)
def handle_job_details(job_id, job_title):
    """
    job_title is not used, but is included in the route to avoid
    breaking existing links
    """
    with get_requests_session() as session:
        greenhouse = Greenhouse.from_session(session)
        harvest = HarvestV3.from_session(session)
        return job_details(session, greenhouse, harvest, job_id)


def job_details(session, greenhouse, harvest, job_id):
    context = {
        "recaptcha_site_key": RECAPTCHA_SITE_KEY,
    }

    try:
        context["job"] = harvest.get_job_post(job_id)
        if not context["job"]:
            flask.abort(404)

        # Handle job posting that are no longer open
        if not context["job"].get("active") or not context["job"].get("live"):
            response = flask.make_response(
                flask.render_template(
                    "careers/404-job-closed.html", **context
                ),
                404,
            )
            response.headers["Cache-Control"] = (
                "public, "
                "max-age=600, "  # 5 minutes to allow for quick recovery
                "must-revalidate, "
                "stale-while-revalidate=0, "
                "stale-if-error=0"
            )
            return response

        job_post = greenhouse.get_vacancy(job_id)
        context["job"]["content"] = job_post.content
        context["job"]["application_questions"] = (
            build_job_application_questions(
                context["job"].get("questions", [])
            )
        )
        # the Board API owns location because Harvest V3 does not expose it
        context["job"]["location"] = job_post.location
        context["job"]["is_remote"] = is_remote(context["job"])

    except HTTPError as error:
        if error.response.status_code == 404:
            logger.exception(
                f"requesting details for non-existing job post {job_id=}"
            )
            flask.abort(404)
        else:
            raise error

    if flask.request.method == "POST":
        recaptcha_token = flask.request.form.get("recaptcha_token")
        recaptcha_passed = verify_recaptcha(
            session, recaptcha_token, "JOB_APPLY"
        )
        if not recaptcha_passed:
            context["message"] = {
                "type": "negative",
                "title": "Verification failed",
                "text": (
                    "Oops! We couldn't verify you're human. Please try again."
                ),
            }
            return flask.render_template("/careers/job-detail.html", **context)

        response = greenhouse.submit_application(
            flask.request.form, flask.request.files, job_id
        )
        if response.status_code == 200:
            return flask.render_template("/careers/thank-you.html", **context)

        else:
            logger.error(
                f"submit application error {response.status_code=} {job_id=}"
            )
            context["message"] = {
                "type": "negative",
                "title": f"Error {response.status_code}",
                "text": f"{response.reason}. Please try again!",
            }

    response = flask.make_response(
        flask.render_template("careers/job-detail.html", **context)
    )
    response.headers["Cache-Control"] = (
        "public, "
        "max-age=3600, "
        "must-revalidate, "
        "stale-while-revalidate=0, "
        "stale-if-error=0"
    )
    return response


@app.route("/careers/career-explorer")
def start_career():
    return flask.render_template(
        "/careers/career-explorer.html",
        recaptcha_site_key=RECAPTCHA_SITE_KEY,
    )


@app.route("/careers/early-careers")
def handle_early_careers():
    return flask.render_template(
        "/careers/early-careers.html",
        recaptcha_site_key=RECAPTCHA_SITE_KEY,
    )


@app.route("/careers/roles.json")
def handle_roles():
    """
    API endpoint for _navigation to consume
    roles by department section with the up to date roles.
    """
    with get_requests_session() as session:
        greenhouse = Greenhouse.from_session(session)
        return roles(greenhouse)


def roles(greenhouse):
    _, departments_overview = get_all_departments(
        greenhouse,
    )
    return flask.jsonify(departments_overview)


@app.route("/careers")
def handle_careers_index():
    """
    Create a dictionary containing number of roles, slug
    and department name for a given department
    """
    with get_requests_session() as session:
        greenhouse = Greenhouse.from_session(session)
        return careers_index(greenhouse)


def careers_index(greenhouse):
    all_departments, departments_overview = get_all_departments(greenhouse)

    return flask.render_template(
        "/careers/index.html",
        all_departments=all_departments,
        vacancies=[
            vacancy.to_dict() for vacancy in greenhouse.get_vacancies()
        ],
        departments_overview=departments_overview,
        recaptcha_site_key=RECAPTCHA_SITE_KEY,
    )


@app.route("/careers/all")
def handle_all_careers():
    with get_requests_session() as session:
        greenhouse = Greenhouse.from_session(session)
        return all_careers(greenhouse)


def all_careers(greenhouse):
    sorted_departments = group_by_department(greenhouse.get_vacancies())

    return flask.render_template(
        "/careers/all.html",
        sorted_departments=sorted_departments,
        vacancies=[
            vacancy.to_dict() for vacancy in greenhouse.get_vacancies()
        ],
        recaptcha_site_key=RECAPTCHA_SITE_KEY,
    )


@app.route("/careers/hiring-process")
def hiring_process():
    return flask.render_template(
        "careers/hiring-process/index.html",
        recaptcha_site_key=RECAPTCHA_SITE_KEY,
    )


# Company culture pages
@app.route("/careers/company-culture")
def culture():
    return flask.render_template(
        "careers/company-culture/index.html",
        recaptcha_site_key=RECAPTCHA_SITE_KEY,
    )


@app.route("/careers/company-culture/progression")
def handle_careers_progression():
    with get_requests_session() as session:
        greenhouse = Greenhouse.from_session(session)
        return careers_progression(greenhouse)


def careers_progression(greenhouse):
    all_departments, departments_overview = get_all_departments(greenhouse)

    return flask.render_template(
        "/careers/company-culture/progression.html",
        all_departments=all_departments,
        vacancies=[
            vacancy.to_dict() for vacancy in greenhouse.get_vacancies()
        ],
        departments_overview=departments_overview,
        recaptcha_site_key=RECAPTCHA_SITE_KEY,
    )


@app.route("/careers/company-culture/diversity")
def diversity():
    return flask.render_template(
        "careers/company-culture/diversity.html",
        recaptcha_site_key=RECAPTCHA_SITE_KEY,
    )


@app.route("/careers/company-culture/remote-work")
@app.route("/careers/company-culture/sustainability")
def handle_working_here_pages():
    with get_requests_session() as session:
        greenhouse = Greenhouse.from_session(session)
        return working_here_pages(greenhouse)


def working_here_pages(greenhouse):
    sprint_locations = [
        [{"lat": 51.53910042435768, "lng": -0.1416575585467801}, "London"],
        [{"lat": -33.876169534561576, "lng": 18.382182743342554}, "Cape Town"],
        [{"lat": 55.67473557077814, "lng": 12.602819433367}, "Copenhagen"],
        [{"lat": 50.09169724226367, "lng": 14.37895031427894}, "Prague"],
        [{"lat": 50.142222694420674, "lng": 8.614639914385569}, "Frankfurt"],
        [{"lat": 45.50800862995117, "lng": -73.58280686860392}, "Montreal"],
        [{"lat": 43.69252498079002, "lng": -79.35691360946339}, "Toronto"],
        [{"lat": 45.76429262112831, "lng": 4.835301390987176}, "Lyon"],
        [{"lat": 56.94768919486784, "lng": 24.10684305711006}, "Riga"],
        [{"lat": 52.07521864310495, "lng": 4.30832253022489}, "The Hague"],
        [{"lat": 40.41680094106089, "lng": -3.703487758724201}, "Madrid"],
        [{"lat": 49.28246559657245, "lng": -123.11863290828228}, "Vancouver"],
    ]

    return flask.render_template(
        f"{flask.request.path}.html",
        sprint_locations=sprint_locations,
        vacancies=[
            vacancy.to_dict() for vacancy in greenhouse.get_vacancies()
        ],
        recaptcha_site_key=RECAPTCHA_SITE_KEY,
    )


@app.route("/careers/<department_slug>")
def handle_department_group(department_slug):
    with get_requests_session() as session:
        greenhouse = Greenhouse.from_session(session)
        return department_group(greenhouse, department_slug)


def department_group(greenhouse, department_slug):
    departments = group_by_department(greenhouse.get_vacancies())

    if department_slug not in departments:
        flask.abort(404)

    department = departments[department_slug]

    # format edge case slugs
    formatted_slug = ""
    department_name = department["name"]
    if " & " in department_name:
        formatted_slug = department_name.replace(" & ", "+%26+")
    elif " " in department_name:
        formatted_slug = department_name.replace(" ", "+")

    featured_jobs = [job for job in department["vacancies"] if job.featured]
    fast_track_jobs = [
        job for job in department["vacancies"] if job.fast_track
    ]

    templates = []

    # Generate list of templates in the /templates/careers folder,
    # and remove the .html suffix
    for template in os.listdir("./templates/careers"):
        if template.endswith(".html"):
            template = template[:-5]
        templates.append(template)

    return flask.render_template(
        "careers/base.html",
        department=department,
        sorted_departments=departments,
        featured_jobs=featured_jobs,
        fast_track_jobs=fast_track_jobs,
        formatted_slug=formatted_slug,
        templates=templates,
        recaptcha_site_key=RECAPTCHA_SITE_KEY,
    )


# Partners
@app.route("/partners/find-a-partner")
def handle_find_a_partner():
    with get_requests_session() as session:
        partners_api = Partners(session)
        return find_a_partner(partners_api)


def find_a_partner(partners_api):
    partners = sorted(
        partners_api.get_partner_list(), key=lambda item: item["name"]
    )

    partners_length = len(partners)

    return flask.render_template(
        "/partners/find-a-partner.html",
        partners=partners,
        partners_length=partners_length,
    )


@app.route("/partners/channel-and-reseller")
@app.route("/partners/desktop")
@app.route("/partners/gsi")
@app.route("/partners/ihv-and-oem")
@app.route("/partners/public-cloud")
@app.route("/partners/iot-device")
@app.route("/partners/silicon")
@app.route("/partners/iot-device")
def handle_partner_details():
    with get_requests_session() as session:
        partners_api = Partners(session)
        return partner_details(partners_api)


def partner_details(partners_api):
    partners = partners_api._get(
        partners_api.partner_page_map[flask.request.path.split("/")[2]]
    )

    if flask.request.path == "/partners/silicon":
        template_path = "/partners/silicon/index.html"
    else:
        template_path = f"{flask.request.path}.html"

    return flask.render_template(template_path, partners=partners)


app.add_url_rule("/partners/sitemap.xml", view_func=partners_sitemap)


# Blog
class BlogView(flask.views.View):
    def __init__(self, blog_views):
        self.blog_views = blog_views


class BlogSitemapIndex(BlogView):
    def dispatch_request(self):
        with get_requests_session() as session:
            response = session.get(
                "https://admin.insights.ubuntu.com/sitemap_index.xml",
                timeout=15,
            )

            xml = response.text.replace(
                "https://admin.insights.ubuntu.com/",
                "https://canonical.com/blog/sitemap/",
            )
            xml = re.sub(r"<\?xml-stylesheet.*\?>", "", xml)

            response = flask.make_response(xml)
            response.headers["Content-Type"] = "application/xml"
            return response


class BlogSitemapPage(BlogView):
    def dispatch_request(self, slug):
        with get_requests_session() as session:
            response = session.get(
                f"https://admin.insights.ubuntu.com/{slug}.xml",
                timeout=15,
            )

            if response.status_code == 404:
                return flask.abort(404)

            xml = response.text.replace(
                "https://admin.insights.ubuntu.com/",
                "https://canonical.com/blog/",
            )
            xml = re.sub(r"<\?xml-stylesheet.*\?>", "", xml)

            response = flask.make_response(xml)
            response.headers["Content-Type"] = "application/xml"
            return response


blog_views = BlogViews(
    api=BlogAPI(session=get_requests_session()),
    category_ids=[4878],
    per_page=16,
)

app.add_url_rule(
    "/blog/sitemap.xml",
    view_func=BlogSitemapIndex.as_view("sitemap", blog_views=blog_views),
)
app.add_url_rule(
    "/blog/sitemap/<regex('.+'):slug>.xml",
    view_func=BlogSitemapPage.as_view("sitemap_page", blog_views=blog_views),
)

latest_news_blog_views = BlogViews(
    api=BlogAPI(session=get_requests_session()),
    category_ids=[4881],  # announcements
    per_page=16,
)


# Registered before the blog blueprint so this rule takes precedence over the
# library's built-in JSON "/blog/latest-news" endpoint.
@app.route("/blog/latest-news")
def blog_latest_news():
    page = flask.request.args.get("page", default=1, type=int)
    context = latest_news_blog_views.get_index(page=page)
    return flask.render_template("blog/latest-news.html", **context)


# The page above takes over "/blog/latest-news", so the JSON the latest-news
# JS module consumes is re-exposed here. Mirrors the library's blueprint
# endpoint (canonicalwebteam/blog/blueprint.py) and stays on blog_views so it
# keeps serving the site blog, not announcements.
@app.route("/blog/latest-news.json")
def blog_latest_news_json():
    context = blog_views.get_latest_news(
        tag_ids=flask.request.args.getlist("tag-id"),
        group_ids=flask.request.args.getlist("group-id"),
        limit=flask.request.args.get("limit", "3"),
        all_articles=flask.request.args.get("all-articles", "").lower()
        == "true",
    )
    return flask.jsonify(context)


app.register_blueprint(build_blueprint(blog_views), url_prefix="/blog")

# Knowledge hub
app.add_url_rule("/knowledge", view_func=build_knowledge_index())
app.add_url_rule("/knowledge/sitemap.xml", view_func=knowledge_sitemap)


def register_knowledge_category_routes():
    base_path = Path(app.root_path).parent / "templates" / "knowledge"

    if base_path.exists():
        for category_dir in sorted(base_path.iterdir()):
            if category_dir.is_dir() and not category_dir.name.startswith("_"):
                category_slug = category_dir.name
                app.add_url_rule(
                    f"/knowledge/{category_slug}",
                    view_func=build_knowledge_category_index(category_slug),
                    endpoint=f"knowledge_{category_slug}",
                )


# Register all knowledge hub category routes dynamically
register_knowledge_category_routes()


# Ubuntu Pro Description
@app.route("/legal/ubuntu-pro-description")
def ubuntu_pro_description():
    sections, metadata = _upsd.load_sections()
    return flask.render_template(
        "legal/ubuntu-pro-description/index.html",
        sections=sections,
        effective_date=metadata.get("effective_date", ""),
    )


@app.route("/legal/ubuntu-pro-description/print")
def ubuntu_pro_description_print():
    # Powers the "Export to PDF" feature. The browser opens this URL in a new
    # tab, auto-triggers window.print(), then closes via the afterprint event.
    # selected_sections controls which sections are rendered, making the export
    # tamper-proof: the user cannot alter the main page DOM to change the PDF.
    sections_param = flask.request.args.get("sections", "")
    selected_sections = [
        s.strip() for s in sections_param.split(",") if s.strip()
    ]
    sections, metadata = _upsd.load_sections(strip_h3_numbers=True)
    return flask.render_template(
        "legal/ubuntu-pro-description/_print.html",
        selected_sections=selected_sections,
        sections=sections,
        effective_date=metadata.get("effective_date", ""),
    )


# Template finder
template_finder_view = TemplateFinder.as_view("template_finder")
app.add_url_rule("/<path:subpath>", view_func=template_finder_view)


@app.context_processor
def inject_today_date():
    return {"current_year": datetime.date.today().year}


def get_countries_list() -> List[dict]:
    """
    Get a list of countries in a standard format
    """
    from pycountry import countries

    countries = [
        {
            "alpha2": country.alpha_2,
            "name": getattr(country, "common_name", country.name),
        }
        for country in list(countries)
    ]
    return sorted(countries, key=lambda x: x["name"])


@app.context_processor
def utility_processor():
    return {
        "image": image_template,
        "get_countries_list": get_countries_list,
    }


# Blog pagination
def modify_query(params):
    query_params = parse_qs(
        flask.request.query_string.decode("utf-8"), keep_blank_values=True
    )
    query_params.update(params)

    return urlencode(query_params, doseq=True)


def descending_years(end_year):
    now = datetime.datetime.now()
    return range(now.year, end_year, -1)


def months_list(year):
    months = []
    now = datetime.datetime.now()
    for i in range(1, 13):
        date = datetime.date(year, i, 1)
        if date < now.date():
            months.append({"name": date.strftime("%b"), "number": i})
    return months


def month_name(string):
    month = int(string)
    return calendar.month_name[month]


# Template context
@app.context_processor
def context():
    return {
        "modify_query": modify_query,
        "descending_years": descending_years,
        "months_list": months_list,
        "month_name": month_name,
        "get_current_page_bubble": get_current_page_bubble,
        "build_navigation": build_navigation,
        "split_list": split_list,
        "canonical_cla_api_url": os.getenv("CANONICAL_CLA_API_URL"),
        "get_navigation": get_navigation,
        "products_yaml": products,
    }


@app.template_filter()
def convert_to_kebab(kebab_input):
    words = re.findall(
        r"[A-Z]?[a-z]+|[A-Z]{2,}(?=[A-Z][a-z]|\d|\W|$)|\d+", kebab_input
    )

    return "-".join(map(str.lower, words))


@app.template_filter()
def get_nav_path(path):
    short_path = ""
    split_path = path.split("/")
    if len(split_path) > 1:
        short_path = path.split("/")[1]
    return short_path


@app.template_filter()
def get_secondary_nav_path(path):
    secondary_path = ""
    split_path = path.split("/")
    if len(split_path) > 2:
        secondary_path = path.split("/")[2]
    return secondary_path


@app.template_filter()
def slug(text):
    return slugify(text)


@app.template_filter()
def markup(text):
    return markdown.markdown(text)


@app.template_filter()
def filtered_html_tags(content):
    content = content.replace("<p>&nbsp;</p>", "")
    allowed_tags = [
        "iframe",
        "h2",
        "h3",
        "h4",
        "h5",
        "h6",
        "p",
        "a",
        "strong",
        "ul",
        "ol",
        "li",
        "i",
        "em",
        "br",
    ]
    allowed_attributes = {"iframe": allow_src, "a": "href"}

    return bleach.clean(
        content,
        tags=allowed_tags,
        attributes=allowed_attributes,
        strip=True,
    )


def allow_src(tag, name, value):
    allowed_sources = ["www.youtube.com", "www.vimeo.com"]
    if name in ("alt", "height", "width"):
        return True
    if name == "src":
        p = urlparse(value)
        return (not p.netloc) or p.netloc in allowed_sources
    return False


dqlite_docs = Docs(
    parser=DocParser(
        api=DiscourseAPI(
            base_url="https://discourse.dqlite.io/",
            session=discourse_session,
            cache=None,
        ),
        index_topic_id=34,
        url_prefix="/dqlite/docs",
    ),
    document_template="/dqlite/docs/document.html",
    url_prefix="/dqlite/docs",
    blueprint_name="dqlite_docs",
)

app.add_url_rule(
    "/dqlite/docs/search",
    "dqlite-docs-search",
    build_search_view(
        app=app,
        session=search_session,
        site="canonical.com/dqlite/docs",
        template_path="/dqlite/docs/search-results.html",
    ),
)

dqlite_docs.init_app(app)

MAAS_DISCOURSE_API_KEY = os.getenv("MAAS_DISCOURSE_API_KEY")
MAAS_DISCOURSE_API_USERNAME = os.getenv("MAAS_DISCOURSE_API_USERNAME")


maas_url_prefix = "/maas/docs"
maas_docs = Docs(
    parser=DocParser(
        api=DiscourseAPI(
            base_url="https://discourse.maas.io/",
            session=discourse_session,
            get_topics_query_id=2,
            cache=ubuntu_discourse_cache,
        ),
        index_topic_id=6662,
        url_prefix=maas_url_prefix,
        tutorials_index_topic_id=1289,
        tutorials_url_prefix="/maas",
    ),
    document_template="maas/docs/document.html",
    url_prefix=maas_url_prefix,
)


maas_docs.init_app(app)


app.add_url_rule(
    "/maas/docs/search",
    "maas-docs-search",
    build_search_view(
        app=app,
        session=search_session,
        site="canonical.com/maas/docs",
        template_path="/maas/docs/search-result.html",
    ),
)


@app.route("/maas/docs/api")
def maas_docs_api():
    """
    Show the MAAS API reference page
    """
    # Fetch the OpenAPI definition from GitHub and parse it
    definition_url = (
        "https://raw.githubusercontent.com"
        "/canonical/maas-openapi-yaml/main/openapi.yaml"
    )
    definition = read_yaml_from_url(
        definition_url, session=get_requests_session()
    )
    openapi = parse_openapi(definition)

    # Inject the OpenAPI responses into the template
    with open("templates/maas/docs/_api.html", "r") as f:
        template_content = f.read()
    rendered_body_html = flask.render_template_string(
        template_content, openapi=openapi, responses=responses
    )

    # Mock an API response, and manually call the parsers
    document = {
        "title": "MAAS API",
        "body_html": rendered_body_html,
        "updated": "unknown, this document is generated dynamically",
        "topic_path": "api",
    }
    maas_docs.parser.parse()
    navigations = maas_docs.parser.navigations
    maas_docs.parser.navigation = maas_docs.parser._generate_navigation(
        navigations, ""
    )

    response = flask.make_response(
        flask.render_template(
            "maas/docs/document.html",
            document=document,
            nav_items=maas_docs.parser.navigation["nav_items"],
            navigation=maas_docs.parser.navigation,
        )
    )

    # Cache for 1 day
    response.headers["Cache-Control"] = "public, max-age=86400"

    return response


tutorials_discourse = Tutorials(
    parser=TutorialParser(
        api=DiscourseAPI(
            base_url="https://discourse.maas.io/",
            session=get_requests_session(),
            api_key=MAAS_DISCOURSE_API_KEY,
            api_username=MAAS_DISCOURSE_API_USERNAME,
            get_topics_query_id=2,
            cache=ubuntu_discourse_cache,
        ),
        index_topic_id=1289,
        url_prefix="/maas/tutorials",
    ),
    document_template="maas/_tutorial.html",
    url_prefix="/maas/tutorials",
    blueprint_name="maas-tutorials",
)


@app.route("/maas/tutorials")
def maas_tutorials():
    tutorials_discourse.parser.parse()
    tutorials_discourse.parser.parse_topic(
        tutorials_discourse.parser.index_topic
    )
    tutorials = tutorials_discourse.parser.tutorials
    topic_list = []

    for item in tutorials:
        if item["categories"] not in topic_list:
            topic_list.append(item["categories"])
        item["categories"] = {
            "slug": item["categories"],
            "name": " ".join(
                [word.capitalize() for word in item["categories"].split("-")]
            ),
        }

    topic_list.sort()
    topics = []

    for topic in topic_list:
        topics.append(
            {
                "slug": topic,
                "name": " ".join(
                    [word.capitalize() for word in topic.split("-")]
                ),
            }
        )

    return flask.render_template(
        "maas/tutorials.html",
        tutorials=tutorials,
        topics=topics,
    )


tutorials_discourse.init_app(app)


MAAS_BLOG_URL = "/maas/blog"
maas_blog_api = BlogAPI(
    session=search_session,
    thumbnail_width=354,
    thumbnail_height=199,
)
maas_blog = build_blueprint(
    BlogViews(
        api=maas_blog_api,
        blog_title="MAAS Blog",
        tag_ids=[1304],
        category_ids=[4878],
    ),
)

app.register_blueprint(maas_blog, url_prefix=MAAS_BLOG_URL, name="maas_blog")

app.add_url_rule(
    "/maas/blog/sitemap.xml",
    view_func=BlogSitemapIndex.as_view(
        "maas_blog_sitemap", blog_views=maas_blog
    ),
)

app.add_url_rule(
    "/maas/blog/sitemap/<regex('.+'):slug>.xml",
    view_func=BlogSitemapPage.as_view(
        "maas_blog_sitemap_page", blog_views=maas_blog
    ),
)


@app.before_request
def handle_maas_goget():
    """
    Handle go-get requests for /maas and /maas/* before normal routing.
    Return metadata for Go package manager
    That allows to do things like
    `go get canonical.com/maas/core/src/maasagent`
    by using Git repository at https://code.launchpad.net/maas
    """
    path = flask.request.path
    if (
        path == "/maas" or path.startswith("/maas/")
    ) and flask.request.query_string == b"go-get=1":
        return flask.render_template("maas/gomod.html"), 200


@app.errorhandler(502)
def bad_gateway(e):
    prefix = "502 Bad Gateway: "
    if str(e).find(prefix) != -1:
        message = str(e)[len(prefix) :]
    return flask.render_template("502.html", message=message), 502


@app.errorhandler(401)
def unauthorized_error(error):
    return (
        flask.render_template("401.html", message=error.description),
        500,
    )


def get_user_country_by_tz():
    """
    Get user country by timezone using ISO 3166 country codes.
    We store the country codes and timezones as static JSON files in the
    static/files directory.

    Eventually we plan to merge this function with the one below, once we
    are confident that takeovers won't be broken.
    """
    APP_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    timezone = flask.request.args.get("tz")

    with open(
        os.path.join(APP_ROOT, "static/files/timezones.json"), "r"
    ) as file:
        timezones = json.load(file)

    with open(
        os.path.join(APP_ROOT, "static/files/countries.json"), "r"
    ) as file:
        countries = json.load(file)

    # Fallback to GB if timezone is invalid
    try:
        country_tz = timezones[timezone]
    except KeyError:
        country_tz = timezones["Europe/London"]

    # Check timezone of country alias if country code not found
    try:
        _country = country_tz["c"][0]
        country = countries[_country]
    except KeyError:
        try:
            alias = country_tz["a"]
            alias_tz = timezones[alias]
            _country = alias_tz["c"][0]
            country = countries[_country]
        except KeyError:
            country = "United Kingdom"
            _country = "GB"

    return flask.jsonify(
        {
            "country": country,
            "country_code": _country,
        }
    )


app.add_url_rule("/user-country-tz.json", view_func=get_user_country_by_tz)


app.add_url_rule(
    "/legal/contributors/agreement/api",
    methods=["POST", "GET"],
    view_func=canonical_cla_api_proxy,
)
app.add_url_rule(
    "/legal/contributors/agreement/api/github/logout",
    view_func=canonical_cla_api_github_logout,
)
app.add_url_rule(
    "/legal/contributors/agreement/api/github/login",
    view_func=canonical_cla_api_github_login,
)
app.add_url_rule(
    "/legal/contributors/agreement/api/launchpad/logout",
    view_func=canonical_cla_api_launchpad_logout,
)
app.add_url_rule(
    "/legal/contributors/agreement/api/launchpad/login",
    view_func=canonical_cla_api_launchpad_login,
)


@app.route("/multipass/download/<regex('windows|macos'):osname>")
def osredirect(osname):
    SITE_ROOT = os.path.realpath(os.path.dirname(__file__))
    json_path = os.path.join(
        SITE_ROOT, "../static/files/latest-multipass-releases.json"
    )
    release = json.load(open(json_path))
    return flask.redirect(release["installer_urls"][osname], code=302)


@app.after_request
def no_cache(response):
    if flask.request.path == "/static/files/latest-multipass-release.json":
        response.cache_control.max_age = None
        response.cache_control.no_store = True
        response.cache_control.public = False

    return response


@app.after_request
def default_cache_control(response):
    """
    Cache pages for 1 hour by default, instead of flask-base's 60s.
    Views that set their own max-age or mark the response
    no-store/no-cache/private are left untouched.
    """
    if (
        response.status_code == 200
        and not flask.request.path.startswith("/_status")
        and not response.cache_control.no_store
        and not response.cache_control.no_cache
        and not response.cache_control.private
        and type(response.cache_control.max_age) is not int
        # The announcement bar's markup varies by the visitor's dismissal
        # cookie; a shared public cache would serve one visitor's state to
        # everyone else for the cache lifetime.
        and not should_show_announcement_bar(flask.request.path)
    ):
        response.cache_control.max_age = 3600

    return response


# Canonical Academy
def cred_exam_content(**_):
    exam_name = flask.request.args.get("exam")
    syllabus_file = open(
        "templates/academy/exam-content/exam-content.json", "r"
    )
    syllabus_data = json.load(syllabus_file)
    if not any(exam_name == e["exam_name"] for e in syllabus_data):
        exam_name = syllabus_data[0]["exam_name"]
    return flask.render_template(
        "academy/exam-content/index.html",
        syllabus_data=syllabus_data,
        exam_name=exam_name,
    )


app.add_url_rule(
    "/academy/exam-content",
    view_func=cred_exam_content,
    methods=["GET"],
)

# Engage pages
DISCOURSE_API_KEY = os.getenv("DISCOURSE_API_KEY")
DISCOURSE_API_USERNAME = os.getenv("DISCOURSE_API_USERNAME")
engage_pages_discourse_api = DiscourseAPI(
    base_url="https://discourse.ubuntu.com/",
    session=get_requests_session(),
    get_topics_query_id=14,
    api_key=DISCOURSE_API_KEY,
    api_username=DISCOURSE_API_USERNAME,
    cache=ubuntu_discourse_cache,
)
engage_pages = EngagePages(
    api=engage_pages_discourse_api,
    category_id=51,
    page_type="engage-pages",
    exclude_topics=[17229, 18033, 17250],
)


case_study_path = "/case-study"
app.add_url_rule(
    case_study_path, view_func=build_case_study_index(engage_pages)
)


events_path = "/events"
app.add_url_rule(events_path, view_func=build_events_index(engage_pages))

canonical_days_path = "/events/canonical-days"
app.add_url_rule(
    canonical_days_path, view_func=build_canonical_days_index(engage_pages)
)

# Mir Server
discourse_api = DiscourseAPI(
    base_url="https://discourse.ubuntu.com/",
    session=search_session,
    api_key=DISCOURSE_API_KEY,
    api_username=DISCOURSE_API_USERNAME,
    cache=ubuntu_discourse_cache,
)


mir_url_prefix = "/mir/docs"
mir_docs = Docs(
    parser=DocParser(
        api=discourse_api,
        index_topic_id=27559,
        url_prefix=mir_url_prefix,
    ),
    blueprint_name="mir-server-docs",
    document_template="mir/docs/document.html",
    url_prefix=mir_url_prefix,
)

app.add_url_rule(
    "/mir/docs/search",
    "mir-docs-search",
    build_search_view(
        app=app,
        session=search_session,
        site="canonical.com/mir/docs",
        template_path="mir/docs/search-results.html",
    ),
)

mir_docs.init_app(app)

# Ceph documentation
MICROCEPH_DOCS_BASE_URL = "https://canonical.com/ceph/docs/"


def redirect_to_microceph_docs(path=""):
    path_parts = path.strip("/").split("/", 1)
    if path_parts[0] in ("stable", "latest"):
        version = path_parts[0]
        document_path = path_parts[1] if len(path_parts) == 2 else ""
    else:
        version = "stable"
        document_path = path.strip("/")

    destination = f"{MICROCEPH_DOCS_BASE_URL}{version}/"
    if document_path:
        destination += document_path
        if not Path(document_path).suffix:
            destination += "/"

    if flask.request.query_string:
        destination += f"?{flask.request.query_string.decode()}"

    return flask.redirect(destination, code=302)


app.add_url_rule(
    "/ceph/docs/microceph",
    "microceph-docs",
    redirect_to_microceph_docs,
    strict_slashes=False,
)
app.add_url_rule(
    "/ceph/docs/microceph/<path:path>",
    "microceph-docs-page",
    redirect_to_microceph_docs,
    strict_slashes=False,
)


def redirect_legacy_microceph_docs(path="", version="stable"):
    destination = f"/ceph/docs/microceph/{version}"
    if path:
        destination += f"/{path.strip('/')}"

    if flask.request.query_string:
        destination += f"?{flask.request.query_string.decode()}"

    return flask.redirect(destination, code=301)


app.add_url_rule(
    "/ceph/docs/stable",
    "legacy-microceph-docs",
    redirect_legacy_microceph_docs,
    strict_slashes=False,
)
app.add_url_rule(
    "/ceph/docs/stable/<path:path>",
    "legacy-microceph-docs-page",
    redirect_legacy_microceph_docs,
    strict_slashes=False,
)
app.add_url_rule(
    "/ceph/docs/latest",
    "legacy-microceph-docs-latest",
    redirect_legacy_microceph_docs,
    defaults={"version": "latest"},
    strict_slashes=False,
)
app.add_url_rule(
    "/ceph/docs/latest/<path:path>",
    "legacy-microceph-docs-latest-page",
    redirect_legacy_microceph_docs,
    defaults={"version": "latest"},
    strict_slashes=False,
)

charmed_ceph_url_prefix = "/ceph/docs/charmed-ceph"
charmed_ceph_docs = Docs(
    parser=DocParser(
        api=discourse_api,
        index_topic_id=17250,
        url_prefix=charmed_ceph_url_prefix,
    ),
    blueprint_name="charmed-ceph-docs",
    document_template="ceph/docs/charmed-ceph/document.html",
    url_prefix=charmed_ceph_url_prefix,
)

app.add_url_rule(
    "/ceph/docs/charmed-ceph/search",
    "charmed-ceph-docs-search",
    build_search_view(
        app=app,
        session=search_session,
        site="canonical.com/ceph/docs/charmed-ceph",
        template_path="ceph/docs/charmed-ceph/search-results.html",
    ),
)

charmed_ceph_docs.init_app(app)

# Microk8s
microk8s_url_prefix = "/microk8s/docs"
microk8s_discourse_api = Docs(
    parser=DocParser(
        api=DiscourseAPI(
            base_url="https://discuss.kubernetes.io/",
            session=get_requests_session(),
            cache=None,
        ),
        index_topic_id=11243,
        url_prefix=microk8s_url_prefix,
    ),
    blueprint_name="microk8s-docs",
    document_template="microk8s/docs/document.html",
    url_prefix=microk8s_url_prefix,
)
app.add_url_rule(
    "/microk8s/docs/search",
    "microk8s-docs-search",
    build_search_view(
        app=app,
        session=search_session,
        site="canonical.com/microk8s/docs",
        template_path="microk8s/docs/search-results.html",
    ),
)
microk8s_discourse_api.init_app(app)

# Sitemap parser


def build_sitemap_tree(exclude_paths=None):
    def create_sitemap(sitemap_path):
        directory_path = os.getcwd() + "/templates"
        base_url = "https://canonical.com"
        try:
            xml_sitemap = directory_parser.generate_sitemap(
                directory_path, base_url, exclude_paths=exclude_paths
            )
            if xml_sitemap:
                with open(sitemap_path, "w") as f:
                    f.write(xml_sitemap)
                logging.info(f"Sitemap saved to {sitemap_path}")

                return xml_sitemap
            else:
                logging.warning("Sitemap is empty")
                return {"error:", "Sitemap is empty"}, 400

        except Exception as e:
            logging.error(f"Error generating sitemap: {e}")
            return f"Generate_sitemap error: {e}", 500

    def serve_sitemap():
        """
        Generate and serve the sitemap_tree.xml file.
        This sitemap tracks changes in the template files and is generated
        dynamically on every new push to main.
        """
        sitemap_path = os.getcwd() + "/templates/sitemap_tree.xml"

        # Update sitemap with POST request
        if flask.request.method == "POST":
            expected_secret = get_flask_env("SITEMAP_SECRET")
            provided_secret = flask.request.headers.get(
                "Authorization", ""
            ).replace("Bearer ", "")

            if provided_secret != expected_secret:
                logging.warning("Invalid secret provided")
                return {"error": "Unauthorized"}, 401

            xml_sitemap = create_sitemap(sitemap_path)
            return {
                "message": (
                    f"Sitemap successfully generated at {sitemap_path}"
                )
            }, 200

        # Generate sitemap if it does not exist
        if not os.path.exists(sitemap_path):
            xml_sitemap = create_sitemap(sitemap_path)

        # If still missing (generation failed), return an error
        if not os.path.exists(sitemap_path):
            return {"error": "Sitemap not available"}, 503

        # Serve the existing sitemap
        with open(sitemap_path, "r") as f:
            xml_sitemap = f.read()

        response = flask.make_response(xml_sitemap)
        response.headers["Content-Type"] = "application/xml"
        return response

    return serve_sitemap


# Endpoint for retrieving parsed directory tree
def get_sitemaps_tree():
    try:
        templates_path = os.getcwd() + "/templates"
        tree = directory_parser.scan_directory(
            templates_path, exclude_paths=DYNAMIC_SITEMAPS
        )
    except Exception as e:
        return {"Error:": str(e)}, 500
    return tree


app.add_url_rule("/sitemap_parser", view_func=get_sitemaps_tree)
app.add_url_rule(
    "/sitemap_tree.xml",
    view_func=build_sitemap_tree(DYNAMIC_SITEMAPS),
    methods=["GET", "POST"],
)


@app.route("/llms.txt")
def llms_txt():
    """
    Serve the LLM-friendly site index (https://llmstxt.org/): the manually
    maintained templates/llms.txt plus curated extra links from llms.yaml.
    """
    response = flask.make_response(LLMS_TXT)
    response.headers["Content-Type"] = "text/plain; charset=utf-8"
    response.headers["Cache-Control"] = "public, max-age=21600"
    return response


@app.route("/llms-full.txt")
def llms_full_txt():
    """
    Serve the full Markdown content of every renderable page linked from
    /llms.txt (https://llmstxt.org/). Pre-generated at build time
    (`python3 webapp/llms.py generate`) and shipped in the image, so a
    normal request is a fast disk read; generated on demand if missing
    (e.g. local dev, where the build-time step has not run).
    """
    file_path = os.path.join(os.getcwd(), "templates", "llms-full.txt")

    if not os.path.exists(file_path):
        try:
            content = llms.build_llms_full_txt(app, LLMS_TXT)
            with open(file_path, "w") as f:
                f.write(content)
        except Exception:
            logger.exception("Failed to generate llms-full.txt")

    if not os.path.exists(file_path):
        return {"error": "llms-full.txt not available"}, 503

    with open(file_path) as f:
        content = f.read()

    response = flask.make_response(content)
    response.headers["Content-Type"] = "text/plain; charset=utf-8"
    response.headers["Cache-Control"] = "public, max-age=86400"
    return response


def navigation_nojs():
    return flask.render_template("navigation/navigation-nojs.html")


app.add_url_rule("/navigation", view_func=navigation_nojs)


@app.route("/solutions/infrastructure/private-cloud-pricing.json")
def get_pricing_data():
    """Serve pricing data with content-hash cache busting"""

    base_path = os.path.join(
        os.getcwd(), "static/json/private-cloud-pricing.json"
    )

    try:
        # Read file
        with open(base_path, "rb") as f:
            file_content = f.read()

        # Get hash
        content_hash = hashlib.md5(
            file_content, usedforsecurity=False
        ).hexdigest()[:8]
        requested_version = flask.request.args.get("v")
        is_versioned_request = requested_version == content_hash

        # Check if client accepts gzip encoding
        accepts_gzip = "gzip" in flask.request.headers.get(
            "Accept-Encoding", ""
        )

        if accepts_gzip:
            data = gzip.compress(file_content)
            response = flask.make_response(data)
            response.headers["Content-Type"] = "application/json"
            response.headers["Content-Encoding"] = "gzip"
        else:
            response = flask.make_response(file_content)
            response.headers["Content-Type"] = "application/json"

        # Set cache headers based on versioning
        if is_versioned_request:
            response.headers["Cache-Control"] = (
                "public, max-age=31536000, immutable"
            )
        else:
            response.headers["Cache-Control"] = "public, max-age=300"

        response.headers["Vary"] = "Accept-Encoding"
        response.headers["X-Content-Hash"] = content_hash

        return response

    except FileNotFoundError:
        logger.error("Pricing data file not found")
        return {"error": "Pricing data not available"}, 500


# Custom redirects for Jaas
@app.route("/jaas/<charm_or_bundle_name>")
@app.route("/jaas/<charm_or_bundle_name>/<series_or_version>")
@app.route("/jaas/<charm_or_bundle_name>/<series_or_version>/<version>")
def details_redirect(
    charm_or_bundle_name,
    series_or_version=None,
    version=None,
):
    charmhub_url = "https://charmhub.io/" + charm_or_bundle_name
    return flask.redirect(charmhub_url, code=301)


# Create endpoints for testing environment only
if get_flask_env("DEBUG") or app.debug:

    @app.route("/tests/<path:subpath>")
    def tests(subpath):
        """
        Expose all routes under templates/tests if in development/testing mode.
        """
        return flask.render_template(f"tests/{subpath}.html")


if environment != "production":

    @app.route("/sentry-debug")
    def trigger_error():
        """Endpoint to trigger a Sentry error for testing purposes."""
        1 / 0
        return "This won't be reached"


# Append utms cookie to Ubuntu redirect links
@app.after_request
def check_redirect(response):
    return append_utms_cookie_to_ubuntu_links(response)
