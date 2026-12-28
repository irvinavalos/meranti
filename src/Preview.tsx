import { EditorState } from "@codemirror/state";
import { EditorView, highlightActiveLine } from "@codemirror/view";
import { useEffect, useRef, useState } from "react";
import { readOnlySetup } from "./editor/setup";
import { IS_PICTURE, Picture } from "./Picture";

/** So that holding an arrow key doesn't read every file it passes. */
const DELAY = 60;
/** Characters. More is only slow, and nobody reads on in here. */
const MOST = 200_000;

interface Props {
  path: string;
  /** Shown in the middle and marked; without one, the start of the file. */
  line?: number;
  read: (path: string) => Promise<string>;
}

/** A look at a file, for choosing it. Keeps showing the last one until the next is there. */
export function Preview({ path, line, read }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const isPicture = IS_PICTURE.test(path);
  const view = useRef<EditorView | null>(null);
  const latest = useRef(read);
  latest.current = read;

  useEffect(() => {
    if (isPicture) return;
    let gone = false;
    const timer = setTimeout(async () => {
      let text: string | null = null;
      try {
        if (!/\.pdf$/i.test(path)) text = await latest.current(path);
      } catch {
        // Said below; opening the file gives the reason.
      }
      if (gone) return;
      setFailed(text === null);
      if (text === null) return;
      const extensions = [readOnlySetup(path), EditorView.editable.of(false), line ? highlightActiveLine() : []];
      // A heading may be far into a long file, so those come whole.
      let state = EditorState.create({ doc: line ? text : text.slice(0, MOST), extensions });
      let scrollTo;
      if (line) {
        const at = state.doc.line(Math.max(1, Math.min(line, state.doc.lines))).from;
        state = state.update({ selection: { anchor: at } }).state;
        scrollTo = EditorView.scrollIntoView(at, { y: "center" });
      }
      view.current?.destroy();
      view.current = new EditorView({ parent: host.current!, state, scrollTo });
    }, DELAY);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [path, line]);
  useEffect(() => () => view.current?.destroy(), []);

  return (
    <div className="preview" aria-hidden="true">
      {isPicture && <Picture path={path} small />}
      {failed && !isPicture && <p className="empty">No preview of this file.</p>}
      <div ref={host} hidden={failed || isPicture} />
    </div>
  );
}
