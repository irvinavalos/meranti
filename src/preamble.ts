// What a snippet needs from the preamble, whether it is there, and where it would go.
import { includes } from "./editor/count";

export interface Need {
  /** A package, or an environment that the document defines itself. */
  kind: "package" | "environment";
  name: string;
  /** What the preamble has to say. */
  line: string;
}

/** Common commands and environments, by the package that has them. */
const PACKAGES: [string, RegExp][] = [
  ["amsmath", /\\(?:[dt]frac|binom|text|operatorname|genfrac|xrightarrow|xleftarrow|overset|underset|eqref|substack|tag|iint|boldsymbol|DeclareMathOperator)(?![A-Za-z])|\\begin\{(?:align|gather|multline|flalign|alignat|aligned|gathered|split|cases|[pbvBV]?matrix|smallmatrix|subequations)\*?\}/],
  ["amssymb", /\\(?:mathbb|mathfrak|nexists|varnothing|trianglelefteq|trianglerighteq|rtimes|ltimes|curvearrowright|twoheadrightarrow|rightarrowtail|subsetneq|supsetneq|nmid|leqslant|geqslant|lesssim|gtrsim|therefore|because|blacksquare|square|upharpoonright|complement|Vdash|vDash)(?![A-Za-z])/],
  ["amsthm", /\\begin\{proof\}/],
  ["mathtools", /\\(?:coloneqq|eqqcolon|DeclarePairedDelimiter|xhookrightarrow|mathclap|prescript)(?![A-Za-z])|\\begin\{(?:dcases|rcases|[pbvBV]matrix\*)\*?\}/],
  ["mathrsfs", /\\mathscr(?![A-Za-z])/],
  ["bm", /\\bm(?![A-Za-z])/],
  ["bbm", /\\mathbbm(?![A-Za-z])/],
  ["cancel", /\\[bx]?cancel(?![A-Za-z])/],
  ["tikz-cd", /\\begin\{tikzcd\}/],
  ["tikz", /\\begin\{tikzpicture\}|\\tikz(?![A-Za-z])/],
  ["pgfplots", /\\begin\{(?:semilogx|semilogy|loglog)?axis\}/],
  ["pgfplotstable", /\\pgfplotstable/],
  ["graphicx", /\\(?:includegraphics|scalebox|resizebox|rotatebox)(?![A-Za-z])/],
  ["xcolor", /\\(?:textcolor|color|colorbox|definecolor)(?![A-Za-z])/],
  ["hyperref", /\\(?:href|url|autoref|nameref)(?![A-Za-z])/],
  ["cleveref", /\\[cC]ref(?![A-Za-z])/],
  ["booktabs", /\\(?:top|mid|bottom|cmid)rule(?![A-Za-z])/],
  ["multirow", /\\multirow(?![A-Za-z])/],
  ["enumitem", /\\begin\{(?:enumerate|itemize|description)\}\[/],
  ["subcaption", /\\begin\{subfigure\}|\\subcaption(?![A-Za-z])/],
  ["siunitx", /\\(?:qty|unit|SI|si|num)(?=\{)/],
  ["listings", /\\begin\{lstlisting\}|\\lst(?:inline|set)(?![A-Za-z])/],
  ["algpseudocode", /\\begin\{algorithmic\}/],
  ["algorithm", /\\begin\{algorithm\}/],
];

/** Environments that LaTeX hasn't got, but that everyone defines in the same way. */
const ENVIRONMENTS: Record<string, string> = Object.fromEntries([
  ...["Theorem", "Lemma", "Proposition", "Corollary", "Definition", "Example", "Remark", "Claim", "Problem", "Exercise"].map((n) => [n.toLowerCase(), `\\newtheorem{${n.toLowerCase()}}{${n}}`]),
  ["solution", "\\newenvironment{solution}{\\begin{proof}[Solution]}{\\end{proof}}"],
]);

/** Packages that bring what another one has. */
const INSTEAD: Record<string, string[]> = {
  amsmath: ["mathtools", "class:amsart", "class:amsbook", "class:amsproc", "class:beamer"],
  amssymb: ["unicode-math", "newtxmath", "newpxmath", "stix", "stix2", "mathabx", "mdsymbol", "fdsymbol", "kpfonts", "class:beamer"],
  amsthm: ["ntheorem", "class:amsart", "class:amsbook", "class:amsproc", "class:beamer"],
  graphicx: ["tikz", "tikz-cd", "pgfplots", "class:beamer"],
  tikz: ["tikz-cd", "pgfplots", "circuitikz", "forest"],
  xcolor: ["tikz", "tikz-cd", "pgfplots", "class:beamer"],
  hyperref: ["class:beamer"],
  algpseudocode: ["algcompatible", "algorithmic"],
};

/** Those that can't be loaded together with another. */
const NEVER_WITH: Record<string, string[]> = {
  subcaption: ["subfig", "subfigure"],
  algorithm: ["algorithm2e"],
  algpseudocode: ["algorithm2e"],
  enumitem: ["enumerate", "paralist"],
  siunitx: ["SIunits"],
};

/** These want to be loaded after all others. */
export const LAST = ["hyperref", "cleveref", "unicode-math", "bookmark", "glossaries"];

/** Where nothing but LaTeX's own definitions are to be expected, so that adding one can't collide. */
export const PLAIN_CLASS = /^(?:(?:ext)?(?:article|report|book)|amsart|amsbook|amsproc|scrartcl|scrreprt|scrbook|memoir)$/;

export const packageNeed = (name: string): Need => ({ kind: "package", name, line: `\\usepackage{${name}}` });

export function needsOf(text: string): Need[] {
  const environments = Object.keys(ENVIRONMENTS).filter((name) => text.includes(`\\begin{${name}}`));
  // A solution is made of a proof.
  const lines = text + environments.map((name) => ENVIRONMENTS[name]).join("");
  return [
    ...PACKAGES.filter(([, used]) => used.test(lines)).map(([name]) => packageNeed(name)),
    ...environments.map((name): Need => ({ kind: "environment", name, line: ENVIRONMENTS[name] })),
  ];
}

/** The packages that have a command such as \\binom, or \\begin{…} for an environment, and what defines one of the usual environments. */
export function sourceOf(use: string): string | null {
  return needsOf(`${use}{`).at(-1)?.line ?? needsOf(use).at(-1)?.line ?? null;
}

/** With comments as spaces, so that places stay the same. */
export const live = (text: string) => text.replace(/(^|[^\\])((?:\\\\)*)(%.*)/g, (_, a: string, b: string, c: string) => a + b + " ".repeat(c.length));

const LOADS = /\\(usepackage|RequirePackage|RequirePackageWithOptions|LoadClass|documentclass)\s*(?:\[([^\]]*)\]\s*)?\{([^{}]*)\}/g;
/** Fails if there is one already, unlike \\providecommand and \\renewcommand. */
const COMMANDS = /\\(?:newcommand|DeclareMathOperator|NewDocumentCommand|DeclarePairedDelimiterX?P?P?)\*?\s*\{?\s*\\([A-Za-z@]+)/g;

/** What is loaded and defined, by the main file's preamble and the files of the project it uses. */
export interface Preamble {
  packages: Set<string>;
  /** By package, what it is loaded with. */
  options: Map<string, Set<string>>;
  environments: Set<string>;
  /** Without the backslash. */
  commands: Set<string>;
  documentClass: string | null;
}

/** `there` are all files of the project. */
export async function readPreamble(main: string, there: ReadonlySet<string>, read: (path: string) => Promise<string>): Promise<Preamble> {
  const found: Preamble = { packages: new Set(), options: new Map(), environments: new Set(), commands: new Set(), documentClass: null };
  const folder = main.slice(0, main.lastIndexOf("/") + 1);
  const seen = new Set<string>();
  const visit = async (path: string) => {
    if (seen.has(path)) return;
    seen.add(path);
    const text = live(await read(path)).split("\\begin{document}")[0];
    for (const [, command, options, names] of text.matchAll(LOADS)) {
      const isClass = command === "documentclass" || command === "LoadClass";
      for (const name of names.split(",").map((n) => n.trim()).filter(Boolean)) {
        found.packages.add(isClass ? `class:${name}` : name);
        const given = options?.split(",").map((o) => o.replace(/\s+/g, "")).filter(Boolean) ?? [];
        if (!isClass && given.length > 0) found.options.set(name, new Set([...(found.options.get(name) ?? []), ...given]));
        if (command === "documentclass") found.documentClass = name;
        const own = `${folder}${name}.${isClass ? "cls" : "sty"}`;
        if (there.has(own)) await visit(own);
      }
    }
    for (const [, name] of text.matchAll(/\\(?:(?:re)?newtheorem|(?:re)?newenvironment|(?:New|Renew|Provide|Declare)DocumentEnvironment|newtcbtheorem|newtcolorbox|newmdenv|newmdtheoremenv|spnewtheorem)\*?\s*(?:\[[^\]]*\]\s*)?\{([^{}]*)\}/g)) found.environments.add(name.trim());
    for (const [, name] of text.matchAll(COMMANDS)) found.commands.add(name);
    for (const [, names] of text.matchAll(/\\declaretheorem\s*(?:\[[^\]]*\]\s*)?\{([^{}]*)\}/g)) names.split(",").forEach((n) => found.environments.add(n.trim()));
    for (const maybe of includes(text, path, folder)) {
      const part = maybe.find((p) => there.has(p));
      if (part) await visit(part);
    }
  };
  await visit(main);
  return found;
}

export interface Answer {
  /** Can be added without a doubt. */
  add: Need[];
  /** Why the others can't, and what to do. */
  problems: string[];
}

/** What of the needs is missing. */
export function missing(needs: readonly Need[], { packages, environments, documentClass }: Preamble): Answer {
  const answer: Answer = { add: [], problems: [] };
  for (const need of needs) {
    const { kind, name, line } = need;
    if (kind === "environment") {
      if (environments.has(name) || environments.has(name[0].toUpperCase() + name.slice(1)) || documentClass === "beamer") continue;
      if (documentClass && PLAIN_CLASS.test(documentClass)) answer.add.push(need);
      else answer.problems.push(`${documentClass ? `The class ${documentClass}` : "This document's class"} may have its own “${name}”. If LaTeX says that it is undefined, add ${line} to the preamble.`);
      continue;
    }
    if (packages.has(name) || INSTEAD[name]?.some((p) => packages.has(p))) continue;
    const enemy = NEVER_WITH[name]?.find((p) => packages.has(p));
    if (enemy) answer.problems.push(`This needs ${name}, which can't be used together with ${enemy}. Replace ${enemy} in the preamble, or write this with ${enemy} instead.`);
    else if (name === "amsthm" && !(documentClass && PLAIN_CLASS.test(documentClass))) answer.problems.push(`This document's class may have its own “proof”. If LaTeX says that it is undefined, add ${line} to the preamble.`);
    else answer.add.push(need);
  }
  return answer;
}

export interface Insertion {
  at: number;
  insert: string;
}

/** Where the lines go in the text of the main file, which has \n between its lines. Null if there is no preamble to put them in. `partIs` says what a file in `preamble/` is like. */
export function insertions(text: string, needs: readonly Need[], partIs: (id: string) => "packages" | "last" | "end" = () => "end"): Insertion[] | null {
  const all = live(text);
  const end = all.indexOf("\\begin{document}");
  const head = /\\documentclass\s*(?:\[[^\]]*\]\s*)?\{[^{}]*\}/.exec(all);
  if (end < 0 || !head || head.index > end) return null;
  const preamble = all.slice(0, end);
  const lineAfter = (at: number) => {
    const next = text.indexOf("\n", at);
    return next < 0 || next >= end ? end : next + 1;
  };
  // Those inside a condition or a definition may not be reached.
  const plain = [...preamble.matchAll(/^[ \t]*\\(?:usepackage\s*(?:\[[^\]]*\]\s*)?\{([^{}]*)\}|input\s*\{(?:\.\/)?preamble\/([a-z0-9-]+)(?:\.tex)?\})/gm)].filter(({ index, 2: part }) => {
    if (part && partIs(part) === "end") return false;
    const before = preamble.slice(0, index).replace(/\\newif\s*\\if[A-Za-z]+/g, "").replace(/\\[{}]/g, "");
    const open = (before.match(/\\if(?!f(?![A-Za-z]))[A-Za-z@]*/g) ?? []).length - (before.match(/\\fi(?![A-Za-z])/g) ?? []).length;
    return open === 0 && before.split("{").length === before.split("}").length;
  });
  const isLast = (m: RegExpMatchArray) => m[2] ? partIs(m[2]) === "last" : m[1].split(",").some((n) => LAST.includes(n.trim()));
  const late = plain.find(isLast);
  const early = plain.filter((m) => !isLast(m) && (!late || m.index! < late.index!)).at(-1);
  const after = (m: { index?: number; 0: string }) => lineAfter(m.index! + m[0].length);
  const middle = early ? after(early) : late ? late.index! : after(head);
  const bottom = plain.length > 0 ? after(plain.at(-1)!) : after(head);
  // Packages first, as both can end up in the same place.
  const ordered = [...needs].sort((a, b) => Number(a.kind === "environment") - Number(b.kind === "environment"));
  const places = ordered.map((n) => ({ at: n.kind === "environment" ? end : LAST.includes(n.name) ? bottom : middle, line: n.line }));
  const grouped = new Map<number, string[]>();
  for (const { at, line } of places) grouped.set(at, [...(grouped.get(at) ?? []), line]);
  return [...grouped].sort(([a], [b]) => a - b).map(([at, lines]) => ({
    at,
    insert: (at > 0 && text[at - 1] !== "\n" ? "\n" : "") + lines.join("\n") + "\n",
  }));
}
