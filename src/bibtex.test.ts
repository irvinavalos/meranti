import { expect, it } from "vitest";
import { doiIn, keyFor, keysIn, parseEntry, writeEntry } from "./bibtex";

const KNUTH = " @article{Knuth_1984, title={Literate <i>Programming</i> &amp; More_x $a_b$}, volume={27}, url={http://dx.doi.org/10.1093/comjnl/27.2.97}, DOI={10.1093/comjnl/27.2.97}, author={Knuth, D. E. and M\\\"uller, {A}}, year={1984}, month=Feb, pages={97–111} }";

it("finds the DOI in what people paste", () => {
  for (const [text, doi] of [
    ["doi:10.1093/comjnl/27.2.97.", "10.1093/comjnl/27.2.97"],
    ["https://doi.org/10.1002%2Fabc", "10.1002/abc"],
    ["10.1002/(SICI)1097-0258(19980815)17:15<1661::AID>3.0.CO;2-2", "10.1002/(SICI)1097-0258(19980815)17:15<1661::AID>3.0.CO;2-2"],
    ["https://arxiv.org/pdf/1706.03762v5", "10.48550/arXiv.1706.03762"],
    ["arXiv:1706.03762", "10.48550/arXiv.1706.03762"],
    ["1706.03762", "10.48550/arXiv.1706.03762"],
    ["https://arxiv.org/abs/math/0211159", "10.48550/arXiv.math/0211159"],
    ["Knuth 1984", null],
  ]) expect(doiIn(text!), text!).toBe(doi);
});

it("writes a tidy entry", () => {
  const entry = parseEntry(KNUTH)!;
  expect(writeEntry(entry, "K")).toBe(
    "@article{K,\n  title = {Literate Programming \\& More\\_x $a_b$},\n  volume = {27},\n  doi = {10.1093/comjnl/27.2.97},\n  author = {Knuth, D. E. and M\\\"uller, {A}},\n  year = {1984},\n  month = feb,\n  pages = {97--111},\n}",
  );
  expect(parseEntry("<html>")).toBeNull();
  expect(parseEntry("@a{b, title={never closed")).toBeNull();
});

it("chooses a key that is free", () => {
  const entry = parseEntry(KNUTH)!;
  expect(keyFor(entry, new Set())).toBe("Knuth1984");
  expect(keyFor(entry, new Set(["knuth1984", "knuth1984b"]))).toBe("Knuth1984c");
  expect(keyFor({ type: "misc", fields: [["author", "Jean-Marie Müller"], ["year", "2020"]] }, new Set())).toBe("Muller2020");
  expect(keyFor({ type: "misc", fields: [["title", "The thing"]] }, new Set())).toBe("The");
});

it("knows what is there already", () => {
  const keys = keysIn("@book{A1,\n doi = {https://doi.org/10.1/X},\n}\n@misc{b, title={@x{y,}}}");
  expect(keys.get("a1")).toEqual({ key: "A1", doi: "10.1/x" });
  expect(keys.get("b")).toEqual({ key: "b", doi: null });
});
