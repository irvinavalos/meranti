import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { api, type FileChange, type FileHits, type Hit, type SearchQuery } from "./api";
import { Icon, Twisty } from "./Icon";
import { isBoolean, usePref } from "./prefs";
import { tip } from "./shortcuts";

/** Asked to search; a new object each time. */
export interface SearchFor {
  /** Empty to keep what was searched last. */
  text: string;
  /** Also show the field for replacing. */
  replace?: boolean;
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
  /** Resolves once the files have changed. */
  onReplace: (changes: FileChange[]) => Promise<void>;
}

const DELAY = 150;

const OPTIONS = [
  { key: "matchCase", sign: "Aa", label: "Match upper and lower case" },
  { key: "wholeWord", sign: "ab", label: "Whole words only" },
  { key: "regex", sign: ".*", label: "Regular expression" },
] as const;

export function SearchPanel({ hidden, wanted, version, edited, onOpen, onReplace }: Props) {
  const [text, setText] = useState("");
  const [matchCase, setMatchCase] = usePref("search.case", false, isBoolean);
  const [wholeWord, setWholeWord] = usePref("search.word", false, isBoolean);
  const [regex, setRegex] = usePref("search.regex", false, isBoolean);
  const [replacing, setReplacing] = usePref("search.replacing", false, isBoolean);
  const [replacement, setReplacement] = useState("");
  /** Matches to leave alone. */
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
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
    if (wanted.replace) setReplacing(true);
    // After it is no longer hidden, and shows the new text.
    const timer = setTimeout(() => field.current?.select());
    return () => clearTimeout(timer);
  }, [wanted]);

  useEffect(() => {
    if (hidden) return;
    let current = true;
    const query: SearchQuery = { text, matchCase, wholeWord, regex, replacement: replacing ? replacement : null };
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
  }, [hidden, matchCase, regex, replacement, replacing, text, version, wholeWord]);
  useEffect(() => setSkipped(new Set()), [matchCase, regex, text, wholeWord]);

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

  const idOf = (path: string, hit: Hit) => `${hit.line} ${hit.column} ${path}`;
  const replaceAll = async () => {
    const skip = files.flatMap(({ path, hits }) => hits.filter((h) => skipped.has(idOf(path, h))).map(({ line, column }) => ({ path, line, column })));
    try {
      await onReplace(await api.replaceAll({ text, matchCase, wholeWord, regex, replacement }, skip, getEdited.current()));
    } catch (e) {
      setError(String(e));
    }
  };

  const count = files.reduce((n, f) => n + f.hits.length, 0);
  const chosen = files.reduce((n, f) => n + f.hits.filter((h) => !skipped.has(idOf(f.path, h))).length, 0);
  const summary = error ?? (!text || found === null ? null
    : count === 0 ? "Nothing found."
    : `${more ? "The first " : ""}${count} result${count === 1 ? "" : "s"} in ${files.length} file${files.length === 1 ? "" : "s"}`);

  return (
    <section className="search" hidden={hidden} aria-label="Search" ref={panel} onKeyDown={onKey}>
      <div className="search-field">
        <button className="tool more" aria-label="Replace" title={tip("Replace in all files", "replaceAll")} aria-expanded={replacing} onClick={() => setReplacing(!replacing)}>
          <Twisty open={replacing} />
        </button>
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
      {replacing && (
        <div className="replace-field">
          <input
            aria-label="Replace with"
            placeholder={regex ? "Replace with ($1 for the first group)" : "Replace with"}
            spellCheck={false}
            value={replacement}
            onChange={(e) => setReplacement(e.target.value)}
          />
          <button className="outlined" disabled={chosen === 0 || more || found !== text} title={more ? "Too many matches to look through; search for something more exact" : undefined} onClick={() => void replaceAll()}>
            Replace {chosen}
          </button>
        </div>
      )}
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
                      const id = idOf(path, hit);
                      const off = replacing && skipped.has(id);
                      return (
                        <li key={id} className={replacing ? "replacing" : undefined}>
                          <button className={"row hit" + (id === last ? " active" : "")} title={`Line ${hit.line}`} onClick={() => (setLast(id), onOpen(path, hit))}>
                            <span className="grow">
                              {hit.before}
                              {replacing && !off ? <><del>{hit.text}</del><ins>{hit.new}</ins></> : <mark>{hit.text}</mark>}
                              {hit.after}
                            </span>
                          </button>
                          {replacing && (
                            <button
                              className="tool"
                              aria-label={off ? "Replace this one after all" : "Leave this one alone"}
                              title={off ? "Replace this one after all" : "Leave this one alone"}
                              onClick={() => {
                                const next = new Set(skipped);
                                if (!next.delete(id)) next.add(id);
                                setSkipped(next);
                              }}
                            >
                              <Icon name={off ? "undo" : "close"} size={11} />
                            </button>
                          )}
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
