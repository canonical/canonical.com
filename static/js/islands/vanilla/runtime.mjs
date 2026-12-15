// Jinja's semantics for the Vanilla macros that scripts/vanilla_macros.py
// compiles to JavaScript. The compiled code calls these helpers for anything
// that differs between Python and JavaScript: truthiness (an empty list is
// false), printing (None prints "None"), dict methods (.get, .items, .update),
// filters, tests and loops. Each follows what Jinja 3.1 does under Flask's
// settings, and tests/test_vanilla_macros.py checks the result against Jinja.
//
// Values: Python's None is null and Jinja's Undefined is undefined. Dicts are
// plain objects and lists are arrays. Markup (Jinja's safe string) is the
// Markup class below; it only matters in templates that autoescape.

export const MISSING = Symbol("missing");

export class Markup {
  /** @param {string} s */
  constructor(s) {
    this.s = s;
  }
  toString() {
    return this.s;
  }
}

/** Jinja's namespace(): the one object templates may set attributes on. */
export class Namespace {
  constructor(attrs) {
    Object.assign(this, attrs);
  }
}

/** A function that templates can call, with positional and keyword args. */
export class Builtin {
  constructor(fn) {
    this.fn = fn;
  }
}

/** The `loop` variable inside {% for %}. */
export class Loop {
  constructor(index, items) {
    const length = items.length;
    this.index0 = index;
    this.index = index + 1;
    this.revindex0 = length - index - 1;
    this.revindex = length - index;
    this.first = index === 0;
    this.last = index === length - 1;
    this.length = length;
    this.depth = 1;
    this.depth0 = 0;
    this.previtem = index > 0 ? items[index - 1] : undefined;
    this.nextitem = index + 1 < length ? items[index + 1] : undefined;
    this.cycle = new Builtin((args) => args[index % args.length]);
  }
}

/** A compiled {% macro %}, or the caller of a {% call %} block. */
export class Macro {
  // `slots` is where the macro calls caller(): the compiler passes it
  // for public macros. `dynamic` means it also builds slot names
  // ('col_' + n).
  constructor(name, params, body, catches, slots) {
    this.name = name;
    this.params = params;
    this.body = body;
    this.catches = catches;
    this.slots = slots ?? { names: [], dynamic: false };
  }

  invoke(args, kwargs, autoescape) {
    const rest = { ...kwargs };
    const caller = rest.caller;
    delete rest.caller;
    const values = this.params.map((param, index) => {
      if (index < args.length) {
        if (Object.hasOwn(rest, param)) {
          throw new TypeError(
            `macro '${this.name}' got multiple values for argument '${param}'`
          );
        }
        return args[index];
      }
      if (Object.hasOwn(rest, param)) {
        const value = rest[param];
        delete rest[param];
        return value;
      }
      return MISSING;
    });
    const varargs = args.slice(this.params.length);
    if (varargs.length && !this.catches.varargs) {
      throw new TypeError(
        `macro '${this.name}' takes not more than ${this.params.length} argument(s)`
      );
    }
    const extra = Object.keys(rest);
    if (extra.length && !this.catches.kwargs) {
      throw new TypeError(
        `macro '${this.name}' takes no keyword argument '${extra[0]}'`
      );
    }
    const html = this.body(values, caller, varargs, rest);
    // Jinja marks a macro's output safe when the calling template escapes.
    return autoescape ? new Markup(html) : html;
  }
}

// Types

const DICT_METHODS = new Set([
  "copy",
  "get",
  "items",
  "keys",
  "pop",
  "setdefault",
  "update",
  "values",
]);

/** @returns {value is Record<string, unknown>} */
export function isDict(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isString(value) {
  return typeof value === "string" || value instanceof Markup;
}

function isNumber(value) {
  return typeof value === "number" || typeof value === "boolean";
}

function unwrap(value) {
  return value instanceof Markup ? value.s : value;
}

function typeName(value) {
  if (value === undefined) return "Undefined";
  if (value === null) return "NoneType";
  if (typeof value === "boolean") return "bool";
  if (typeof value === "number") return Number.isInteger(value) ? "int" : "float";
  if (isString(value)) return "str";
  if (Array.isArray(value)) return "list";
  if (isDict(value)) return "dict";
  return value.constructor?.name ?? typeof value;
}

/** A dict key: Python's ints and strings both become strings here. */
function key(value) {
  value = unwrap(value);
  return typeof value === "string" ? value : String(value);
}

/** Copy JSON-like data, so macros that update their arguments (.update,
 * .append) don't change the caller's objects, such as a component's props. */
export function clone(value) {
  if (Array.isArray(value)) return value.map(clone);
  if (isDict(value)) {
    const copy = {};
    for (const [k, v] of Object.entries(value)) copy[k] = clone(v);
    return copy;
  }
  return value;
}

// Printing

function reprString(s) {
  const quote = s.includes("'") && !s.includes('"') ? '"' : "'";
  const escaped = s
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t");
  return quote + (quote === "'" ? escaped.replace(/'/g, "\\'") : escaped) + quote;
}

export function repr(value) {
  if (typeof value === "string") return reprString(value);
  if (value instanceof Markup) return `Markup(${reprString(value.s)})`;
  if (Array.isArray(value)) return "[" + value.map(repr).join(", ") + "]";
  if (isDict(value)) {
    const pairs = Object.entries(value).map(
      ([k, v]) => `${reprString(k)}: ${repr(v)}`
    );
    return "{" + pairs.join(", ") + "}";
  }
  if (value === undefined) return "Undefined";
  return str(value);
}

/** Python's str(), with Jinja's Undefined printing as "". */
export function str(value) {
  if (value === undefined) return "";
  if (value === null) return "None";
  if (typeof value === "string") return value;
  if (value instanceof Markup) return value.s;
  if (value === true) return "True";
  if (value === false) return "False";
  if (typeof value === "number") {
    if (Number.isNaN(value)) return "nan";
    if (!Number.isFinite(value)) return value > 0 ? "inf" : "-inf";
    return String(value);
  }
  if (value instanceof Namespace) return "<Namespace>";
  if (value instanceof Macro) return `<Macro '${value.name}'>`;
  return repr(value);
}

/** markupsafe.escape */
export function escape(s) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/>/g, "&gt;")
    .replace(/</g, "&lt;")
    .replace(/'/g, "&#39;")
    .replace(/"/g, "&#34;");
}

function escaped(value) {
  return value instanceof Markup ? value.s : escape(str(value));
}

/** {{ value }} */
export function out(value, autoescape) {
  return autoescape ? escaped(value) : str(value);
}

/** The value of {% set x %}...{% endset %}. */
export function block(s, autoescape) {
  return autoescape ? new Markup(s) : s;
}

export function markSafe(value) {
  return value instanceof Markup ? value : new Markup(str(value));
}

/** Jinja's ~ operator. */
export function concat(items, autoescape) {
  if (autoescape && items.some((item) => item instanceof Markup)) {
    return new Markup(items.map(escaped).join(""));
  }
  return items.map(str).join("");
}

// Logic

export function truthy(value) {
  if (value === undefined || value === null || value === false) return false;
  if (value === 0 || value === "" || Number.isNaN(value)) return false;
  if (value instanceof Markup) return value.s !== "";
  if (Array.isArray(value)) return value.length > 0;
  if (isDict(value)) return Object.keys(value).length > 0;
  return true;
}

export function and(left, right) {
  return truthy(left) ? right() : left;
}

export function or(left, right) {
  return truthy(left) ? left : right();
}

/** Python's ==: True == 1, and lists and dicts compare by content. */
export function eq(a, b) {
  a = unwrap(a);
  b = unwrap(b);
  if (a === b) return true;
  if (isNumber(a) && isNumber(b)) return Number(a) === Number(b);
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => eq(item, b[i]));
  }
  if (isDict(a) && isDict(b)) {
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every((k) => Object.hasOwn(b, k) && eq(a[k], b[k]))
    );
  }
  return false;
}

function contains(container, item) {
  const c = unwrap(container);
  if (c === undefined) return false;
  if (typeof c === "string") return c.includes(str(item));
  if (Array.isArray(c)) return c.some((x) => eq(x, item));
  if (isDict(c)) return Object.hasOwn(c, key(item));
  throw new TypeError(`argument of type '${typeName(c)}' is not iterable`);
}

function compareOne(op, a, b) {
  switch (op) {
    case "eq":
      return eq(a, b);
    case "ne":
      return !eq(a, b);
    case "in":
      return contains(b, a);
    case "notin":
      return !contains(b, a);
  }
  a = unwrap(a);
  b = unwrap(b);
  switch (op) {
    case "lt":
      return a < b;
    case "lteq":
      return a <= b;
    case "gt":
      return a > b;
    case "gteq":
      return a >= b;
  }
  throw new Error(`unknown comparison ${op}`);
}

/** a < b < c, with each operand evaluated once. */
export function compare(first, ops) {
  let left = first;
  for (const [op, right] of ops) {
    if (!compareOne(op, left, right)) return false;
    left = right;
  }
  return true;
}

// Arithmetic

function operandError(op, a, b) {
  return new TypeError(
    `unsupported operand type(s) for ${op}: '${typeName(a)}' and '${typeName(b)}'`
  );
}

export function add(a, b) {
  if (a instanceof Markup || b instanceof Markup) {
    if (isString(a) && isString(b)) return new Markup(escaped(a) + escaped(b));
  } else if (typeof a === "string" && typeof b === "string") {
    return a + b;
  } else if (Array.isArray(a) && Array.isArray(b)) {
    return [...a, ...b];
  } else if (isNumber(a) && isNumber(b)) {
    return Number(a) + Number(b);
  }
  throw operandError("+", a, b);
}

export function sub(a, b) {
  if (isNumber(a) && isNumber(b)) return Number(a) - Number(b);
  throw operandError("-", a, b);
}

export function mul(a, b) {
  if (isNumber(a) && isNumber(b)) return Number(a) * Number(b);
  const [seq, n] = isNumber(a) ? [b, a] : [a, b];
  if (isNumber(n) && (isString(seq) || Array.isArray(seq))) {
    const count = Math.max(0, Number(n));
    if (Array.isArray(seq)) return Array.from({ length: count }, () => seq).flat();
    const repeated = unwrap(seq).repeat(count);
    return seq instanceof Markup ? new Markup(repeated) : repeated;
  }
  throw operandError("*", a, b);
}

export function div(a, b) {
  if (!(isNumber(a) && isNumber(b))) throw operandError("/", a, b);
  if (Number(b) === 0) throw new RangeError("division by zero");
  return Number(a) / Number(b);
}

export function floordiv(a, b) {
  return Math.floor(div(a, b));
}

export function mod(a, b) {
  if (isString(a)) return format(unwrap(a), b);
  if (!(isNumber(a) && isNumber(b))) throw operandError("%", a, b);
  if (Number(b) === 0) throw new RangeError("modulo by zero");
  return ((Number(a) % Number(b)) + Number(b)) % Number(b);
}

export function pow(a, b) {
  if (isNumber(a) && isNumber(b)) return Number(a) ** Number(b);
  throw operandError("**", a, b);
}

export function neg(a) {
  if (isNumber(a)) return -Number(a);
  throw new TypeError(`bad operand type for unary -: '${typeName(a)}'`);
}

export function pos(a) {
  if (isNumber(a)) return Number(a);
  throw new TypeError(`bad operand type for unary +: '${typeName(a)}'`);
}

/** "%s and %d" % (a, b): the printf-style formatting Python's % does. */
function format(template, values) {
  const named = isDict(values);
  const list = Array.isArray(values) ? values : [values];
  let index = 0;
  return template.replace(
    /%(?:\(([^)]+)\))?([-+ 0#]*)(\d+)?(?:\.(\d+))?([sdirf%])/g,
    (_match, name, _flags, _width, precision, kind) => {
      if (kind === "%") return "%";
      const value = named && name !== undefined ? values[name] : list[index++];
      if (kind === "s") return str(value);
      if (kind === "r") return repr(value);
      if (kind === "f") return Number(value).toFixed(precision ? Number(precision) : 6);
      return String(Math.trunc(Number(value)));
    }
  );
}

// Lookups

export function getattr(obj, name) {
  if (obj === undefined || obj === null) return undefined;
  if (obj instanceof Namespace || obj instanceof Loop) {
    return Object.hasOwn(obj, name) ? obj[name] : undefined;
  }
  if (isDict(obj)) {
    // Jinja tries the attribute first, so `d.items` is the method.
    if (DICT_METHODS.has(name)) {
      return new Builtin((args, kwargs) => method(obj, name, args, kwargs, false));
    }
    return Object.hasOwn(obj, name) ? obj[name] : undefined;
  }
  if (obj instanceof Macro && name === "name") return obj.name;
  return undefined;
}

function index(length, i) {
  return i < 0 ? length + i : i;
}

export function getitem(obj, item) {
  item = unwrap(item);
  if (obj === undefined || obj === null) return undefined;
  if (Array.isArray(obj) || isString(obj)) {
    const seq = unwrap(obj);
    if (typeof item !== "number" && typeof item !== "boolean") return undefined;
    return seq[index(seq.length, Number(item))];
  }
  if (isDict(obj)) {
    const k = key(item);
    if (Object.hasOwn(obj, k)) return obj[k];
    return typeof item === "string" ? getattr(obj, item) : undefined;
  }
  if (typeof item === "string") return getattr(obj, item);
  return undefined;
}

/** seq[start:stop:step] */
export function slice(obj, start, stop, step) {
  const seq = Array.isArray(obj) ? obj : [...str(unwrap(obj))];
  const length = seq.length;
  step = step ?? 1;
  if (step === 0) throw new RangeError("slice step cannot be zero");
  const clamp = (value, fallback, low, high) => {
    if (value === null || value === undefined) return fallback;
    value = index(length, Number(value));
    return Math.min(Math.max(value, low), high);
  };
  const result = [];
  if (step > 0) {
    const from = clamp(start, 0, 0, length);
    const to = clamp(stop, length, 0, length);
    for (let i = from; i < to; i += step) result.push(seq[i]);
  } else {
    const from = clamp(start, length - 1, -1, length - 1);
    const to = clamp(stop, -1, -1, length - 1);
    for (let i = from; i > to; i += step) result.push(seq[i]);
  }
  if (Array.isArray(obj)) return result;
  const s = result.join("");
  return obj instanceof Markup ? new Markup(s) : s;
}

/** for x in value */
export function iter(value) {
  value = unwrap(value);
  if (value === undefined) return [];
  if (Array.isArray(value)) return value;
  if (typeof value === "string") return [...value];
  if (isDict(value)) return Object.keys(value);
  throw new TypeError(`'${typeName(value)}' object is not iterable`);
}

export function unpack(value, count) {
  const items = iter(value);
  if (items.length !== count) {
    throw new TypeError(
      `cannot unpack ${items.length} values into ${count} names`
    );
  }
  return items;
}

/** {% set ns.attr = value %} */
export function nsset(namespace, attr, value) {
  if (!(namespace instanceof Namespace)) {
    throw new TypeError("cannot assign attribute on non-namespace object");
  }
  namespace[attr] = value;
}

/** A dict literal, from [key, value] pairs. */
export function dict(pairs) {
  const result = {};
  for (const [k, v] of pairs) result[key(k)] = v;
  return result;
}

// Calls

export function call(fn, args, kwargs, autoescape) {
  if (fn instanceof Macro) return fn.invoke(args, kwargs, autoescape);
  if (fn instanceof Builtin) return fn.fn(args, kwargs);
  if (typeof fn === "function") return fn(...args);
  if (fn === undefined) throw new TypeError("called an undefined value");
  throw new TypeError(`'${typeName(fn)}' object is not callable`);
}

function arg(args, kwargs, position, name, fallback) {
  if (position < args.length) return args[position];
  if (kwargs && Object.hasOwn(kwargs, name)) return kwargs[name];
  return fallback;
}

function strip(s, chars, side) {
  if (chars === null || chars === undefined) {
    if (side !== "right") s = s.replace(/^\s+/, "");
    if (side !== "left") s = s.replace(/\s+$/, "");
    return s;
  }
  const set = new Set(str(chars));
  let start = 0;
  let end = s.length;
  if (side !== "right") while (start < end && set.has(s[start])) start++;
  if (side !== "left") while (end > start && set.has(s[end - 1])) end--;
  return s.slice(start, end);
}

function replaceAll(s, old, replacement, count) {
  if (count === null || count === undefined || count < 0) {
    return s.split(old).join(replacement);
  }
  let result = s;
  let from = 0;
  for (let n = 0; n < count; n++) {
    const at = result.indexOf(old, from);
    if (at < 0) break;
    result = result.slice(0, at) + replacement + result.slice(at + old.length);
    from = at + replacement.length;
  }
  return result;
}

function split(s, sep, maxsplit) {
  const limit = maxsplit === null || maxsplit === undefined ? -1 : maxsplit;
  if (sep === null || sep === undefined) {
    const parts = [];
    let rest = s.replace(/^\s+/, "");
    while (rest !== "") {
      if (limit >= 0 && parts.length === limit) {
        parts.push(rest.replace(/\s+$/, ""));
        break;
      }
      const match = /\s+/.exec(rest);
      if (!match) {
        parts.push(rest);
        break;
      }
      parts.push(rest.slice(0, match.index));
      rest = rest.slice(match.index + match[0].length);
    }
    return parts;
  }
  const parts = s.split(sep);
  if (limit < 0 || parts.length <= limit + 1) return parts;
  return [...parts.slice(0, limit), parts.slice(limit).join(sep)];
}

const DICT = {
  get: (d, args) => {
    const k = key(args[0]);
    return Object.hasOwn(d, k) ? d[k] : args.length > 1 ? args[1] : null;
  },
  items: (d) => Object.entries(d),
  keys: (d) => Object.keys(d),
  values: (d) => Object.values(d),
  copy: (d) => ({ ...d }),
  update: (d, args, kwargs) => {
    for (const other of args) {
      if (isDict(other)) Object.assign(d, other);
      else for (const [k, v] of iter(other)) d[key(k)] = v;
    }
    Object.assign(d, kwargs);
    return null;
  },
  setdefault: (d, args) => {
    const k = key(args[0]);
    if (!Object.hasOwn(d, k)) d[k] = args.length > 1 ? args[1] : null;
    return d[k];
  },
  pop: (d, args) => {
    const k = key(args[0]);
    if (Object.hasOwn(d, k)) {
      const value = d[k];
      delete d[k];
      return value;
    }
    if (args.length > 1) return args[1];
    throw new RangeError(`KeyError: ${repr(args[0])}`);
  },
  __setitem__: (d, args) => {
    d[key(args[0])] = args[1];
    return null;
  },
  __getitem__: (d, args) => d[key(args[0])],
  __contains__: (d, args) => Object.hasOwn(d, key(args[0])),
};

const LIST = {
  append: (l, args) => {
    l.push(args[0]);
    return null;
  },
  extend: (l, args) => {
    l.push(...iter(args[0]));
    return null;
  },
  insert: (l, args) => {
    l.splice(index(l.length, Number(args[0])), 0, args[1]);
    return null;
  },
  pop: (l, args) => {
    const i = index(l.length, args.length ? Number(args[0]) : -1);
    if (i < 0 || i >= l.length) throw new RangeError("pop index out of range");
    return l.splice(i, 1)[0];
  },
  remove: (l, args) => {
    const i = l.findIndex((x) => eq(x, args[0]));
    if (i < 0) throw new RangeError("list.remove(x): x not in list");
    l.splice(i, 1);
    return null;
  },
  index: (l, args) => {
    const i = l.findIndex((x) => eq(x, args[0]));
    if (i < 0) throw new RangeError(`${repr(args[0])} is not in list`);
    return i;
  },
  count: (l, args) => l.filter((x) => eq(x, args[0])).length,
  copy: (l) => [...l],
  reverse: (l) => {
    l.reverse();
    return null;
  },
  __setitem__: (l, args) => {
    l[index(l.length, Number(args[0]))] = args[1];
    return null;
  },
  __getitem__: (l, args) => getitem(l, args[0]),
  __contains__: (l, args) => contains(l, args[0]),
};

const STRING = {
  split: (s, args, kw) => split(s, arg(args, kw, 0, "sep"), arg(args, kw, 1, "maxsplit")),
  strip: (s, args) => strip(s, args[0]),
  lstrip: (s, args) => strip(s, args[0], "left"),
  rstrip: (s, args) => strip(s, args[0], "right"),
  lower: (s) => s.toLowerCase(),
  upper: (s) => s.toUpperCase(),
  title: (s) => s.toLowerCase().replace(/(^|[^\p{L}\p{N}'])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()),
  capitalize: (s) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase(),
  startswith: (s, args) =>
    (Array.isArray(args[0]) ? args[0] : [args[0]]).some((p) => s.startsWith(str(p))),
  endswith: (s, args) =>
    (Array.isArray(args[0]) ? args[0] : [args[0]]).some((p) => s.endsWith(str(p))),
  replace: (s, args) => replaceAll(s, str(args[0]), str(args[1]), args[2]),
  join: (s, args) => iter(args[0]).map(str).join(s),
  find: (s, args) => s.indexOf(str(args[0])),
  count: (s, args) => (str(args[0]) === "" ? s.length + 1 : s.split(str(args[0])).length - 1),
  isdigit: (s) => /^\d+$/.test(s),
  isalpha: (s) => /^\p{L}+$/u.test(s),
  splitlines: (s) => s.split(/\r\n|\r|\n/).filter((line, i, all) => i < all.length - 1 || line !== ""),
};

/** obj.name(...): Python's dict, list and str methods. */
export function method(obj, name, args, kwargs, autoescape) {
  if (isDict(obj) && Object.hasOwn(DICT, name)) return DICT[name](obj, args, kwargs);
  if (Array.isArray(obj) && Object.hasOwn(LIST, name)) {
    return LIST[name](obj, args, kwargs);
  }
  if (isString(obj) && Object.hasOwn(STRING, name)) {
    const result = STRING[name](unwrap(obj), args.map(unwrap), kwargs);
    return obj instanceof Markup && typeof result === "string" ? new Markup(result) : result;
  }
  const fn = getattr(obj, name);
  if (fn === undefined) {
    throw new TypeError(`'${typeName(obj)}' object has no attribute '${name}'`);
  }
  return call(fn, args, kwargs, autoescape);
}

export const globals = {
  range: new Builtin((args) => {
    let [start, stop, step = 1] = args.map(Number);
    if (args.length === 1) [start, stop] = [0, start];
    const result = [];
    if (step > 0) for (let i = start; i < stop; i += step) result.push(i);
    else if (step < 0) for (let i = start; i > stop; i += step) result.push(i);
    return result;
  }),
  namespace: new Builtin((args, kwargs) => new Namespace(Object.assign({}, ...args, kwargs))),
  dict: new Builtin((args, kwargs) => Object.assign({}, ...args, kwargs)),
};

// Filters

/** Jinja's soft_str: Markup stays Markup, anything else becomes a str. */
function softStr(value) {
  return value instanceof Markup ? value : str(value);
}

function mapString(value, fn) {
  return value instanceof Markup ? new Markup(fn(value.s)) : fn(value);
}

function length(value) {
  value = unwrap(value);
  if (value === undefined) return 0;
  if (typeof value === "string") return [...value].length;
  if (Array.isArray(value)) return value.length;
  if (isDict(value)) return Object.keys(value).length;
  throw new TypeError(`object of type '${typeName(value)}' has no len()`);
}

/** item.a.b, as selectattr("a.b") looks it up. */
function attribute(item, path) {
  for (const part of String(path).split(".")) {
    item = getitem(item, /^\d+$/.test(part) ? Number(part) : part);
  }
  return item;
}

function selectBy(seq, args, keep) {
  const [attr, testName, ...testArgs] = args;
  return iter(seq).filter((item) => {
    const value = attribute(item, attr);
    const passed = testName === undefined ? truthy(value) : test(testName, value, testArgs, {});
    return passed === keep;
  });
}

function toInt(value, fallback, base) {
  value = unwrap(value);
  if (typeof value === "string") {
    const text = value.trim().replace(/_/g, "");
    if (base === 10 ? /^[+-]?\d+$/.test(text) : text !== "") {
      const parsed = parseInt(text, base);
      if (!Number.isNaN(parsed)) return parsed;
    }
    const float = Number(text);
    return text !== "" && Number.isFinite(float) ? Math.trunc(float) : fallback;
  }
  if (typeof value === "boolean") return Number(value);
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  return fallback;
}

const FILTERS = {
  length: (value) => length(value),
  count: (value) => length(value),
  trim: (value, args, kwargs) => {
    const chars = arg(args, kwargs, 0, "chars", null);
    return mapString(softStr(value), (s) => strip(s, chars));
  },
  lower: (value) => mapString(softStr(value), (s) => s.toLowerCase()),
  upper: (value) => mapString(softStr(value), (s) => s.toUpperCase()),
  string: (value) => softStr(value),
  safe: (value) => markSafe(value),
  escape: (value) => (value instanceof Markup ? value : new Markup(escape(str(value)))),
  e: (value) => FILTERS.escape(value),
  first: (value) => {
    const items = iter(value);
    return items.length ? items[0] : undefined;
  },
  last: (value) => {
    const items = iter(value);
    return items.length ? items[items.length - 1] : undefined;
  },
  list: (value) => [...iter(value)],
  default: (value, args, kwargs) => {
    const fallback = arg(args, kwargs, 0, "default_value", "");
    const boolean = arg(args, kwargs, 1, "boolean", false);
    return value === undefined || (truthy(boolean) && !truthy(value)) ? fallback : value;
  },
  d: (value, args, kwargs) => FILTERS.default(value, args, kwargs),
  join: (value, args, kwargs, autoescape) => {
    const separator = arg(args, kwargs, 0, "d", "");
    const attr = arg(args, kwargs, 1, "attribute", null);
    let items = iter(value);
    if (attr !== null) items = items.map((item) => attribute(item, attr));
    if (!autoescape) return items.map(str).join(str(separator));
    if (separator instanceof Markup || items.some((item) => item instanceof Markup)) {
      return new Markup(items.map(escaped).join(escaped(separator)));
    }
    return items.map(str).join(str(separator));
  },
  replace: (value, args, kwargs, autoescape) => {
    const old = arg(args, kwargs, 0, "old");
    const replacement = arg(args, kwargs, 1, "new");
    const count = arg(args, kwargs, 2, "count", null);
    if (!autoescape) return replaceAll(str(value), str(old), str(replacement), count);
    if (
      old instanceof Markup ||
      (replacement instanceof Markup && !(value instanceof Markup))
    ) {
      value = new Markup(escaped(value));
    } else {
      value = softStr(value);
    }
    if (value instanceof Markup) {
      return new Markup(replaceAll(value.s, escaped(old), escaped(replacement), count));
    }
    return replaceAll(value, str(old), str(replacement), count);
  },
  int: (value, args, kwargs) =>
    toInt(value, arg(args, kwargs, 0, "default", 0), arg(args, kwargs, 1, "base", 10)),
  selectattr: (value, args) => selectBy(value, args, true),
  rejectattr: (value, args) => selectBy(value, args, false),
};

export function filter(name, value, args, kwargs, autoescape) {
  if (!Object.hasOwn(FILTERS, name)) throw new Error(`unknown filter '${name}'`);
  return FILTERS[name](value, args, kwargs, autoescape);
}

// Tests

const TESTS = {
  defined: (value) => value !== undefined,
  undefined: (value) => value === undefined,
  none: (value) => value === null,
  string: (value) => isString(value),
  number: (value) => isNumber(value),
  boolean: (value) => typeof value === "boolean",
  true: (value) => value === true,
  false: (value) => value === false,
  mapping: (value) => isDict(value),
  sequence: (value) => Array.isArray(value) || isString(value) || isDict(value),
  odd: (value) => Number(value) % 2 === 1,
  even: (value) => Number(value) % 2 === 0,
  divisibleby: (value, [n]) => Number(value) % Number(n) === 0,
  equalto: (value, [other]) => eq(value, other),
  eq: (value, [other]) => eq(value, other),
  "==": (value, [other]) => eq(value, other),
  ne: (value, [other]) => !eq(value, other),
  "!=": (value, [other]) => !eq(value, other),
  in: (value, [seq]) => contains(seq, value),
  sameas: (value, [other]) => value === other,
};

export function test(name, value, args) {
  if (!Object.hasOwn(TESTS, name)) throw new Error(`unknown test '${name}'`);
  return TESTS[name](value, args);
}

// Svelte

/** The comment a slot leaves in a macro's HTML: see html.mjs. */
export const SLOT_MARKER = "vf-slot:";

/**
 * Render a compiled macro from a Svelte component's props.
 *
 * Props are the macro's arguments, except slots: a prop named after a place
 * the macro calls caller() ("cta", or "children" for a bare caller()), and
 * any function. caller("cta") then returns what a Jinja {% call %} block
 * would:
 * - for a string, that HTML, as the block's body;
 * - for a function (a snippet), a marker comment, which html.mjs turns into
 *   a slot node for Macro.svelte to render the snippet into;
 * - for no prop, "", as a block returns nothing for slots it doesn't fill.
 * A slot named like a parameter only takes a snippet; a string is the
 * argument. Undefined props are left out, so the macro's defaults apply.
 */
export function renderMacro(macro, props) {
  const { names, dynamic } = macro.slots;
  const isSlot = (name) =>
    !macro.params.includes(name) && (dynamic || names.includes(name));
  const args = {};
  const slots = {};
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined) continue;
    if (typeof value === "function" || isSlot(name)) slots[name] = value;
    else args[name] = value;
  }
  const caller = (name = "children") => {
    const slot = str(name);
    const value = slots[slot];
    if (value === undefined || value === null) return "";
    if (typeof value === "function") return `<!--${SLOT_MARKER}${slot}-->`;
    // A plain string, as Jinja's caller() returns inside the macro files,
    // which don't autoescape.
    return str(value);
  };
  return str(macro.invoke([], { ...clone(args), caller }, false));
}
