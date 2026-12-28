import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { api, type FileHits, type Hit, type SearchQuery } from "./api";
import { Twisty } from "./Icon";
import { isBoolean, usePref } from "./prefs";

/** Asked to search; a new object each time. */
export interface SearchFor {
  /** Empty to keep what was searched last. */
  text: string;
}

interface Props {
  /** Stays mounted while hidden, so the results survive. */
  hidden: boolean;
  wanted: SearchFor | null;
  /** Changes whenever files on disk did. */
  version: unknown;
  /** Text of files with unsaved changes. */
  edited: () => Record<string, string>;
  onOpen: (path: string, hit: Hit) => void;
}

const DELAY = 150;

const OPTIONS = [
  { key: "matchCase", sign: "Aa", label: "Match upper and lower case" },
  { key: "wholeWord", sign: "ab", label: "Whole words only" },
  { key: "regex", sign: ".*", label: "Regular expression" },
] as const;

export function SearchPanel({ hidden, wanted, version, edited, onOpen }: Props) {
  const [text, setText] = useState("");
  const [matchCase, setMatchCase] = usePref("search.case", false, isBoolean);
  const [wholeWord, setWholeWord] = usePref("search.word", false, isBoolean);
  const [regex, setRegex] = usePref("search.regex", false, isBoolean);
  const [files, setFiles] = useState<FileHits[]>([]);
  const [more, setMore] = useState(false);
  /** The text that the results are for; null before the first ones. */
  const [found, setFound] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [last, setLast] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLElement>(null);
  const getEdited = useRef(edited);
  getEdited.current = edited;

  useEffect(() => {
    if (!wanted) return;
    if (wanted.text) setText(wanted.text);
    // After it is no longer hidden, and shows the new text.
    const timer = setTimeout(() => field.current?.select());
    return () => clearTimeout(timer);
  }, [wanted]);

  useEffect(() => {
    if (hidden) return;
    let current = true;
    const query: SearchQuery = { text, matchCase, wholeWord, regex };
    const timer = setTimeout(
      () =>
        api.search(query, text ? getEdited.current() : {}).then(
          (r) => {
            if (!current) return;
            setFiles(r.files);
            setMore(r.more);
            setFound(text);
            setError(null);
          },
          (e) => current && setError(String(e)),
        ),
      DELAY,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [hidden, matchCase, regex, text, version, wholeWord]);

  const state = { matchCase: [matchCase, setMatchCase], wholeWord: [wholeWord, setWholeWord], regex: [regex, setRegex] } as const;
  const toggle = (path: string) => {
    const next = new Set(closed);
    if (!next.delete(path)) next.add(path);
    setClosed(next);
  };
  const onKey = (e: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    const stops = [field.current!, ...panel.current!.querySelectorAll<HTMLElement>(".row")];
    stops[stops.indexOf(document.activeElement as HTMLElement) + step]?.focus();
    e.preventDefault();
  };

  const count = files.reduce((n, f) => n + f.hits.length, 0);
  const summary = error ?? (!text || found === null ? null
    : count === 0 ? "Nothing found."
    : `${more ? "The first " : ""}${count} result${count === 1 ? "" : "s"} in ${files.length} file${files.length === 1 ? "" : "s"}`);

  return (
    <section className="search" hidden={hidden} aria-label="Search" ref={panel} onKeyDown={onKey}>
      <div className="search-field">
        <input
          ref={field}
          aria-label="Search in all files"
          placeholder="Search in all files"
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {OPTIONS.map(({ key, sign, label }) => (
          <button key={key} aria-label={label} title={label} aria-pressed={state[key][0]} onClick={() => state[key][1](!state[key][0])}>
            {sign}
          </button>
        ))}
      </div>
      {summary && <p className={"note" + (error ? " error" : "")} role="status">{summary}</p>}
      {text && (
        <ul className="hits">
          {files.map(({ path, hits }) => {
            const open = !closed.has(path);
            const name = path.slice(path.lastIndexOf("/") + 1);
            const folder = path.slice(0, -name.length - 1);
            return (
              <li key={path}>
                <button className="row" aria-expanded={open} title={path} onClick={() => toggle(path)}>
                  <Twisty open={open} />
                  <span className="grow">{name} <span className="where">{folder}</span></span>
                  <span className="where">{hits.length}</span>
                </button>
                {open && (
                  <ul>
                    {hits.map((hit) => {
                      const id = `${path} ${hit.line} ${hit.column}`;
                      return (
                        <li key={id}>
                          <button className={"row hit" + (id === last ? " active" : "")} title={`Line ${hit.line}`} onClick={() => (setLast(id), onOpen(path, hit))}>
                            <span className="grow">{hit.before}<mark>{hit.text}</mark>{hit.after}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
