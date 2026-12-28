// The \begin and \end that belong together.
import { EditorState, type Text, type TransactionSpec } from "@codemirror/state";

export interface Tag {
  word: string;
  name: string;
  /** Where the name is. */
  from: number;
  to: number;
}

const TAG = /%.*|\\(begin|end)\s*\{([^{}\n]*)\}|\\./g;

function tagsIn(text: string, start: number): Tag[] {
  const found: Tag[] = [];
  for (const m of text.matchAll(TAG)) {
    if (!m[1]) continue;
    const to = start + m.index + m[0].length - 1;
    found.push({ word: m[1], name: m[2], from: to - m[2].length, to });
  }
  return found;
}

/** The one whose name `at` is in, or at an edge of. */
export function tagAt(doc: Text, at: number): Tag | null {
  const line = doc.lineAt(at);
  return tagsIn(line.text, line.from).find((t) => t.from <= at && at <= t.to) ?? null;
}

/** The other one of a pair, if it has the same name. */
export function partnerOf(doc: Text, tag: Tag): Tag | null {
  const opens = tag.word === "begin";
  const line = doc.lineAt(tag.to);
  // From whole lines, so that comments are seen.
  const others = opens ? tagsIn(doc.sliceString(line.from), line.from).filter((t) => t.from > tag.to) : tagsIn(doc.sliceString(0, line.to), 0).filter((t) => t.to < tag.from).reverse();
  let depth = 1;
  for (const t of others) {
    depth += t.word === tag.word ? 1 : -1;
    if (depth === 0) return t.name === tag.name ? t : null;
  }
  return null;
}

/** What is typed in the name of one is typed in the other too. */
export const linkedNames = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !(tr.isUserEvent("input") || tr.isUserEvent("delete"))) return tr;
  const changes: { from: number; to: number; insert: string }[] = [];
  tr.changes.iterChanges((from, to, _a, _b, insert) => changes.push({ from, to, insert: insert.toString() }));
  if (changes.length !== 1) return tr;
  const [{ from, to, insert }] = changes;
  if (/[{}\\%\n]/.test(insert)) return tr;
  const { doc } = tr.startState;
  const tag = tagAt(doc, from);
  if (!tag || to > tag.to) return tr;
  const partner = partnerOf(doc, tag);
  if (!partner) return tr;
  const by = partner.from - tag.from;
  return [tr, { changes: { from: from + by, to: to + by, insert } }] satisfies readonly TransactionSpec[];
});
