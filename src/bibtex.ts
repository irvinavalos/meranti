// Turns what the user pastes into a DOI, and what doi.org answers into a tidy BibTeX entry.

/** From a DOI, a link with one in it, or an arXiv number or link. */
export function doiIn(text: string): string | null {
  let plain = text.trim();
  try {
    plain = decodeURIComponent(plain);
  } catch {
    // Has a % that means itself.
  }
  const doi = /10\.\d{4,9}(?:\.\d+)*\/[^\s"]+/.exec(plain)?.[0].replace(/[.,;]+$/, "");
  if (doi) return doi;
  const arxiv = /^(?:.*arxiv(?:\.org\/(?:abs|pdf|html)\/|:\s*))?(\d{4}\.\d{4,5})(?:v\d+)?(?:\.pdf)?$/i.exec(plain) ?? /arxiv(?:\.org\/(?:abs|pdf)\/|:\s*)([a-z-]+(?:\.[A-Z]{2})?\/\d{7})/i.exec(plain);
  return arxiv ? `10.48550/arXiv.${arxiv[1]}` : null;
}

export interface Entry {
  type: string;
  fields: [name: string, value: string][];
}

/** The first entry of a text. */
export function parseEntry(text: string): Entry | null {
  const start = /@([A-Za-z]+)\s*\{\s*[^\s,]*\s*,/.exec(text);
  if (!start) return null;
  const fields: Entry["fields"] = [];
  let at = start.index + start[0].length;
  const NAME = /[\s,]*([A-Za-z][\w-]*)\s*=\s*/y;
  for (;;) {
    NAME.lastIndex = at;
    const name = NAME.exec(text);
    if (!name) break;
    at = NAME.lastIndex;
    const quoted = text[at] === '"';
    let end = at;
    if (quoted || text[at] === "{") {
      let depth = 0;
      for (end = at; end < text.length; end++) {
        if (text[end] === "\\") end++;
        else if (text[end] === "{") depth++;
        else if (text[end] === "}") depth--;
        if (depth === 0 && end > at && (!quoted || text[end] === '"')) break;
      }
      if (end >= text.length) return null;
      fields.push([name[1].toLowerCase(), text.slice(at + 1, end)]);
      at = end + 1;
    } else {
      const bare = /[^\s,}]*/y;
      bare.lastIndex = at;
      fields.push([name[1].toLowerCase(), bare.exec(text)![0]]);
      at = bare.lastIndex;
    }
  }
  return { type: start[1].toLowerCase(), fields };
}

export interface Written {
  key: string;
  /** From the @ to the last brace. */
  text: string;
}

/** The entries of a text that has nothing else in it; null for any other text. */
export function entriesIn(text: string): Written[] | null {
  const START = /\s*@([A-Za-z]+)\s*\{\s*([^\s,{}()]+)\s*,/y;
  const found: Written[] = [];
  let at = 0;
  while (text.slice(at).trim()) {
    START.lastIndex = at;
    const start = START.exec(text);
    if (!start) return null;
    let end = text.indexOf("{", start.index);
    for (let depth = 0; end < text.length; end++) {
      if (text[end] === "\\") end++;
      else if (text[end] === "{") depth++;
      else if (text[end] === "}" && --depth === 0) break;
    }
    if (end >= text.length) return null;
    at = end + 1;
    found.push({ key: start[2], text: text.slice(start.index, at).trim() });
  }
  return found.length > 0 ? found : null;
}

export const withKey = ({ text }: Written, key: string) => text.replace(/^(@[A-Za-z]+\s*\{\s*)[^\s,{}()]+/, (_, start: string) => start + key);

const SIGNS: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Publishers register HTML, and signs that LaTeX would trip over. */
function tidyValue(name: string, value: string): string {
  let text = value.replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, n: string) => SIGNS[n]);
  if (name === "url" || name === "doi") return text.trim();
  text = text.replace(/<\/?(?:i|b|em|strong|sub|sup|scp|jats:[a-z]+|mml:[a-z]+)\b[^<>]*>/gi, "").replace(/\s+/g, " ").trim();
  if (name === "pages") text = text.replace(/\s*[-–—]+\s*/g, "--");
  // Maths between $ is left alone.
  return text.split(/(\$[^$]*\$)/).map((part, i) => (i % 2 ? part : part.replace(/(^|[^\\])([&%#_])/g, "$1\\$2"))).join("");
}

const MONTHS = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i;
/** Only of use to the publisher. */
const DROPPED = new Set(["copyright", "abstract", "keywords"]);

/** An entry with this key, one field on each line. */
export function writeEntry({ type, fields }: Entry, key: string): string {
  const doi = fields.find(([n]) => n === "doi")?.[1].toLowerCase();
  const lines = fields.flatMap(([name, value]) => {
    if (DROPPED.has(name) || !value.trim()) return [];
    // Says the same as the DOI.
    if (name === "url" && doi && value.toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "") === doi) return [];
    if (name === "month" && MONTHS.test(value)) return [`  month = ${MONTHS.exec(value)![0].toLowerCase()},`];
    return [`  ${name} = {${tidyValue(name, value)}},`];
  });
  return [`@${type}{${key},`, ...lines, "}"].join("\n");
}

/** Like Knuth1984, or Knuth1984b if there is one already. */
export function keyFor({ fields }: Entry, taken: ReadonlySet<string>): string {
  const field = (name: string) => fields.find(([n]) => n === name)?.[1] ?? "";
  const first = (field("author") || field("editor") || field("title")).split(/\s+and\s+/)[0];
  const family = first.includes(",") ? first.split(",")[0] : field("author") || field("editor") ? first.split(/\s+/).pop()! : first.split(/\s+/)[0];
  const name = family.replace(/\\[A-Za-z]+|[^\p{L}]/gu, "").normalize("NFKD").replace(/ß/g, "ss").replace(/ø/g, "o").replace(/Ø/g, "O").replace(/ł/g, "l").replace(/Ł/g, "L").replace(/[^A-Za-z]/g, "");
  const key = (name || "ref") + (/\d{4}/.exec(field("year") || field("date"))?.[0] ?? "");
  if (!taken.has(key.toLowerCase())) return key;
  for (let n = 1; ; n++) {
    const next = key + (n < 26 ? String.fromCharCode(97 + n) : `-${n}`);
    if (!taken.has(next.toLowerCase())) return next;
  }
}

export const doiOf = (entry: string): string | null => /\bdoi\s*=\s*[{"]\s*(?:https?:\/\/(?:dx\.)?doi\.org\/)?([^{}"\s]+)/i.exec(entry)?.[1].toLowerCase() ?? null;

/** The keys of a bibliography in small letters, each with its DOI if it has one. */
export function keysIn(bib: string): Map<string, { key: string; doi: string | null }> {
  const found = new Map<string, { key: string; doi: string | null }>();
  const starts = [...bib.matchAll(/^[ \t]*@([A-Za-z]+)\s*[{(]\s*([^\s,{}()]+)\s*,/gm)];
  starts.forEach((m, i) => {
    const entry = bib.slice(m.index, starts[i + 1]?.index);
    found.set(m[2].toLowerCase(), { key: m[2], doi: doiOf(entry) });
  });
  return found;
}
