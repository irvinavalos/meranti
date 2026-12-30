// What references, citations and \input point to: shown on hover, opened with Ctrl+click or F12.
import type { Extension } from "@codemirror/state";
import { EditorView, hoverTooltip } from "@codemirror/view";
import { api, type SourceSpot } from "../api";
import { matches } from "../shortcuts";
import { docText } from "./setup";

/** Commands that point somewhere, with what they point to up to the closing brace. */
const POINTER = /\\(?:[A-Za-z]*(?:ref|cite)[A-Za-z]*\*?|input|include|subfile|bibliography|addbibresource)\s*(?:\[[^\]]*\]\s*)*\{[^{}]*\}/g;

/** The columns of the command around `column` that points somewhere. */
export function pointerAt(line: string, column: number): { from: number; to: number } | null {
  for (const m of line.matchAll(POINTER)) {
    const to = m.index + m[0].length;
    if (m.index <= column && column <= to) return { from: m.index, to };
  }
  return null;
}

const placeOf = (view: EditorView, pos: number) => {
  const line = view.state.doc.lineAt(pos);
  return { line, column: pos - line.from };
};

type OnGo = (to: SourceSpot | null) => void;

/** Looks up what is at `pos`; `onGo` gets null if that points nowhere. */
export function goFrom(view: EditorView, pos: number, file: string | null, onGo: OnGo): boolean {
  if (!file) return false;
  const { line, column } = placeOf(view, pos);
  api.definition(file, docText(view.state), line.number - 1, column).then(onGo, console.error);
  return true;
}

export function links(path: () => string | null, onGo: OnGo): Extension {
  const go = (view: EditorView, pos: number) => goFrom(view, pos, path(), onGo);
  return [
    EditorView.domEventHandlers({
      mousedown(e, view) {
        if (e.button !== 0 || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return false;
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
        const at = pos === null ? null : placeOf(view, pos);
        return !!at && !!pointerAt(at.line.text, at.column) && go(view, pos!);
      },
    }),
    EditorView.domEventHandlers({ keydown: (e, view) => matches(e, "definition") && go(view, view.state.selection.main.head) }),
    hoverTooltip(async (view, pos) => {
      const file = path();
      const { line, column } = placeOf(view, pos);
      const range = pointerAt(line.text, column);
      if (!file || !range) return null;
      const text = await api.hover(file, docText(view.state), line.number - 1, column).catch(() => null);
      if (!text) return null;
      return {
        pos: line.from + range.from,
        end: line.from + range.to,
        above: true,
        create() {
          const dom = document.createElement("div");
          dom.className = "cm-about";
          dom.append(text);
          const tip = dom.appendChild(document.createElement("small"));
          tip.textContent = "Ctrl+click to go there";
          return { dom };
        },
      };
    }, { hoverTime: 400 }),
  ];
}
