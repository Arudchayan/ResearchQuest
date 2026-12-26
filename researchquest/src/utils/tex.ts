/**
 * TeX in BibTeX files: decoding to Unicode when reading, and one escaper for
 * each kind of field when writing. Writing leaves letters as UTF-8, which every
 * current BibTeX tool reads; only characters TeX gives a meaning are spelled out.
 */

/** Combining marks by accent command, in text and in math. */
const ACCENTS = new Map(
  Object.entries({
    "`": "\u0300", "'": "\u0301", "^": "\u0302", "~": "\u0303", "=": "\u0304", ".": "\u0307",
    '"': "\u0308", u: "\u0306", h: "\u0309", r: "\u030a", H: "\u030b", v: "\u030c", G: "\u030f",
    f: "\u0311", d: "\u0323", c: "\u0327", k: "\u0328", b: "\u0331", t: "\u0361",
    hat: "\u0302", tilde: "\u0303", bar: "\u0304", dot: "\u0307", ddot: "\u0308", vec: "\u20d7",
  }),
);

const pairs = (list: string) =>
  list.trim().split(/\s+/).map((pair) => pair.split("=", 2) as [string, string]);
const names = (list: string, first: number) =>
  list.split(" ").map((name, i): [string, string] => [name, String.fromCodePoint(first + i)]);

const GREEK = "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho";
const GREEK_END = "sigma tau upsilon phi chi psi omega";
const capitals = (list: string) => list.replace(/\b\w/g, (c) => c.toUpperCase());

/** Commands that stand for a character. `textalpha` and the like share the math entries. */
const SYMBOLS = new Map<string, string>([
  ...pairs(`
    ss=ß ae=æ AE=Æ oe=œ OE=Œ o=ø O=Ø l=ł L=Ł aa=å AA=Å i=ı j=ȷ dh=ð DH=Ð dj=đ DJ=Đ th=þ TH=Þ ng=ŋ NG=Ŋ
    endash=– emdash=— quoteleft=‘ quoteright=’ quotedblleft=“ quotedblright=” quotesingle=' quotedbl="
    quotedblbase=„ quotesinglbase=‚ guillemotleft=« guillemotright=» guillemetleft=« guillemetright=»
    guilsinglleft=‹ guilsinglright=› exclamdown=¡ questiondown=¿ asciitilde=~ asciicircum=^ asciigrave=\`
    asciiacute=´ backslash=\\ braceleft={ braceright=} lbrace={ rbrace=} less=< greater=> textbar=| vert=| underscore=_
    dollar=$ S=§ P=¶ copyright=© registered=® trademark=™ pounds=£ sterling=£ euro=€ yen=¥ cent=¢
    ellipsis=… ldots=… dots=… cdots=⋯ bullet=• dagger=† ddagger=‡ periodcentered=· cdot=· degree=° circ=°
    ordfeminine=ª ordmasculine=º onehalf=½ prime=′ LaTeX=LaTeX TeX=TeX BibTeX=BibTeX
    varsigma=ς varepsilon=ε varphi=φ vartheta=ϑ varrho=ϱ ell=ℓ hbar=ℏ infty=∞ partial=∂ nabla=∇ aleph=ℵ
    times=× pm=± mp=∓ div=÷ ast=∗ star=⋆ leq=≤ le=≤ geq=≥ ge=≥ ll=≪ gg=≫ neq=≠ ne=≠ approx=≈ sim=∼ simeq=≃
    cong=≅ equiv=≡ propto=∝ to=→ rightarrow=→ leftarrow=← leftrightarrow=↔ Rightarrow=⇒ mapsto=↦
    in=∈ notin=∉ subset=⊂ subseteq=⊆ cup=∪ cap=∩ setminus=∖ emptyset=∅ forall=∀ exists=∃ wedge=∧ vee=∨
    neg=¬ oplus=⊕ otimes=⊗ perp=⊥ parallel=∥ mid=∣ langle=⟨ rangle=⟩ sum=∑ prod=∏ int=∫ sqrt=√`),
  ...names(GREEK, 0x3b1), ...names(GREEK_END, 0x3c3),
  ...names(capitals(GREEK), 0x391), ...names(capitals(GREEK_END), 0x3a3),
  ...["quad", "qquad", "space", "thinspace", "nobreakspace"].map((name): [string, string] => [name, " "]),
]);
/** Named functions, which print as their own names. */
const FUNCTIONS = /^(?:log|ln|exp|min|max|sup|inf|lim|sin|cos|tan|det|dim|ker|deg|arg|Pr|mod)$/;
/** Commands that change only the looks of their argument. */
const FORMATTING =
  /^(?:(?:text|math)(?:it|bf|sc|rm|tt|sf|up|sl|md|normal|cal|bb|frak|scr)|text|em(?:ph)?|it|bf|rm|sc|sl|tt|sf|[mh]box|url|path|ensuremath|operatorname|underline|protect|relax|displaystyle|normalfont|small|bm|boldsymbol|left|right|bibf?namefont)$/;

const SUPERSCRIPT = ["0123456789+-=()ni", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ"] as const;
const SUBSCRIPT = ["0123456789+-=()", "₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎"] as const;

/** "2" raised or lowered, or `^{5/2}` where Unicode has no such characters. */
function script(mark: string, text: string): string {
  const [from, to] = mark === "^" ? SUPERSCRIPT : SUBSCRIPT;
  if (/^(?:st|nd|rd|th)$/.test(text)) return text;
  const at = Array.from(text, (c) => from.indexOf(c));
  if (text && !at.includes(-1)) return at.map((i) => to[i]).join("");
  return mark + ([...text].length > 1 ? `{${text}}` : text);
}

/** Where the group opened at `start` closes; -1 when it does not. */
export function closingBrace(source: string, start: number, limit = source.length): number {
  let depth = 0;
  for (let i = start; i < limit; i++) {
    const c = source[i];
    if (c === "\\") i++;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return i;
  }
  return -1;
}

/** What TeX prints for characters that mean something else in its source. */
const PRINTED = new Map([
  ["{", ""], ["}", ""], ["~", " "], ["--", "–"], ["---", "—"], ["``", "“"], ["''", "”"],
]);
const TOKEN = /\\([a-zA-Z]+)\*?\s*|\\([\s\S])|-{2,3}|``|''|`([^`']*)'(?!')|[{}$~`^_]|[^\\{}$~`'^_-]+|[\s\S]/y;
/** Pandoc's rule for a dollar sign that opens math, so prices stay prices. */
const MATH = /\$\$?(?=\S)(?:\\[\s\S]|[^\\$])*?(?:\\[\s\S]|[^\s\\$])\$\$?(?!\d)/y;

/**
 * The text a TeX source prints. Braces and formatting go; a command that is
 * not known stays as written and is added to `unknown`.
 */
export function decodeTeX(source: string, unknown?: Set<string>, math = false, depth = 0): string {
  let out = "";
  let at = 0;
  let mathEnd = math ? source.length : -1;

  const decode = (text: string, inMath: boolean) =>
    // Nothing real nests this deep; a hostile file should not exhaust the stack.
    depth > 20 ? text : decodeTeX(text, unknown, inMath, depth + 1);
  /** What a command applies to: a group, another command, or one character. */
  const argument = (): string => {
    while (source[at] === " ") at++;
    if (source[at] === "{") {
      const end = closingBrace(source, at);
      const inner = source.slice(at + 1, end < 0 ? undefined : end);
      at = end < 0 ? source.length : end + 1;
      return decode(inner, at < mathEnd);
    }
    const command = /\\(?:[a-zA-Z]+\s*|[\s\S])/y;
    command.lastIndex = at;
    const next = command.exec(source)?.[0] ?? Array.from(source.slice(at, at + 2))[0] ?? "";
    at += next.length;
    return next.startsWith("\\") ? decode(next, at < mathEnd) : next;
  };

  /** An accent over the first letter that follows; without one, `\~` and `\^` are the marks themselves. */
  const accented = (mark: string, name: string): string => {
    const base = argument().replace(/^ı/, "i").replace(/^ȷ/, "j");
    const [first = "", ...rest] = base;
    if (/\p{L}/u.test(first)) return (first + mark).normalize("NFC") + rest.join("");
    return (/^[a-zA-Z]/.test(name) ? "" : name) + base;
  };
  const named = (name: string, token: string): string => {
    const plain = SYMBOLS.get(name) ?? SYMBOLS.get(name.replace(/^text/, ""));
    if (plain !== undefined) return plain;
    switch (name) {
      case "textsuperscript":
      case "textsubscript": {
        const text = argument();
        const raised = script(name === "textsuperscript" ? "^" : "_", text);
        return /^[_^]/.test(raised) ? text : raised;
      }
      case "frac":
        return `${argument()}/${argument()}`;
      case "enquote":
      case "mkbibquote":
        return `“${argument()}”`;
      case "href":
      case "bibinfo":
      case "noopsort":
        argument();
        return "";
    }
    if (FUNCTIONS.test(name)) return name;
    if (FORMATTING.test(name)) return "";
    unknown?.add(`\\${name}`);
    return token;
  };
  const dollar = (start: number): string => {
    const inMath = start < mathEnd;
    MATH.lastIndex = start;
    const opens = !inMath && MATH.test(source);
    if (!inMath && !opens) return "$";
    if (source[at] === "$") at++;
    mathEnd = opens ? MATH.lastIndex : -1;
    return "";
  };

  while (at < source.length) {
    TOKEN.lastIndex = at;
    const start = at;
    const [token, word, symbol, quoted] = TOKEN.exec(source)!;
    at = TOKEN.lastIndex;
    const inMath = start < mathEnd;
    const name = word ?? symbol;
    const mark = name && ACCENTS.get(name);

    if (mark) out += accented(mark, name);
    else if (word) out += named(word, token);
    else if (symbol) out += /[,;: ~\\\n]/.test(symbol) ? " " : /[-!/@()[\]]/.test(symbol) ? "" : symbol;
    else if (quoted !== undefined && !inMath) out += `‘${decode(quoted, false)}’`;
    else if (token === "$") out += dollar(start);
    else if (/^[\^_]$/.test(token) && inMath) out += script(token, argument());
    else out += PRINTED.get(token) ?? token;
  }
  return out;
}

const ESCAPES: Record<string, string> = {
  "\\": "\\textbackslash{}",
  "{": "\\textbraceleft{}",
  "}": "\\textbraceright{}",
  "~": "\\textasciitilde{}",
  "^": "\\textasciicircum{}",
  "`": "\\textasciigrave{}",
  "<": "\\textless{}",
  ">": "\\textgreater{}",
  "|": "\\textbar{}",
};

/** Text for a BibTeX field. Braces stay balanced, because BibTeX counts escaped ones too. */
export function escapeTeX(text: string): string {
  return text
    .replace(/[\\{}~^`<>|]/g, (c) => ESCAPES[c]!)
    .replace(/[&%$#_]/g, "\\$&")
    // Characters TeX would join into a dash or a closing quotation mark.
    .replace(/-(?=-)|'(?=')/g, "$&{}");
}

/** A DOI or address: LaTeX prints these as they are, so nothing is escaped. */
export function escapeVerbatim(text: string): string {
  return text.replace(/[{}\\\s]/g, (c) => encodeURIComponent(c));
}

/** The reverse, also undoing the escapes some programs put in addresses. */
export function decodeVerbatim(source: string): string {
  return source
    .replace(/\\(?:url|path|nolinkurl)\b/g, "")
    .replace(/\\(?:textasciitilde|sim|~)(?:\{\})?/g, "~")
    .replace(/\\textunderscore(?:\{\})?/g, "_")
    .replace(/\\([#$%&_^{}])/g, "$1")
    .replace(/[{}]|\\-|\s*\n\s*/g, "")
    .trim();
}
