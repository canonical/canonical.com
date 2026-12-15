// Turns the HTML a compiled Vanilla macro returns into a tree that
// Macro.svelte renders element by element. Svelte can only hydrate markup it
// rendered as elements: one {@html} string with a snippet inside it wouldn't
// hydrate, and macros open tags in one {% if %} and close them in another,
// which a Svelte template can't express. A tree has neither problem.
//
// This is not a full HTML5 parser. It reads the well-formed markup Vanilla's
// macros produce: elements, void elements, attributes in any quoting,
// comments, and raw text in <script>, <style> and <textarea>. Text is kept
// exactly as the macro wrote it, entities included, and rendered with
// {@html}, so the output matches the Jinja render byte for byte apart from
// attribute quoting.
import { SLOT_MARKER } from "./runtime.mjs";

/**
 * @typedef {{ type: "text", html: string }} TextNode
 * @typedef {{ type: "slot", name: string }} SlotNode
 * @typedef {{ type: "element", tag: string, attrs: Record<string, string | true>, void: boolean, children: HtmlNode[] }} ElementNode
 * @typedef {TextNode | SlotNode | ElementNode} HtmlNode
 */

const VOID = new Set([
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
]);
const RAW_TEXT = new Set(["script", "style", "textarea", "title"]);

// Browsers close an open <p> when one of these starts ("<p>One<p>Two" is two
// paragraphs), and close <li>, <dd>, <dt> and <option> when another starts.
// Without this, a paragraph left open in a macro's HTML would nest the next
// one inside it, and Svelte would render a different page.
const CLOSES_P = new Set([
  "address",
  "article",
  "aside",
  "blockquote",
  "center",
  "dd",
  "details",
  "dialog",
  "dir",
  "div",
  "dl",
  "dt",
  "fieldset",
  "figcaption",
  "figure",
  "footer",
  "form",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hgroup",
  "hr",
  "li",
  "main",
  "menu",
  "nav",
  "ol",
  "p",
  "pre",
  "search",
  "section",
  "summary",
  "table",
  "ul",
]);
const SCOPE = new Set([
  "applet",
  "button",
  "caption",
  "html",
  "marquee",
  "object",
  "table",
  "td",
  "template",
  "th",
]);
const IMPLIED = {
  li: { closes: ["li"], until: ["ol", "ul"] },
  dd: { closes: ["dd", "dt"], until: ["dl"] },
  dt: { closes: ["dd", "dt"], until: ["dl"] },
  option: { closes: ["option"], until: ["select", "datalist", "optgroup"] },
  optgroup: { closes: ["option", "optgroup"], until: ["select"] },
};

/** Close the nearest open element in `tags`, unless a boundary comes first. */
function closeOpen(stack, tags, until) {
  for (let at = stack.length - 1; at > 0; at--) {
    const tag = stack[at].tag.toLowerCase();
    if (tags.includes(tag)) {
      stack.length = at;
      return;
    }
    if (SCOPE.has(tag) || until.includes(tag)) return;
  }
}

// Svelte renders these as present or absent, so an empty value (`required`,
// `required=""`) must become true or Svelte would leave the attribute out.
const BOOLEAN = new Set([
  "allowfullscreen",
  "async",
  "autofocus",
  "autoplay",
  "checked",
  "controls",
  "default",
  "defer",
  "disabled",
  "formnovalidate",
  "hidden",
  "inert",
  "ismap",
  "loop",
  "multiple",
  "muted",
  "nomodule",
  "novalidate",
  "open",
  "playsinline",
  "readonly",
  "required",
  "reversed",
  "selected",
]);

const NAMED = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  lsaquo: "‹",
  rsaquo: "›",
  laquo: "«",
  raquo: "»",
  copy: "©",
  reg: "®",
  trade: "™",
};

/** Attribute values: Svelte escapes them again, so decode what the HTML encoded. */
function decode(value) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, body) => {
    if (body[0] === "#") {
      const code =
        body[1] === "x" || body[1] === "X"
          ? parseInt(body.slice(2), 16)
          : parseInt(body.slice(1), 10);
      return Number.isNaN(code) ? entity : String.fromCodePoint(code);
    }
    return NAMED[body.toLowerCase()] ?? entity;
  });
}

const TAG_NAME = /[a-zA-Z][^\s/>]*/y;
const ATTRIBUTE =
  /\s*([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/y;
const TAG_END = /\s*(\/?)>/y;
const END_TAG = /<\/([a-zA-Z][^\s/>]*)\s*>/y;

/**
 * @param {string} html
 * @returns {HtmlNode[]}
 */
export function parseHtml(html) {
  /** @type {{ tag?: string, children: HtmlNode[] }[]} */
  const stack = [{ children: [] }];
  let text = "";
  let i = 0;

  const top = () => stack[stack.length - 1];
  const flush = () => {
    if (text) top().children.push({ type: "text", html: text });
    text = "";
  };

  while (i < html.length) {
    const lt = html.indexOf("<", i);
    if (lt < 0) {
      text += html.slice(i);
      break;
    }
    text += html.slice(i, lt);
    i = lt;

    if (html.startsWith("<!--", i)) {
      const end = html.indexOf("-->", i + 4);
      const close = end < 0 ? html.length : end + 3;
      const body = html.slice(i + 4, end < 0 ? html.length : end);
      if (body.startsWith(SLOT_MARKER)) {
        flush();
        top().children.push({ type: "slot", name: body.slice(SLOT_MARKER.length) });
      } else {
        text += html.slice(i, close);
      }
      i = close;
      continue;
    }

    END_TAG.lastIndex = i;
    const endTag = END_TAG.exec(html);
    if (endTag) {
      const tag = endTag[1].toLowerCase();
      const at = stack.findLastIndex((open) => open.tag?.toLowerCase() === tag);
      if (at > 0) {
        flush();
        stack.length = at;
      }
      // A stray end tag matches nothing: browsers drop it, so do we.
      i = END_TAG.lastIndex;
      continue;
    }

    TAG_NAME.lastIndex = i + 1;
    const name = TAG_NAME.exec(html);
    if (!name) {
      text += "<";
      i += 1;
      continue;
    }
    const tag = name[0];
    /** @type {Record<string, string | true>} */
    const attrs = {};
    let at = TAG_NAME.lastIndex;
    for (;;) {
      TAG_END.lastIndex = at;
      if (TAG_END.test(html)) break;
      ATTRIBUTE.lastIndex = at;
      const match = ATTRIBUTE.exec(html);
      if (!match) {
        // Not an attribute (a stray quote, say): skip the character.
        at += 1;
        if (at >= html.length) break;
        continue;
      }
      const attr = match[1];
      const raw = match[2] ?? match[3] ?? match[4];
      // Like browsers, the first of two attributes with one name wins.
      if (!Object.hasOwn(attrs, attr)) {
        attrs[attr] = BOOLEAN.has(attr.toLowerCase())
          ? true
          : raw === undefined
            ? ""
            : decode(raw);
      }
      at = ATTRIBUTE.lastIndex;
    }
    TAG_END.lastIndex = at;
    const end = TAG_END.exec(html);
    i = end ? TAG_END.lastIndex : html.length;

    flush();
    const lower = tag.toLowerCase();
    if (Object.hasOwn(IMPLIED, lower)) {
      closeOpen(stack, IMPLIED[lower].closes, IMPLIED[lower].until);
    }
    if (CLOSES_P.has(lower)) closeOpen(stack, ["p"], []);
    const isVoid = VOID.has(lower);
    /** @type {ElementNode} */
    const element = { type: "element", tag, attrs, void: isVoid, children: [] };
    top().children.push(element);
    if (isVoid || (end && end[1] === "/")) continue;

    if (RAW_TEXT.has(lower)) {
      const close = html.toLowerCase().indexOf(`</${lower}`, i);
      const stop = close < 0 ? html.length : close;
      if (stop > i) element.children.push({ type: "text", html: html.slice(i, stop) });
      END_TAG.lastIndex = stop;
      i = close < 0 ? html.length : END_TAG.exec(html) ? END_TAG.lastIndex : stop;
      continue;
    }
    stack.push({ tag, children: element.children });
  }
  flush();
  return stack[0].children;
}

function escapeAttribute(value) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

/**
 * The tree back as HTML, for tests: what Macro.svelte renders, without
 * Svelte's hydration comments.
 * @param {HtmlNode[]} nodes
 * @param {(name: string) => string} [slot]
 */
export function serialize(nodes, slot = (name) => `<!--${SLOT_MARKER}${name}-->`) {
  let html = "";
  for (const node of nodes) {
    if (node.type === "text") html += node.html;
    else if (node.type === "slot") html += slot(node.name);
    else {
      html += `<${node.tag}`;
      for (const [name, value] of Object.entries(node.attrs)) {
        html += value === true ? ` ${name}` : ` ${name}="${escapeAttribute(value)}"`;
      }
      html += ">";
      if (!node.void) html += serialize(node.children, slot) + `</${node.tag}>`;
    }
  }
  return html;
}
