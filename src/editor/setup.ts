import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyField, historyKeymap, indentWithTab } from "@codemirror/commands";
import {
  HighlightStyle,
  bracketMatching,
  codeFolding,
  foldGutter,
  foldKeymap,
  foldService,
  indentOnInput,
  syntaxHighlighting,
} from "@codemirror/language";
import { lintGutter } from "@codemirror/lint";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, Prec, type Extension } from "@codemirror/state";
import {
  EditorView,
  drawSelection,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  rectangularSelection,
} from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { completeFrom } from "./complete";
import { editorKeys, others } from "./keys";
import { latex, latexTags } from "./latex";
import { nextItem } from "./lists";
import { suggests, userOptions } from "./options";
import { scriptLanguage } from "./scriptLanguage";
import { expandSnippet } from "./snippets";
import { structureOf } from "./structure";
import { vimKeys } from "./vim";

const colours = EditorView.theme({
  "&.cm-focused": { outline: "none" },
  "&": { height: "100%", color: "var(--text)", backgroundColor: "var(--bg)" },
  ".cm-scroller": { fontFamily: "var(--mono)", fontSize: "var(--editor-size)", lineHeight: "var(--editor-leading)", fontVariantLigatures: "var(--editor-ligatures)", letterSpacing: "0" },
  ".cm-content": { caretColor: "var(--accent)", padding: "12px 8px 12px 0" },
  ".cm-line": { padding: "0 12px 0 4px" },
  ".cm-cursor": { borderLeftColor: "var(--accent)", borderLeftWidth: "2px" },
  ".cm-gutters": { backgroundColor: "var(--bg)", color: "var(--faint)", border: "none", paddingLeft: "6px" },
  // One rounded bar, from the first gutter to the end of the line.
  ".cm-activeLine": { backgroundColor: "var(--line)", borderRadius: "0 var(--r-s) var(--r-s) 0" },
  ".cm-gutter:first-child .cm-activeLineGutter": { borderRadius: "var(--r-s) 0 0 var(--r-s)" },
  ".cm-activeLineGutter": { backgroundColor: "var(--line)", color: "var(--text)" },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 6px 0 4px" },
  ".cm-foldGutter": { width: "16px" },
  ".cm-foldGutter .cm-gutterElement": { display: "grid", placeItems: "center", cursor: "pointer" },
  // An arrow shows for a folded part, and for the rest once the pointer is over the gutter.
  ".cm-fold": { width: "6px", height: "6px", borderRight: "1.5px solid", borderBottom: "1.5px solid", transform: "translateY(-2px) rotate(45deg)", opacity: "0", transition: "opacity 0.12s" },
  ".cm-gutters:hover .cm-fold, .cm-fold-closed": { opacity: "1" },
  ".cm-fold-closed": { transform: "translateX(-1px) rotate(-45deg)", color: "var(--accent)" },
  ".cm-foldPlaceholder": { margin: "0 6px", padding: "0 6px", color: "var(--faint)", backgroundColor: "var(--hover)", border: "none", borderRadius: "var(--r-s)", fontFamily: "var(--sans)", fontSize: "0.85em" },
  ".cm-changes": { width: "8px" },
  ".cm-changes .cm-change": { cursor: "pointer", boxShadow: "inset 3px 0 var(--mark)" },
  ".cm-changes .cm-change:hover": { boxShadow: "inset 5px 0 var(--mark)" },
  ".cm-change-added": { "--mark": "var(--syn-arg)" },
  ".cm-change-changed": { "--mark": "var(--syn-command)" },
  ".cm-changes .cm-change-removed": { boxShadow: "inset 0 2px var(--error)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground": {
    backgroundColor: "var(--selection)",
  },
  ".cm-selectionMatch": { backgroundColor: "color-mix(in srgb, var(--accent) 16%, transparent)", borderRadius: "3px" },
  ".cm-searchMatch": { backgroundColor: "color-mix(in srgb, var(--syn-math) 26%, transparent)", borderRadius: "3px" },
  ".cm-searchMatch-selected": { backgroundColor: "color-mix(in srgb, var(--syn-math) 55%, transparent)" },
  "&.cm-focused .cm-matchingBracket": { backgroundColor: "var(--active)", borderRadius: "3px" },
  "&.cm-focused .cm-nonmatchingBracket": { backgroundColor: "var(--diff-old)", borderRadius: "3px" },
  // Replace the lint package's fixed-colour images with theme colours.
  ".cm-lintRange": { backgroundImage: "none", textDecoration: "underline wavy 1px", textUnderlineOffset: "3px" },
  ".cm-lintRange-error": { textDecorationColor: "var(--error)" },
  ".cm-lintRange-warning": { textDecorationColor: "var(--syn-math)" },
  ".cm-lintRange-active": { backgroundColor: "var(--selection)" },
  ".cm-lintPoint:after": { borderBottomColor: "var(--error)" },
  ".cm-lintPoint-warning:after": { borderBottomColor: "var(--syn-math)" },
  ".cm-missing": { textDecoration: "underline wavy 1px var(--syn-math)", textUnderlineOffset: "3px" },
  ".cm-unused": { opacity: "0.55" },
  ".cm-misspelled": { textDecoration: "underline wavy 1px var(--syn-command)", textUnderlineOffset: "3px" },
  ".cm-highlightSpace": { backgroundImage: "radial-gradient(circle at 50% 55%, var(--faint) 10%, transparent 14%)" },
  ".cm-highlightTab": { backgroundImage: "linear-gradient(var(--faint), var(--faint))", backgroundSize: "calc(100% - 6px) 1px", backgroundPosition: "3px 55%", backgroundRepeat: "no-repeat" },
  ".cm-trailingSpace": { backgroundColor: "color-mix(in srgb, var(--error) 28%, transparent)", borderRadius: "2px" },
  ".cm-gutter-lint": { width: "12px" },
  ".cm-gutter-lint .cm-gutterElement": { display: "flex", alignItems: "center", padding: "0 0 0 4px" },
  ".cm-lint-marker": { width: "8px", height: "8px", borderRadius: "50%", content: "none" },
  ".cm-lint-marker-error": { backgroundColor: "var(--error)" },
  ".cm-lint-marker-warning": { backgroundColor: "var(--syn-math)" },
  ".cm-diagnostic": { font: "13px/1.5 var(--sans)", padding: "6px 12px" },
  ".cm-diagnostic-error": { borderLeftColor: "var(--error)" },
  ".cm-diagnostic-warning": { borderLeftColor: "var(--syn-math)" },
  ".cm-panels": { backgroundColor: "var(--panel)", color: "var(--text)" },
  ".cm-panels-bottom": { borderTop: "1px solid var(--border)" },
  // !important, as the Vim package colours its cursor with fixed colours the same way.
  "&.cm-focused .cm-fat-cursor": { background: "var(--accent) !important", color: "var(--on-accent) !important" },
  "&:not(.cm-focused) .cm-fat-cursor": { background: "none !important", outline: "1px solid var(--accent) !important", color: "transparent !important" },
  ".cm-vim-panel": { minHeight: "28px", padding: "4px 16px", fontFamily: "var(--mono)", fontSize: "12px", color: "var(--faint)" },
  ".cm-vim-panel input": { padding: "0", border: "0", outline: "none !important", font: "inherit", color: "var(--text)", background: "none" },
  ".cm-panel.cm-search": { padding: "8px 28px 8px 10px", fontSize: "13px" },
  ".cm-panel.cm-search input, .cm-panel.cm-search button, .cm-panel.cm-search label": { fontSize: "12px", accentColor: "var(--accent)" },
  ".cm-textfield:focus-visible, .cm-button:focus-visible": { outline: "2px solid var(--accent)", outlineOffset: "-1px" },
  ".cm-textfield": { backgroundColor: "var(--bg)", border: "1px solid var(--border)", borderRadius: "var(--r-m)", padding: "4px 10px" },
  ".cm-button": { backgroundImage: "none", backgroundColor: "transparent", border: "1px solid var(--border)", borderRadius: "var(--r-s)", padding: "4px 10px" },
  ".cm-button::first-letter": { textTransform: "uppercase" },
  ".cm-panel.cm-search label": { display: "inline-block" },
  ".cm-button:hover": { backgroundColor: "var(--hover)" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul": { fontFamily: "var(--mono)", fontSize: "13px", padding: "4px" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li": { display: "flex", padding: "4px 10px", borderRadius: "var(--r-s)" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "var(--selection)",
    color: "var(--text)",
  },
  ".cm-completionDetail": {
    marginLeft: "auto",
    paddingLeft: "2em",
    maxWidth: "36ch",
    overflow: "hidden",
    textOverflow: "ellipsis",
    fontStyle: "normal",
    color: "var(--faint)",
  },
  ".cm-tooltip.cm-formula": { maxWidth: "min(720px, 80vw)", maxHeight: "40vh", overflow: "auto", padding: "8px 14px", fontSize: "calc(var(--editor-size) * 1.05)" },
  ".cm-formula.old": { opacity: "0.55" },
  ".cm-formula .katex-display": { margin: "4px 0" },
  ".cm-about": { maxWidth: "460px", padding: "8px 12px", font: "13px/1.5 var(--sans)" },
  ".cm-about small": { display: "block", marginTop: "2px", color: "var(--faint)", fontSize: "11px" },
  ".cm-tooltip": {
    backgroundColor: "var(--panel)",
    color: "var(--text)",
    border: "1px solid var(--border)",
    borderRadius: "calc(var(--r-l) * 0.8)",
    boxShadow: "var(--shadow)",
  },
});

const sizeMark = new Compartment();
const theme: Extension = [colours, sizeMark.of([])];

/** Call after changing the size, spacing or font of the text. A change of theme is what makes CodeMirror measure its lines again. */
export function remeasureEditors() {
  for (const dom of document.querySelectorAll<HTMLElement>(".cm-editor")) {
    EditorView.findFromDOM(dom)?.dispatch({ effects: sizeMark.reconfigure(EditorView.theme({})) });
  }
}

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.tagName], color: "var(--syn-command)" },
  { tag: [t.atom, t.string], color: "var(--syn-arg)" },
  { tag: [t.number, t.special(t.variableName), latexTags.maths], color: "var(--syn-math)" },
  { tag: latexTags.structure, color: "var(--syn-style)" },
  { tag: latexTags.heading, color: "var(--strong)", fontWeight: "700" },
  { tag: latexTags.environment, color: "var(--syn-env)" },
  { tag: latexTags.reference, color: "var(--syn-arg)" },
  { tag: t.comment, color: "var(--faint)", fontStyle: "italic" },
  { tag: t.invalid, color: "var(--error)" },
]);

/** The line separator a file already uses, so saving doesn't rewrite every line. */
export function lineSeparatorOf(text: string): "\r\n" | "\n" {
  return text.includes("\r\n") ? "\r\n" : "\n";
}

/** Document text exactly as it should be written to disk. */
export function docText(state: EditorState): string {
  return state.sliceDoc();
}

/** Sections and environments fold; the first line stays visible, and an environment's last. */
const folding: Extension = [
  foldService.of((state, from) => {
    const line = state.doc.lineAt(from);
    const last = structureOf(state.doc).folds.get(line.number);
    return last ? { from: line.to, to: state.doc.line(last).to } : null;
  }),
  codeFolding({
    preparePlaceholder: (state, { from, to }) => state.doc.lineAt(to).number - state.doc.lineAt(from).number,
    placeholderDOM(_, onclick, lines: number) {
      const el = document.createElement("span");
      el.className = "cm-foldPlaceholder";
      el.textContent = `${lines} line${lines === 1 ? "" : "s"}`;
      el.title = "Unfold";
      el.onclick = onclick;
      return el;
    },
  }),
  foldGutter({
    markerDOM(open) {
      const el = document.createElement("span");
      el.className = "cm-fold" + (open ? "" : " cm-fold-closed");
      el.title = open ? "Fold" : "Unfold";
      return el;
    },
  }),
];

/** Several cursors: Alt+click adds one, Shift+Alt+drag selects a block. Ctrl+click is for jumping. */
const manyCursors: Extension = [
  EditorState.allowMultipleSelections.of(true),
  EditorView.clickAddsSelectionRange.of((e) => e.altKey && !e.shiftKey),
  rectangularSelection({ eventFilter: (e) => e.altKey && e.shiftKey && e.button === 0 }),
];

const isTexFile = (path: string) => /\.(tex|sty|cls|ltx|bib)$/i.test(path);

/** Looks like the editor, for text that is only read. */
export function readOnlySetup(path: string): Extension {
  return [
    editorKeys,
    // Lines end at \n alone, so a \r stays part of its line and offsets match the file.
    EditorState.lineSeparator.of("\n"),
    EditorState.readOnly.of(true),
    lineNumbers(),
    drawSelection(),
    EditorView.lineWrapping,
    isTexFile(path) ? latex : scriptLanguage(path),
    syntaxHighlighting(highlight),
    keymap.of(others(defaultKeymap, searchKeymap)),
    theme,
  ];
}

/** For the result of a merge: editable, but not (yet) the file on disk. */
export function mergeSetup(path: string): Extension {
  return [
    editorKeys,
    EditorState.lineSeparator.of("\n"),
    lineNumbers(),
    history(),
    drawSelection(),
    indentOnInput(),
    bracketMatching(),
    closeBrackets(),
    EditorView.lineWrapping,
    isTexFile(path) ? latex : scriptLanguage(path),
    syntaxHighlighting(highlight),
    keymap.of([...closeBracketsKeymap, ...others(defaultKeymap, searchKeymap, historyKeymap), indentWithTab]),
    theme,
  ];
}

/** `from` is the state of the same text under an earlier name, to keep its cursor and undo steps. */
export function createEditorState(path: string, text: string, extra: Extension, from?: EditorState): EditorState {
  const isTex = isTexFile(path);
  const complete = completeFrom(path);
  const config = {
    extensions: [
      vimKeys(),
      editorKeys,
      // Before the Tab that goes to the next place of a snippet.
      isTex ? Prec.highest(keymap.of([{ key: "Tab", run: expandSnippet }])) : [],
      EditorState.lineSeparator.of(lineSeparatorOf(text)),
      lintGutter(),
      // Before the user's options, for its own indentation.
      isTex ? [] : scriptLanguage(path),
      userOptions(),
      isTex ? folding : [],
      manyCursors,
      highlightActiveLineGutter(),
      history(),
      indentOnInput(),
      bracketMatching(),
      autocompletion({ override: isTex ? [(context) => (context.explicit || suggests() ? complete(context) : null)] : [], icons: false }),
      highlightSelectionMatches(),
      isTex ? latex : [],
      syntaxHighlighting(highlight),
      keymap.of([
        ...(isTex ? [{ key: "Enter", run: nextItem }] : []),
        ...others(defaultKeymap, searchKeymap, historyKeymap, foldKeymap, completionKeymap),
        indentWithTab,
      ]),
      theme,
      extra,
    ],
  };
  const kept = { history: historyField };
  return from
    ? EditorState.fromJSON(from.toJSON(kept), config, kept)
    : EditorState.create({ doc: text, ...config });
}
