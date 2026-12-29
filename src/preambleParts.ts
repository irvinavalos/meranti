// Preambles come in parts. One that a project uses is a file in its `preamble` folder, which the main
// file loads with \input, so that the project needs no Meranti. These are the ones Meranti brings along.
import { LAST, PLAIN_CLASS, insertions, live, packageNeed, readPreamble, type Insertion, type Need, type Preamble } from "./preamble";

export interface Part {
  /** The name of its file, without `.tex`. */
  id: string;
  name: string;
  text: string;
}

const isPart = (v: unknown): v is Part => {
  const p = v as Part | null;
  return typeof p === "object" && p !== null && [p.id, p.name, p.text].every((x) => typeof x === "string") && /^[a-z0-9-]+$/.test(p.id);
};
export const isParts = (v: unknown): v is Part[] => Array.isArray(v) && v.every(isPart);

const texts = import.meta.glob<string>("./preambles/*.tex", { query: "?raw", import: "default", eager: true });
const NAMES: [id: string, name: string][] = [
  ["page", "Page"],
  ["maths", "Everyday maths"],
  ["theorems", "Theorems"],
  ["homework", "Problems and solutions"],
  ["colours", "Colours for theorems"],
  ["algebra", "Abstract algebra"],
  ["combinatorics", "Combinatorics"],
  ["probability", "Probability"],
  ["figures", "Figures, tables and lists"],
  ["drawings", "Drawings and plots"],
  ["links", "Links and references"],
];
export const BUILT_IN: readonly Part[] = NAMES.map(([id, name]) => ({ id, name, text: texts[`./preambles/${id}.tex`] }));

/** Like the name, but fit for a file, and not taken. */
export function newId(name: string, taken: readonly { id: string }[]): string {
  const plain = name.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "part";
  for (let n = 1; ; n++) {
    const id = n === 1 ? plain : `${plain}-${n}`;
    if (![...BUILT_IN, ...taken].some((p) => p.id === id)) return id;
  }
}

/** Without what is of no account at the ends of a file. */
export const sameText = (a: string, b: string) => a.replace(/\r\n/g, "\n").trim() === b.replace(/\r\n/g, "\n").trim();

const INPUT = "\\\\input\\s*\\{\\s*(?:\\./)?preamble/([a-z0-9-]+)(?:\\.tex)?\\s*\\}";
export const pathOf = (id: string, main: string) => `${main.slice(0, main.lastIndexOf("/") + 1)}preamble/${id}.tex`;

/** The parts that a main file loads, in order. */
export function usedIn(main: string): string[] {
  const head = live(main).split("\\begin{document}")[0];
  return [...new Set([...head.matchAll(new RegExp(INPUT, "g"))].map((m) => m[1]))];
}

/** What to take out of the main file, which has \n between its lines, so that it doesn't load the part. */
export function withoutPart(main: string, id: string): { from: number; to: number; insert: "" }[] {
  const all = live(main);
  return [...all.matchAll(new RegExp(INPUT, "g"))].filter((m) => m[1] === id).map((m) => {
    const from = main.lastIndexOf("\n", m.index - 1) + 1;
    const next = main.indexOf("\n", m.index);
    const to = next < 0 ? main.length : next + 1;
    // With its line, if nothing else is there.
    const alone = main.slice(from, to).trim() === m[0];
    return alone ? { from, to, insert: "" } : { from: m.index, to: m.index + m[0].length, insert: "" };
  });
}

const packagesOf = (text: string) => [...live(text).matchAll(/\\usepackage\s*(\[[^\]]*\]\s*)?\{([^{}]*)\}/g)].flatMap(([, options, names]) => names.split(",").map((n) => ({ name: n.trim(), options: !!options })));

/** Where a part goes: with the packages, after those that want to be last, or past all other definitions. */
type Role = "packages" | "last" | "end";
function roleOf(text: string): Role {
  if (packagesOf(text).some((p) => LAST.includes(p.name))) return "last";
  // Theorems have to come after cleveref, or it would call them all by the same name.
  return /\\(?:newtheorem|declaretheorem|newtcbtheorem|tcolorboxenvironment|(?:provide|renew)command|(?:Provide|Renew)DocumentCommand)(?![A-Za-z])/.test(live(text)) ? "end" : "packages";
}

/** For `insertions`. */
export const rolesOf = (used: readonly Pick<Part, "id" | "text">[]) => {
  const roles = new Map(used.map((p) => [p.id, roleOf(p.text)]));
  return (id: string): Role => roles.get(id) ?? "packages";
};

/** Where to load the new parts in the text of the main file, which has \n between its lines. `used` are those it loads already. */
export function placesFor(main: string, parts: readonly Part[], used: readonly Pick<Part, "id" | "text">[]): Insertion[] | null {
  const all = [...used, ...parts];
  const role = rolesOf(all);
  const early = all.filter((p) => role(p.id) !== "end").map((p) => p.text);
  const there = new Set(packagesOf([live(main).split("\\begin{document}")[0], ...early].join("\n")).map((p) => p.name));
  // cleveref has to find amsthm and the like loaded, so a part at the end is too late for them.
  const late = LAST.some((name) => there.has(name)) ? all.filter((p) => role(p.id) === "end").flatMap((p) => packagesOf(p.text)) : [];
  const ahead = [...new Set(late.filter((p) => !p.options && !there.has(p.name)).map((p) => p.name))];
  const needs = parts.map(({ id }): Need => ({
    kind: role(id) === "end" ? "environment" : "package",
    name: role(id) === "last" ? LAST[0] : id,
    line: `\\input{preamble/${id}}`,
  }));
  return insertions(main, [...ahead.map(packageNeed), ...needs], role);
}

/** Why LaTeX would stop at a part, in a document with this preamble. */
export async function clashesOf(part: Pick<Part, "text">, there: Preamble): Promise<string[]> {
  const own = await readPreamble("part", new Set(), async () => part.text);
  const twice = [
    ...[...own.commands].filter((c) => there.commands.has(c)).map((c) => `\\${c}`),
    ...[...own.environments].filter((e) => there.environments.has(e)).map((e) => `the environment ${e}`),
  ];
  const problems = twice.length > 0 ? [`The preamble already defines ${twice.slice(0, 6).join(", ")}${twice.length > 6 ? ` and ${twice.length - 6} more` : ""}.`] : [];
  for (const [name, options] of own.options) {
    const before = there.options.get(name);
    if (there.packages.has(name) && [...options].some((o) => !before?.has(o))) problems.push(`The preamble already loads ${name}, with other options.`);
  }
  const { documentClass } = there;
  if (own.environments.size > 0 && documentClass && !PLAIN_CLASS.test(documentClass)) problems.push(`The class ${documentClass} may have theorems of its own.`);
  return problems;
}

/** Takes out \title{…} and the like, whose braces can be nested. */
function withoutField(text: string, field: string): string {
  const start = new RegExp(`^[ \\t]*\\\\${field}\\s*(?:\\[[^\\]]*\\]\\s*)?\\{`, "m").exec(live(text));
  if (!start) return text;
  let depth = 1;
  let i = start.index + start[0].length;
  const plain = live(text);
  for (; i < text.length && depth > 0; i++) {
    if (plain[i] === "\\") i++;
    else depth += plain[i] === "{" ? 1 : plain[i] === "}" ? -1 : 0;
  }
  return depth > 0 ? text : text.slice(0, start.index) + text.slice(i).replace(/^[ \t]*(?:%.*)?\n/, "");
}

/** What of a file can be a part: a document's preamble without its class and title, a file of definitions, or a simple package. */
export function partOf(file: string, original: string): string {
  let text = original.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const plain = live(text);
  if (/\.(?:sty|cls)$/i.test(file)) {
    if (/\.cls$/i.test(file) || /\\(?:DeclareOption|ProcessOptions|ProcessKeyOptions|LoadClass|ProvidesExplPackage)(?![A-Za-z])/.test(plain)) {
      throw "This file can only be used as it is. Put it beside the main file, and load it there by its name.";
    }
    text = text.replace(/^[ \t]*\\(?:NeedsTeXFormat|ProvidesPackage)\s*\{[^{}]*\}\s*(?:\[[^\]]*\])?[ \t]*\n?/gm, "").replace(/^[ \t]*\\endinput[\s\S]*$/m, "");
    text = `\\makeatletter\n${text.trim()}\n\\makeatother`;
  } else {
    const end = plain.indexOf("\\begin{document}");
    const head = /\\documentclass\s*(?:\[[^\]]*\]\s*)?\{[^{}]*\}[ \t]*/.exec(plain);
    text = text.slice(head ? head.index + head[0].length : 0, end < 0 ? undefined : end);
    text = ["title", "author", "date"].reduce(withoutField, text);
  }
  text = text.replace(/\n{3,}/g, "\n\n").trim();
  if (!live(text).trim()) throw "There is nothing in this file's preamble to use.";
  return `${text}\n`;
}
