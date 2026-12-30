import { expect, test } from "vitest";
import { dictionaryFor, documentLanguage, systemLanguage } from "./spokenLanguage";

test("the document's own language", () => {
  expect(documentLanguage("\\usepackage{amsmath}")).toBeNull();
  expect(documentLanguage("\\usepackage{babel}")).toBeNull();
  expect(documentLanguage("\\usepackage[english, ngerman]{babel}")).toBe("de");
  expect(documentLanguage("\\usepackage[main=british,french]{babel}")).toBe("en-GB");
  expect(documentLanguage("\\usepackage[french,shorthands=off]{babel}")).toBe("fr");
  expect(documentLanguage("\\documentclass[11pt,spanish]{article}\n\\usepackage{babel}")).toBe("es");
  expect(documentLanguage("\\usepackage[english,polish]{babel}")).toBe("");
  expect(documentLanguage("\\setdefaultlanguage[variant=british]{english}")).toBe("en-GB");
  expect(documentLanguage("\\setmainlanguage{russian}\n\\setotherlanguage{english}")).toBe("");
});

test("plain English is the user's own", () => {
  const spoken = documentLanguage("\\usepackage[english]{babel}");
  expect(dictionaryFor(spoken, "en-GB")).toBe("en-GB");
  expect(dictionaryFor(spoken, "de")).toBe("en-US");
  expect(dictionaryFor(spoken, "")).toBe("en-US");
  expect(dictionaryFor(documentLanguage("\\usepackage[american]{babel}"), "en-GB")).toBe("en-US");
  expect(dictionaryFor(null, "en-GB")).toBe("en-GB");
  expect(dictionaryFor("", "en-GB")).toBe("");
});

test("the system's language, or the closest", () => {
  const there = ["de", "en-GB", "en-US", "es", "fr", "it", "nl", "pt-BR"];
  expect(systemLanguage(there, ["en-US"])).toBe("en-US");
  expect(systemLanguage(there, ["en"])).toBe("en-US");
  expect(systemLanguage(there, ["en-AU"])).toBe("en-GB");
  expect(systemLanguage(there, ["de-AT", "en-US"])).toBe("de");
  expect(systemLanguage(there, ["pl-PL", "pl", "fr-FR"])).toBe("fr");
  expect(systemLanguage(there, ["pl-PL"])).toBe("");
  expect(systemLanguage([], ["en-US"])).toBe("");
});
