// Snippets come in sets. Which are on is chosen per project; these are the ones Underleaf brings along.
import { isSnippets, isUsable, type Snippet } from "./editor/snippets";

export interface SnippetSet {
  /** Names it in underleaf.toml, and stays when the set is renamed. */
  id: string;
  name: string;
  snippets: Snippet[];
}

const isSet = (v: unknown): v is SnippetSet => {
  const s = v as SnippetSet | null;
  return typeof s === "object" && s !== null && typeof s.id === "string" && typeof s.name === "string" && isSnippets(s.snippets);
};
export const isSets = (v: unknown): v is SnippetSet[] => Array.isArray(v) && v.every(isSet);
export const isIds = (v: unknown): v is string[] => Array.isArray(v) && v.every((id) => typeof id === "string");

const set = (id: string, name: string, texts: Record<string, string>): SnippetSet => ({
  id,
  name,
  snippets: Object.entries(texts).map(([name, text]) => ({ name, text })),
});

/** No name is in two of them. */
export const BUILT_IN: readonly SnippetSet[] = [
  set("logic", "Logic and sets", {
    fa: "\\forall ",
    ex: "\\exists ",
    nex: "\\nexists ",
    and: "\\land ",
    or: "\\lor ",
    not: "\\neg ",
    imp: "\\implies ",
    impby: "\\impliedby ",
    iff: "\\iff ",
    in: "\\in ",
    inn: "\\in ",
    nin: "\\notin ",
    sub: "\\subset ",
    sube: "\\subseteq ",
    supe: "\\supseteq ",
    cap: "\\cap ",
    cup: "\\cup ",
    bcap: "\\bigcap_{${1:i \\in I}} ${0}",
    bcup: "\\bigcup_{${1:i \\in I}} ${0}",
    sm: "\\setminus ",
    empty: "\\varnothing ",
    set: "\\{${1}\\}${0}",
    setb: "\\{${1:x \\in X} \\mid ${2:condition}\\}${0}",
    pset: "\\mathcal{P}(${1:X})${0}",
    NN: "\\mathbb{N}",
    ZZ: "\\mathbb{Z}",
    QQ: "\\mathbb{Q}",
    RR: "\\mathbb{R}",
    CC: "\\mathbb{C}",
    fn: "${1:f} \\colon ${2:X} \\to ${3:Y}${0}",
    maps: "${1:x} \\mapsto ${2:f(x)}${0}",
  }),
  set("maths", "Everyday maths", {
    frac: "\\frac{${1}}{${2}}${0}",
    sq: "\\sqrt{${1}}${0}",
    sum: "\\sum_{${1:i = 1}}^{${2:n}} ${0}",
    prod: "\\prod_{${1:i = 1}}^{${2:n}} ${0}",
    int: "\\int_{${1:a}}^{${2:b}} ${3:f(x)} \\, d${4:x}${0}",
    lim: "\\lim_{${1:n \\to \\infty}} ${0}",
    par: "\\left( ${1} \\right)${0}",
    abs: "\\left| ${1} \\right|${0}",
    norm: "\\left\\| ${1} \\right\\|${0}",
    floor: "\\left\\lfloor ${1} \\right\\rfloor ${0}",
    ceil: "\\left\\lceil ${1} \\right\\rceil ${0}",
    vec: "\\mathbf{${1:v}}${0}",
    mat: "\\begin{pmatrix}\n\t${1:a} & ${2:b} \\\\\n\t${3:c} & ${4:d}\n\\end{pmatrix}${0}",
    ali: "\\begin{align*}\n\t${1} &= ${2} \\\\\n\t&= ${3}\n\\end{align*}${0}",
    eq: "\\begin{equation} \\label{eq:${1:name}}\n\t${2}\n\\end{equation}${0}",
    cases: "\\begin{cases}\n\t${1} & \\text{if } ${2}, \\\\\n\t${3} & \\text{otherwise}.\n\\end{cases}${0}",
    tab: "\\begin{table}[htbp]\n\t\\centering\n\t\\caption{${1}}\n\t\\label{tab:${2:name}}\n\t\\begin{tabular}{lcc}\n\t\t\\toprule\n\t\t${3:Name} & ${4:First} & ${5:Second} \\\\\n\t\t\\midrule\n\t\t${6} & & \\\\\n\t\t\\bottomrule\n\t\\end{tabular}\n\\end{table}\n${0}",
    fig: "\\begin{figure}[htbp]\n\t\\centering\n\t\\includegraphics[width=0.8\\linewidth]{${1:file}}\n\t\\caption{${2}}\n\t\\label{fig:${3:name}}\n\\end{figure}\n${0}",
    plot: "\\begin{figure}[htbp]\n\t\\centering\n\t\\begin{tikzpicture}\n\t\t\\begin{axis}[xlabel={${1:$x$}}, ylabel={${2:$y$}}, domain=${3:-2:2}, samples=100]\n\t\t\t\\addplot[thick] {${4:x^2}};\n\t\t\t% From a file: \\addplot table[col sep=comma, x=a, y=b] {data.csv};\n\t\t\\end{axis}\n\t\\end{tikzpicture}\n\t\\caption{${5}}\n\t\\label{fig:${6:name}}\n\\end{figure}\n${0}",
  }),
  set("proofs", "Proofs and homework", {
    prob: "\\begin{problem}\n\t${1}\n\\end{problem}\n${0}",
    sol: "\\begin{solution}\n\t${1}\n\\end{solution}\n${0}",
    pf: "\\begin{proof}\n\t${1}\n\\end{proof}\n${0}",
    thm: "\\begin{theorem}\n\t${1}\n\\end{theorem}\n${0}",
    lem: "\\begin{lemma}\n\t${1}\n\\end{lemma}\n${0}",
    prop: "\\begin{proposition}\n\t${1}\n\\end{proposition}\n${0}",
    cor: "\\begin{corollary}\n\t${1}\n\\end{corollary}\n${0}",
    defn: "\\begin{definition}\n\t${1}\n\\end{definition}\n${0}",
    exm: "\\begin{example}\n\t${1}\n\\end{example}\n${0}",
    parts: "\\begin{enumerate}\n\t\\item ${1}\n\t\\item ${2}\n\\end{enumerate}\n${0}",
    contra: "Suppose, for contradiction, that ${1}. Then ${2}, which contradicts ${3}.${0}",
    indu: "We use induction on $${1:n}$.\n\n\\emph{Base case.} For $${1:n} = ${2:0}$, ${3}.\n\n\\emph{Inductive step.} Suppose the claim holds for some $${1:n} \\ge ${2:0}$. ${4}\n\nSo it holds for $${1:n} + 1$ too, and by induction for all $${1:n} \\ge ${2:0}$.${0}",
    dirs: "($\\Rightarrow$) ${1}\n\n($\\Leftarrow$) ${0}",
  }),
  set("algebra", "Abstract algebra", {
    grp: "(${1:G}, ${2:\\cdot})${0}",
    nsub: "\\trianglelefteq ",
    iso: "\\cong ",
    quo: "${1:G}/${2:N}${0}",
    gen: "\\langle ${1:g} \\rangle${0}",
    idx: "[${1:G} : ${2:H}]${0}",
    zn: "\\mathbb{Z}/${1:n}\\mathbb{Z}${0}",
    ker: "\\ker ${1:\\varphi} ${0}",
    img: "\\operatorname{im} ${1:\\varphi} ${0}",
    ordr: "\\operatorname{ord}(${1:g})${0}",
    Hom: "\\operatorname{Hom}(${1:G}, ${2:H})${0}",
    Aut: "\\operatorname{Aut}(${1:G})${0}",
    Gal: "\\operatorname{Gal}(${1:L}/${2:K})${0}",
    stab: "\\operatorname{Stab}_{${1:G}}(${2:x})${0}",
    orb: "\\operatorname{Orb}_{${1:G}}(${2:x})${0}",
    GL: "\\operatorname{GL}_{${1:n}}(${2:K})${0}",
    semi: "\\rtimes ",
    act: "\\curvearrowright ",
    ses: "1 \\to ${1:N} \\to ${2:G} \\to ${3:Q} \\to 1${0}",
    cd: "\\begin{tikzcd}\n\t${1:A} \\arrow[r, \"${2:f}\"] \\arrow[d, \"${3:g}\"'] & ${4:B} \\arrow[d, \"${5:h}\"] \\\\\n\t${6:C} \\arrow[r, \"${7:k}\"'] & ${8:D}\n\\end{tikzcd}${0}",
  }),
  set("combinatorics", "Combinatorics", {
    bin: "\\binom{${1:n}}{${2:k}}${0}",
    mbin: "\\left(\\!\\binom{${1:n}}{${2:k}}\\!\\right)${0}",
    multi: "\\binom{${1:n}}{${2:k_1, k_2, \\dots, k_m}}${0}",
    fall: "${1:n}^{\\underline{${2:k}}}${0}",
    rise: "${1:n}^{\\overline{${2:k}}}${0}",
    stir: "\\genfrac{\\{}{\\}}{0pt}{}{${1:n}}{${2:k}}${0}",
    stirc: "\\genfrac{[}{]}{0pt}{}{${1:n}}{${2:k}}${0}",
    nset: "[${1:n}] = \\{1, 2, \\dots, ${1:n}\\}${0}",
    gf: "\\sum_{${1:n} \\ge 0} ${2:a_n} ${3:x}^{${1:n}}${0}",
    egf: "\\sum_{${1:n} \\ge 0} ${2:a_n} \\frac{${3:x}^{${1:n}}}{${1:n}!}${0}",
    coef: "[${1:x^n}] \\, ${2:F(x)}${0}",
    pie: "\\left| \\bigcup_{i = 1}^{${1:n}} ${2:A}_i \\right| = \\sum_{\\varnothing \\ne J \\subseteq [${1:n}]} (-1)^{|J| + 1} \\left| \\bigcap_{j \\in J} ${2:A}_j \\right|${0}",
    rec: "${1:a}_n = \\begin{cases}\n\t${2:1} & \\text{if } n = 0, \\\\\n\t${3} & \\text{if } n \\ge 1.\n\\end{cases}${0}",
    perm: "\\begin{pmatrix}\n\t1 & 2 & 3 \\\\\n\t${1:2} & ${2:3} & ${3:1}\n\\end{pmatrix}${0}",
    graph: "\\begin{tikzpicture}[every node/.style={circle, draw, inner sep=2pt}]\n\t\\node (a) at (0, 0) {${1:$a$}};\n\t\\node (b) at (2, 0) {${2:$b$}};\n\t\\node (c) at (1, 1.5) {${3:$c$}};\n\t\\draw (a) -- (b) -- (c) -- (a);\n\\end{tikzpicture}${0}",
  }),
  set("probability", "Probability and stochastic processes", {
    PP: "\\mathbb{P}(${1})${0}",
    EE: "\\mathbb{E}[${1}]${0}",
    PC: "\\mathbb{P}(${1:A} \\mid ${2:B})${0}",
    EC: "\\mathbb{E}[${1:X} \\mid \\mathcal{${2:F}}]${0}",
    var: "\\operatorname{Var}(${1:X})${0}",
    cov: "\\operatorname{Cov}(${1:X}, ${2:Y})${0}",
    one: "\\mathbf{1}_{\\{${1}\\}}${0}",
    dist: "${1:X} \\sim \\operatorname{${2:Poisson}}(${3:\\lambda})${0}",
    iid: "\\overset{\\text{iid}}{\\sim} ",
    asto: "\\xrightarrow{\\text{a.s.}} ",
    dto: "\\xrightarrow{d} ",
    pto: "\\xrightarrow{p} ",
    seq: "(${1:X}_n)_{n \\ge 0}${0}",
    proc: "(${1:X}_t)_{t \\ge 0}${0}",
    filt: "(\\mathcal{F}_{${1:n}})_{${1:n} \\ge 0}${0}",
    markov: "\\mathbb{P}(X_{n+1} = ${1:j} \\mid X_n = ${2:i}, X_{n-1}, \\dots, X_0) = \\mathbb{P}(X_{n+1} = ${1:j} \\mid X_n = ${2:i})${0}",
    trans: "P = \\begin{pmatrix}\n\t${1:1 - p} & ${2:p} \\\\\n\t${3:q} & ${4:1 - q}\n\\end{pmatrix}${0}",
    stat: "\\pi P = \\pi, \\qquad \\sum_{i} \\pi_i = 1${0}",
    mart: "\\mathbb{E}[${1:M}_{n+1} \\mid \\mathcal{F}_n] = ${1:M}_n${0}",
    chain: "\\begin{tikzpicture}[->, every node/.style={font=\\small}, state/.style={circle, draw, minimum size=8mm}]\n\t\\node[state] (a) at (0, 0) {${1:0}};\n\t\\node[state] (b) at (3, 0) {${2:1}};\n\t\\draw (a) to[bend left] node[above] {${3:$p$}} (b);\n\t\\draw (b) to[bend left] node[below] {${4:$q$}} (a);\n\t\\draw (a) to[loop left] node {${5:$1 - p$}} (a);\n\t\\draw (b) to[loop right] node {${6:$1 - q$}} (b);\n\\end{tikzpicture}${0}",
  }),
];

/** Those of Underleaf that are no formulas, or that bring their own environment. */
const NO_FORMULA = new Set(["ali", "eq", "tab", "fig", "plot", "cd", "graph", "chain", ...BUILT_IN.find((s) => s.id === "proofs")!.snippets.map((s) => s.name)]);
/** By their texts, so that a copy in a set of the user's own counts too. */
const FORMULAS = new Set(BUILT_IN.flatMap((s) => s.snippets).filter((s) => !NO_FORMULA.has(s.name)).map((s) => s.text));
const WORDS = new Set("and or not in sub cap cup act empty set sum par floor cases gen stab orb semi bin fall rise multi seq one stat trans rec dist pie norm".split(" "));

/** Of a user who had snippets before there were sets, and the first for everyone. */
export const MINE = "mine";

const isBuiltIn = (id: string) => BUILT_IN.some((s) => s.id === id);

/** Like the name, but fit for a file of settings, and not taken. */
export function newId(name: string, taken: readonly SnippetSet[]): string {
  const plain = name.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "set";
  for (let n = 1; ; n++) {
    const id = n === 1 ? plain : `${plain}-${n}`;
    if (!isBuiltIn(id) && !taken.some((s) => s.id === id)) return id;
  }
}

/** Those that are on, in the order in which they win. */
export const chosen = (ids: readonly string[], all: readonly SnippetSet[]) =>
  [...new Set(ids)].flatMap((id) => all.find((s) => s.id === id) ?? []);

/** Turns one on or off. The user's own go before those of Underleaf. */
export function toggled(ids: readonly string[], id: string): string[] {
  if (ids.includes(id)) return ids.filter((other) => other !== id);
  return isBuiltIn(id) ? [...ids, id] : [id, ...ids];
}

/** What Tab and the palette offer: of two with the same name, that of the set that comes first. */
export function active(sets: readonly SnippetSet[]): (Snippet & { set: string })[] {
  const found = new Map<string, Snippet & { set: string }>();
  for (const s of sets) {
    for (const one of s.snippets) if (isUsable(one) && !found.has(one.name)) {
      const maths = FORMULAS.has(one.text);
      found.set(one.name, { ...one, set: s.name, maths, word: maths && WORDS.has(one.name) });
    }
  }
  return [...found.values()];
}

export interface Clash {
  /** Its snippets are used. */
  winner: SnippetSet;
  loser: SnippetSet;
  names: string[];
}

/** Sets that are on together though they have snippets of the same name. */
export function clashes(sets: readonly SnippetSet[]): Clash[] {
  const pairs: Clash[] = [];
  sets.forEach((winner, i) => {
    const names = new Set(winner.snippets.filter(isUsable).map((s) => s.name));
    for (const loser of sets.slice(i + 1)) {
      const both = [...new Set(loser.snippets.filter(isUsable).map((s) => s.name))].filter((n) => names.has(n));
      if (both.length > 0) pairs.push({ winner, loser, names: both });
    }
  });
  return pairs;
}

/** Makes `loser` win over `winner`, by moving it to just before. */
export function prefer(ids: readonly string[], loser: string, winner: string): string[] {
  const rest = ids.filter((id) => id !== loser);
  const at = rest.indexOf(winner);
  return [...rest.slice(0, at), loser, ...rest.slice(at)];
}

/** What there is to say about a choice of sets, in few words. */
export function overview(ids: readonly string[], all: readonly SnippetSet[]) {
  const on = chosen(ids, all);
  return {
    on,
    missing: ids.filter((id) => !all.some((s) => s.id === id)),
    /** Names that more than one of them has. */
    twice: [...new Set(clashes(on).flatMap((c) => c.names))],
  };
}
