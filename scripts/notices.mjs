// Writes src-tauri/licences/app.txt: the licences of the Rust crates and npm packages that are
// part of the app. Runs with every build, so it can't be out of date. The bundled programs have
// files of their own beside it.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const run = (program, args, cwd) => JSON.parse(execFileSync(program, args, { cwd, maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "inherit"] }));
const IS_LICENCE = /^(licen[sc]e|copying|copyright|notice|unlicense|ofl)/i;

function textsIn(folder, deep) {
  const found = [];
  for (const e of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, e.name);
    if (e.isDirectory()) {
      if (e.name !== "node_modules" && (deep || /^licen[sc]es?$/i.test(e.name))) {
        found.push(...(deep ? textsIn(path, true) : readdirSync(path).map((f) => readFileSync(join(path, f), "utf8"))));
      }
    } else if (IS_LICENCE.test(e.name) && !/\.(rs|m?js|ts|json|html)$/.test(e.name)) found.push(readFileSync(path, "utf8"));
  }
  return found;
}

/** Those the app is linked with, not what only building needs. */
function crates() {
  const meta = run("cargo", ["metadata", "--format-version", "1", "--locked", "--filter-platform", "x86_64-unknown-linux-gnu"], join(root, "src-tauri"));
  const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
  const seen = new Set();
  const visit = (id) => {
    if (seen.has(id)) return;
    seen.add(id);
    for (const d of nodes.get(id).deps) if (d.dep_kinds.some((k) => k.kind === null)) visit(d.pkg);
  };
  visit(meta.resolve.root);
  return meta.packages.filter((p) => seen.has(p.id) && p.id !== meta.resolve.root).map((p) => ({
    name: `${p.name} ${p.version}`, licence: p.license ?? `see ${p.license_file}`, from: `https://crates.io/crates/${p.name}/${p.version}`, authors: p.authors, texts: textsIn(dirname(p.manifest_path), false),
  }));
}

function packages() {
  const found = new Map();
  const visit = (deps) => {
    for (const [name, d] of Object.entries(deps ?? {})) {
      // Those for other systems aren't installed.
      if (!d.path || !existsSync(d.path) || found.has(d.path)) continue;
      // PDF.js only uses it outside a browser.
      if (name.startsWith("@napi-rs/")) continue;
      const about = JSON.parse(readFileSync(join(d.path, "package.json"), "utf8"));
      found.set(d.path, { name: `${name} ${about.version}`, licence: about.license, from: `https://www.npmjs.com/package/${name}/v/${about.version}`, authors: [about.author?.name ?? about.author].filter(Boolean), texts: textsIn(d.path, true) });
      visit(d.dependencies);
    }
  };
  visit(run("pnpm", ["list", "--prod", "--json", "--depth", "Infinity"], root)[0].dependencies);
  return [...found.values()];
}

const read = (path) => readFileSync(join(root, path), "utf8");
const version = (name) => JSON.parse(read(`node_modules/${name}/package.json`)).version;

/** What the lists of packages don't tell. */
function others() {
  // The fonts in KaTeX have a licence of their own, given only inside them.
  const ofl = read("node_modules/@fontsource-variable/inter/LICENSE");
  const fonts = `Copyright (c) 2009-2010, Design Science, Inc. (<www.mathjax.org>)
Copyright (c) 2014-2018 Khan Academy (<www.khanacademy.org>),
with Reserved Font Names KaTeX_AMS, KaTeX_Caligraphic, KaTeX_Fraktur, KaTeX_Main, KaTeX_Math,
KaTeX_SansSerif, KaTeX_Script, KaTeX_Size1, KaTeX_Size2, KaTeX_Size3, KaTeX_Size4, KaTeX_Typewriter.

${ofl.slice(ofl.indexOf("This Font Software is licensed under"))}`;
  // Vite puts a few lines of its own into what it builds.
  const vite = read("node_modules/vite/LICENSE.md").split("# Licenses of bundled dependencies")[0];
  return [
    { name: `KaTeX fonts ${version("katex")}`, licence: "OFL-1.1", from: "https://github.com/KaTeX/katex-fonts", authors: [], texts: [fonts] },
    { name: `vite ${version("vite")}`, licence: "MIT", from: "https://github.com/vitejs/vite", authors: [], texts: [vite] },
  ];
}

const all = [...crates(), ...packages(), ...others()].sort((a, b) => a.name.localeCompare(b.name));
const nameless = all.filter((p) => !p.licence);
if (nameless.length > 0) throw new Error(`No licence is given by: ${nameless.map((p) => p.name).join(", ")}`);

const uses = new Map();
for (const p of all) {
  for (const text of new Set(p.texts.map((t) => t.replace(/\r\n/g, "\n").trim()))) uses.set(text, [...(uses.get(text) ?? []), p.name]);
}
const line = "=".repeat(78);
const without = all.filter((p) => p.texts.length === 0);
mkdirSync(join(root, "src-tauri/licences"), { recursive: true });
writeFileSync(join(root, "src-tauri/licences/app.txt"), [
  "Meranti itself is under the BSD Zero Clause License. These are the parts of others that it",
  "is made of. Where a part offers a choice of licences (“OR”), any of them may be used.",
  "", ...all.map((p) => `${p.name}: ${p.licence}  ${p.from}`), "",
  ...(without.length > 0 ? ["These come without a text of their licence; the texts below for others apply:", ...without.map((p) => `  ${p.name}: ${p.licence}${p.authors.length > 0 ? `, by ${p.authors.join(", ")}` : ""} ${p.from}`), ""] : []),
  "The Rust standard library: MIT OR Apache-2.0, by the Rust Project, https://github.com/rust-lang/rust", "",
  ...[...uses].flatMap(([text, names]) => [line, `For ${names.join(", ")}:`, "", text, ""]),
].join("\n"));
console.log(`Licences of ${all.length} parts, ${without.length} without a text of their own.`);
