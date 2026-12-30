// Which language a document is written in, and which dictionary goes with it.

/** What babel and polyglossia call the languages that have a dictionary. */
const NAMES: Record<string, string> = Object.fromEntries(
  Object.entries({
    // Many write only this, wherever they are from.
    en: "english",
    "en-US": "american usenglish USenglish",
    "en-GB": "british ukenglish UKenglish australian newzealand canadian",
    de: "german ngerman austrian naustrian swissgerman nswissgerman",
    fr: "french francais frenchb acadian canadien",
    es: "spanish",
    it: "italian",
    nl: "dutch",
    "pt-BR": "brazilian brazil portuguese portuges",
  }).flatMap(([code, names]) => names.split(" ").map((name) => [name, code])),
);
/** Others that babel knows, to tell them from its other options. */
const OTHERS = /^(?:afrikaans|albanian|arabic|armenian|basque|belarusian|bengali|breton|bulgarian|catalan|croatian|czech|danish|esperanto|estonian|finnish|galician|georgian|n?greek|polutonikogreek|hebrew|hindi|hungarian|magyar|icelandic|indonesian|irish|japanese|korean|latin|latvian|lithuanian|n?norsk|norwegian|nynorsk|persian|polish|romanian|russian|scottish|serbianc?|slovak|slovene|slovenian|swedish|thai|turkish|ukrainian|vietnamese|welsh)$/;

/** `usual` is the user's own choice, or the system's. It says which English is meant. */
export const dictionaryFor = (spoken: string | null, usual: string): string => (spoken === null ? usual : spoken !== "en" ? spoken : /^en\b/.test(usual) ? usual : "en-US");

/** `preamble` is without comments. Null if it doesn't say; `en` for any English, and empty for a language without a dictionary. */
export function documentLanguage(preamble: string): string | null {
  const code = (name: string, variant = "") => NAMES[variant] ?? NAMES[name] ?? "";
  const set = /\\set(?:default|main)language\s*(?:\[([^\]]*)\]\s*)?\{\s*(\w+)\s*\}/.exec(preamble);
  if (set) return code(set[2], /variant\s*=\s*(\w+)/.exec(set[1] ?? "")?.[1]);
  const babel = /\\usepackage\s*(?:\[([^\]]*)\]\s*)?\{\s*babel\s*\}/.exec(preamble);
  if (!babel) return null;
  const given = [/\\documentclass\s*\[([^\]]*)\]/.exec(preamble)?.[1], babel[1]].join(",").split(",").map((o) => o.trim());
  const main = given.map((o) => /^main\s*=\s*(\w+)$/.exec(o)?.[1]).find(Boolean);
  // Otherwise the last one is the document's.
  const name = main ?? given.filter((o) => o in NAMES || OTHERS.test(o)).at(-1);
  return name ? code(name) : null;
}

/** The first of the system's languages that has a dictionary, also from another country; empty if none has. */
export function systemLanguage(there: readonly string[], wanted: readonly string[]): string {
  for (const tag of wanted) {
    if (there.includes(tag)) return tag;
    const base = tag.split("-")[0];
    const near = there.filter((code) => code.split("-")[0] === base);
    // English outside the US is spelled the British way, mostly.
    if (near.length > 0) return base === "en" && tag !== "en" && near.includes("en-GB") ? "en-GB" : near.includes("en-US") ? "en-US" : near[0];
  }
  return "";
}
