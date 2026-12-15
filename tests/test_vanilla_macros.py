"""
Parity of the Vanilla macros that scripts/vanilla_macros.py compiles.

Every vf_* call in templates/ that needs nothing from its page (no request,
no context variables, no site helpers) is rendered by Jinja, with Flask's
settings, and compared with:

- the call itself compiled to JavaScript and run under Node;
- the compiled macro rendered from props, as a Svelte component renders it:
  the arguments by name, and each slot's HTML as a string (recorded from
  Jinja's render of the call block).

The HTML must be identical. Each result also goes through
static/js/islands/vanilla/html.mjs, the parser behind the Svelte components,
and back, which must give the same markup.
"""

import copy
import importlib.util
import json
import shutil
import subprocess
import tempfile
import unittest
from html.parser import HTMLParser
from pathlib import Path

from jinja2 import nodes, pass_eval_context

REPO = Path(__file__).resolve().parent.parent
SCRIPT = REPO / "scripts" / "vanilla_macros.py"
VANILLA = REPO / "static" / "js" / "islands" / "vanilla"
HTML_MODULE = VANILLA / "html.mjs"
RUNTIME_MODULE = VANILLA / "runtime.mjs"
NODE = shutil.which("node")
MACROS = REPO / "node_modules" / "vanilla-framework" / "templates" / "_macros"
# The calls in templates/ that need no page context, as of this test. Fewer
# means the extraction below stopped finding them.
MIN_FIXTURES = 100
# Of those, the {% call %} blocks, whose slots the props test passes as HTML.
MIN_SLOTTED = 150
# Present or absent, whatever the value: hidden="hidden" is hidden.
BOOLEAN = {
    "checked",
    "disabled",
    "hidden",
    "multiple",
    "open",
    "readonly",
    "required",
    "selected",
}
# End tags HTML lets you leave out. The parser closes these elements where a
# browser would, so its markup has end tags the macro's HTML may not.
OPTIONAL_END = {"dd", "dt", "li", "optgroup", "option", "p"}
VOID = {
    "area",
    "base",
    "br",
    "col",
    "embed",
    "hr",
    "img",
    "input",
    "link",
    "meta",
    "source",
    "track",
    "wbr",
}

DRIVER = """
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const [casesFile, htmlModule] = process.argv.slice(2);
const { parseHtml, serialize } = await import(pathToFileURL(htmlModule));
const results = {};
for (const [id, file] of Object.entries(JSON.parse(readFileSync(casesFile)))) {
  try {
    const { render } = await import(pathToFileURL(file));
    const html = render();
    results[id] = { html, roundtrip: serialize(parseHtml(html)) };
  } catch (error) {
    results[id] = { error: String(error?.stack ?? error) };
  }
}
process.stdout.write(JSON.stringify(results));
"""

PROPS_DRIVER = """
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const [casesFile, runtimeModule] = process.argv.slice(2);
const { renderMacro } = await import(pathToFileURL(runtimeModule));
const results = {};
for (const [id, { file, name, props }] of Object.entries(
  JSON.parse(readFileSync(casesFile))
)) {
  try {
    const module = await import(pathToFileURL(file));
    results[id] = { html: renderMacro(module[name], props) };
  } catch (error) {
    results[id] = { error: String(error?.stack ?? error) };
  }
}
process.stdout.write(JSON.stringify(results));
"""


def load_compiler():
    spec = importlib.util.spec_from_file_location("vanilla_macros", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class Tokens(HTMLParser):
    """HTML as a list of tokens, so quoting and entities don't matter."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tokens = []

    def handle_starttag(self, tag, attrs):
        seen = {}
        for name, value in attrs:
            seen.setdefault(name, "" if name in BOOLEAN else value or "")
        self.tokens.append(("start", tag, tuple(seen.items())))

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in VOID:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        if tag not in OPTIONAL_END:
            self.tokens.append(("end", tag))

    def handle_data(self, data):
        if self.tokens and self.tokens[-1][0] == "data":
            self.tokens[-1] = ("data", self.tokens[-1][1] + data)
        else:
            self.tokens.append(("data", data))

    def handle_comment(self, data):
        self.tokens.append(("comment", data))


def tokens(html):
    parser = Tokens()
    parser.feed(html)
    parser.close()
    return parser.tokens


def free_names(node, compiler):
    loaded = {n.name for n in node.find_all(nodes.Name) if n.ctx == "load"}
    stored = {
        n.name
        for n in node.find_all(nodes.Name)
        if n.ctx in ("store", "param")
    }
    allowed = {"loop", "caller", "varargs", "kwargs", *compiler.GLOBALS}
    return loaded - stored - allowed


def vanilla_calls(env, compiler):
    """(id, node, import) for each self-contained vf_* call in templates/."""
    found = []
    for path in sorted((REPO / "templates").rglob("*.html")):
        name = path.relative_to(REPO / "templates").as_posix()
        try:
            ast = env.parse(path.read_text(encoding="utf-8"), name)
        except Exception:
            continue
        imports = {}
        for node in ast.find_all(nodes.FromImport):
            template = node.template
            if not isinstance(template, nodes.Const):
                continue
            if not str(template.value).startswith("_macros/"):
                continue
            for entry in node.names:
                macro, alias = (
                    entry if isinstance(entry, tuple) else (entry,) * 2
                )
                imports[alias] = (template.value, macro)
        in_blocks = set()
        for node in ast.find_all(nodes.CallBlock):
            in_blocks.add(id(node.call))
        for node in ast.find_all((nodes.CallBlock, nodes.Call)):
            if isinstance(node, nodes.Call) and id(node) in in_blocks:
                continue
            call = node.call if isinstance(node, nodes.CallBlock) else node
            if not isinstance(call.node, nodes.Name):
                continue
            alias = call.node.name
            if alias not in imports:
                continue
            if free_names(node, compiler) - {alias}:
                continue
            found.append(
                (f"{name}:{node.lineno}", node, alias, imports[alias])
            )
    return found


def fixture_template(env, node, alias, imported):
    template, macro = imported
    names = [alias] if macro == alias else [(macro, alias)]
    statement = (
        node if isinstance(node, nodes.CallBlock) else nodes.Output([node])
    )
    ast = nodes.Template(
        [nodes.FromImport(nodes.Const(template), names, False), statement]
    )
    ast.set_lineno(node.lineno)
    ast.set_environment(env)
    return ast


def recorded_props(env, node, alias, imported, name):
    """
    Render the call with a stand-in for the macro that records the props a
    Svelte component would get: the arguments by name, and the HTML of each
    slot the macro asks its caller for. Returns the HTML, the props and the
    slot names.
    """
    template, macro_name = imported
    macro = getattr(env.get_template(template).module, macro_name)
    records = []
    slots = []

    @pass_eval_context
    def record(eval_ctx, *args, **kwargs):
        if len(args) > len(macro.arguments):
            raise TypeError("more positional arguments than parameters")
        props = dict(zip(macro.arguments, args))
        props.update(kwargs)
        caller = props.pop("caller", None)
        # Copied now: macros change their arguments (vf_hero rewrites a
        # signpost_image block's type), and the props are what goes in.
        props = copy.deepcopy(props)
        if caller is not None:

            def slot(*names):
                html = caller(*names)
                name = str(names[0]) if names else "children"
                props[name] = str(html)
                slots.append(name)
                return html

            kwargs["caller"] = slot
        records.append(props)
        return macro(eval_ctx, *args, **kwargs)

    statement = (
        node if isinstance(node, nodes.CallBlock) else nodes.Output([node])
    )
    ast = nodes.Template([statement])
    ast.set_environment(env)
    code_object = env.compile(ast, name=name)
    template = env.template_class.from_code(
        env, code_object, env.make_globals(None)
    )
    html = template.render({alias: record})
    if len(records) != 1:
        raise ValueError(f"the macro ran {len(records)} times")
    return html, records[0], slots


def run_driver(out, name, source, cases, module):
    cases_file = out / f"{name}-cases.json"
    cases_file.write_text(json.dumps(cases), encoding="utf-8")
    driver = out / f"{name}-driver.mjs"
    driver.write_text(source, encoding="utf-8")
    result = subprocess.run(
        [NODE, str(driver), str(cases_file), str(module)],
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(result.stdout)


@unittest.skipUnless(NODE and MACROS.is_dir(), "needs node and `yarn install`")
class TestVanillaMacros(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.compiler = load_compiler()
        cls.tmp = tempfile.TemporaryDirectory()
        out = Path(cls.tmp.name)
        macros = cls.compiler.build(out, quiet=True)
        env = cls.compiler.site_environment()

        cls.expected = {}
        cls.skipped = {}
        cls.recorded = {}
        cls.prop_skipped = {}
        cls.slotted = set()
        cases = {}
        prop_cases = {}
        for index, (key, node, alias, imported) in enumerate(
            vanilla_calls(env, cls.compiler)
        ):
            name = f"fixtures/{index}.html"
            ast = fixture_template(env, node, alias, imported)
            try:
                js_file, code, _ = cls.compiler.compile_template(
                    env, name, out, ast=ast
                )
            except cls.compiler.UnsupportedError as error:
                cls.skipped[key] = str(error)
                continue
            try:
                code_object = env.compile(ast, name=name)
                template = env.template_class.from_code(
                    env, code_object, env.make_globals(None)
                )
                cls.expected[key] = template.render()
            except Exception as error:
                # Jinja can't render it alone either (it needs the page).
                cls.skipped[key] = f"Jinja: {error}"
                continue
            js_file.parent.mkdir(parents=True, exist_ok=True)
            js_file.write_text(code, encoding="utf-8")
            cases[key] = str(js_file)

            macro_name = imported[1]
            try:
                html, props, slots = recorded_props(
                    env, node, alias, imported, f"record/{index}.html"
                )
                payload = json.loads(json.dumps(props))
            except Exception as error:
                cls.prop_skipped[key] = str(error)
                continue
            cls.recorded[key] = html
            if slots:
                cls.slotted.add(key)
            prop_cases[key] = {
                "file": str(macros[macro_name][1]),
                "name": macro_name,
                "props": payload,
            }

        cls.actual = run_driver(out, "calls", DRIVER, cases, HTML_MODULE)
        cls.from_props = run_driver(
            out, "props", PROPS_DRIVER, prop_cases, RUNTIME_MODULE
        )

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_finds_enough_calls(self):
        self.assertGreaterEqual(len(self.expected), MIN_FIXTURES)

    def test_compiled_macros_render_what_jinja_renders(self):
        for key, expected in self.expected.items():
            with self.subTest(call=key):
                actual = self.actual[key]
                self.assertNotIn("error", actual, actual.get("error"))
                self.assertEqual(actual["html"], expected)

    def test_props_render_what_jinja_renders(self):
        self.assertGreaterEqual(len(self.from_props), MIN_FIXTURES)
        for key, actual in self.from_props.items():
            with self.subTest(call=key):
                # The stand-in macro mustn't change what Jinja renders.
                self.assertEqual(self.recorded[key], self.expected[key])
                self.assertNotIn("error", actual, actual.get("error"))
                self.assertEqual(actual["html"], self.expected[key])

    def test_string_slots_are_covered(self):
        # Call blocks whose slots went in as HTML strings.
        self.assertGreaterEqual(len(self.slotted), MIN_SLOTTED)

    def test_svelte_tree_keeps_the_markup(self):
        for key, expected in self.expected.items():
            with self.subTest(call=key):
                actual = self.actual[key]
                if "error" in actual:
                    continue
                self.assertEqual(tokens(actual["roundtrip"]), tokens(expected))

    def test_every_vanilla_macro_compiles(self):
        out = Path(self.tmp.name) / "all"
        macros = self.compiler.build(out, quiet=True)
        self.assertIn("vf_hero", macros)
        self.assertTrue((out / "VfHero.svelte").is_file())
        self.assertTrue((out / "index.ts").is_file())


if __name__ == "__main__":
    unittest.main()
