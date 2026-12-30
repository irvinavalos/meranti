import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { Heading } from "./editor/structure";
import { rankBy } from "./fuzzy";
import { FileIcon, Icon } from "./Icon";
import { Preview } from "./Preview";
import { keyOf, type ShortcutId } from "./shortcuts";

export interface Command {
  label: string;
  /** Its keys are shown with it. */
  id?: ShortcutId;
  /** Shown with a tick. */
  on?: boolean;
  run: () => void;
}

interface Props {
  /** What the field starts with: "" finds files, ">" commands, "@" headings, ":" a line. */
  start: string;
  /** The most recently used first. */
  files: string[];
  commands: Command[];
  /** Of the open file. */
  headings: readonly Heading[];
  /** The open file. */
  file: string | null;
  /** The text of a file, with what isn't saved yet. */
  read: (path: string) => Promise<string>;
  /** Lines in the open file; 0 without one. */
  lines: number;
  onFile: (path: string) => void;
  onLine: (line: number) => void;
  onClose: () => void;
}

interface Row {
  key: string;
  text: string;
  at: number[];
  /** What the preview shows. */
  shows?: { path: string; line?: number };
  indent?: number;
  /** Where `text` stops being a folder. */
  name?: number;
  aside?: ReactNode;
  run: () => void;
}

/** Enough to choose from; more would only be slow to draw. */
const MOST = 100;

/** `text` with the letters that matched marked. */
function Marked({ text, at, from = 0 }: { text: string; at: number[]; from?: number }) {
  const marked = new Set(at);
  return <>{[...text].map((c, i) => (marked.has(i + from) ? <mark key={i}>{c}</mark> : c))}</>;
}

export function Palette({ start, files, commands, headings, file, read, lines, onFile, onLine, onClose }: Props) {
  const [query, setQuery] = useState(start);
  const [chosen, setChosen] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!dialog.current!.open) dialog.current!.showModal();
    // Typing goes on after what it starts with.
    dialog.current!.querySelector("input")!.setSelectionRange(start.length, start.length);
  }, [start]);

  const mode = ">@:".includes(query[0] ?? "x") ? query[0] : "";
  const wanted = query.slice(mode.length);

  const rows = useMemo((): Row[] => {
    if (mode === ">")
      return rankBy(wanted, commands, (c) => c.label).map(({ item, at }) => ({
        key: item.label, text: item.label, at, run: item.run,
        aside: <>{item.on && <Icon name="tick" size={14} />}{item.id && keyOf(item.id) && <kbd>{keyOf(item.id)}</kbd>}</>,
      }));
    if (mode === "@") {
      const top = Math.min(...headings.map((h) => h.level));
      return rankBy(wanted, headings, (h) => h.title).map(({ item, at }) => ({
        key: `${item.line} ${item.title}`, text: item.title, at,
        // Out of order, being inside of something says little.
        indent: wanted.trim() ? 0 : item.level - top,
        aside: <span className="where">{item.line}</span>,
        shows: file ? { path: file, line: item.line } : undefined,
        run: () => onLine(item.line),
      }));
    }
    if (mode === ":") {
      const line = parseInt(wanted, 10);
      return line > 0 && lines > 0 ? [{ key: "line", text: `Go to line ${Math.min(line, lines)}`, at: [], shows: file ? { path: file, line: Math.min(line, lines) } : undefined, run: () => onLine(line) }] : [];
    }
    return rankBy(wanted, files, (f) => f).slice(0, MOST).map(({ item, at }) => ({
      key: item, text: item, at, shows: { path: item }, name: item.lastIndexOf("/") + 1, run: () => onFile(item),
    }));
  }, [commands, file, files, headings, lines, mode, onFile, onLine, wanted]);

  const current = Math.min(chosen, rows.length - 1);
  useEffect(() => {
    list.current?.children[current]?.scrollIntoView({ block: "nearest" });
  }, [current, rows]);

  const shows = rows[current]?.shows;
  const close = () => dialog.current?.close();
  // Closes first, so that what it does can have the focus.
  const run = (row: Row | undefined) => row && (close(), onClose(), row.run());
  const onKey = (e: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[e.key] ?? (e.ctrlKey && { n: 1, p: -1, j: 1, k: -1 }[e.key]);
    if (step) {
      const to = current + step;
      const last = rows.length - 1;
      // One step past an end comes back at the other.
      setChosen(Math.abs(step) === 1 ? (to < 0 ? last : to > last ? 0 : to) : Math.max(0, Math.min(last, to)));
    } else if (e.key === "Enter") run(rows[current]);
    else return;
    e.preventDefault();
  };

  const none =
    mode === ":" ? (lines ? `Type a line from 1 to ${lines}.` : "No file is open.")
    : mode === "@" && !headings.length ? "No headings in this file."
    : "Nothing matches.";
  return (
    <dialog
      ref={dialog}
      className={"palette" + (mode === ">" ? "" : " wide")}
      aria-label="Go to anything"
      onClose={onClose}
      onMouseDown={(e) => e.target === dialog.current && close()}
      onKeyDown={onKey}
    >
      <input
        autoFocus
        role="combobox"
        aria-expanded
        aria-controls="palette-list"
        aria-activedescendant={rows.length ? `palette-${current}` : undefined}
        aria-label="Find a file, or a command, heading or line"
        placeholder="Find a file"
        spellCheck={false}
        value={query}
        onChange={(e) => (setQuery(e.target.value), setChosen(0))}
      />
      <div className="palette-body">
        <ul id="palette-list" role="listbox" ref={list}>
          {rows.map((row, i) => (
            <li
              key={row.key}
              id={`palette-${i}`}
              role="option"
              aria-selected={i === current}
              className="row"
              style={row.indent ? { paddingLeft: 12 + row.indent * 14 } : undefined}
              onMouseMove={() => i !== current && setChosen(i)}
              onClick={() => run(row)}
            >
              {row.name !== undefined && <FileIcon name={row.text} />}
              <span className="grow">
                {row.name === undefined ? <Marked text={row.text} at={row.at} /> : (
                  <>
                    <Marked text={row.text.slice(row.name)} at={row.at} from={row.name} />{" "}
                    <span className="where"><Marked text={row.text.slice(0, row.name).replace(/\/$/, "")} at={row.at} /></span>
                  </>
                )}
              </span>
              {row.aside}
            </li>
          ))}
        </ul>
        {rows.length === 0 && <p className="note">{none}</p>}
        {shows && <Preview {...shows} read={read} />}
      </div>
      <p className="tips">
        {([["", "files"], [">", "commands"], ["@", "headings"], [":", "line"]] as const).map(([sign, what]) => (
          <button key={what} tabIndex={-1} aria-pressed={mode === sign} onMouseDown={(e) => e.preventDefault()} onClick={() => (setQuery(sign), setChosen(0))}>
            {sign && <kbd>{sign}</kbd>} {what}
          </button>
        ))}
      </p>
    </dialog>
  );
}
