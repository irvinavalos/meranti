import { Fragment, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import type { Entry } from "./api";
import { FileIcon, Icon, Twisty } from "./Icon";
import { MenuList } from "./MenuList";
import { cleanPath, copyName, folderOf, isWithin, joinPath } from "./paths";
import { keyOf, matches } from "./shortcuts";

interface Props {
  entries: Entry[];
  active: string | null;
  dirty: ReadonlySet<string>;
  onOpen: (path: string) => void;
  /** These reject with the reason if it wasn't possible. */
  onCreate: (path: string, folder: boolean) => Promise<void>;
  onRename: (from: string, to: string) => Promise<void>;
  onMove: (path: string, folder: string) => void;
  onDuplicate: (entry: Entry, to: string) => Promise<void>;
  /** Asks for files from elsewhere to put in a folder. */
  onAdd: (folder: string) => void;
  onTrash: (entry: Entry) => void;
  /** What else the menu of an entry offers. */
  more: (entry: Entry) => { label: string; run: () => void }[];
}

/** A name being typed: of something new in `folder`, for `entry`, or for a copy of it that starts out as `copy`. */
type Naming = { folder: string; kind: "file" | "folder" } | { folder: string; entry: Entry; copy?: string };
interface Menu {
  /** Null for the project itself. */
  entry: Entry | null;
  x: number;
  y: number;
}

const indent = (depth: number) => ({ paddingLeft: 10 + depth * 14 });

/** `onDone` gets the row that should have the focus next, if any. */
function NameField({ naming, depth, onDone, onCreate, onRename, onDuplicate }: { naming: Naming; depth: number; onDone: (row?: string) => void } & Pick<Props, "onCreate" | "onRename" | "onDuplicate">) {
  const old = "entry" in naming ? naming.entry.name : "";
  const copy = "entry" in naming ? naming.copy : undefined;
  const [name, setName] = useState(copy ?? old);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current!.focus();
    // The ending usually stays.
    const first = copy ?? old;
    const dot = first.lastIndexOf(".");
    input.current!.setSelectionRange(0, dot > 0 ? dot : first.length);
  }, [copy, old]);

  const cancel = () => onDone("entry" in naming ? naming.entry.path : naming.folder);
  const submit = async () => {
    const wanted = name.trim();
    if (!wanted || wanted === old) return cancel();
    setBusy(true);
    try {
      const path = cleanPath(joinPath(naming.folder, wanted));
      if (!path) throw "That is outside the project.";
      if ("entry" in naming) await (copy ? onDuplicate(naming.entry, path) : onRename(naming.entry.path, path));
      else await onCreate(path, naming.kind === "folder");
      // A new file is open in the editor now.
      onDone("entry" in naming ? (copy && !naming.entry.children ? undefined : path) : naming.kind === "folder" ? path : undefined);
    } catch (e) {
      setError(String(e));
      setBusy(false);
      input.current?.focus();
    }
  };
  const label = "entry" in naming ? (copy ? `Name of the copy of ${old}` : `New name for ${old}`) : naming.kind === "folder" ? "Folder name" : "File name";
  return (
    <li>
      <form className="naming" style={indent(depth)} onSubmit={(e) => (e.preventDefault(), busy || void submit())}>
        <input
          ref={input}
          aria-label={label}
          placeholder={"kind" in naming && naming.kind === "file" ? "chapter.tex" : label}
          value={name}
          readOnly={busy}
          onChange={(e) => (setName(e.target.value), setError(null))}
          onKeyDown={(e) => e.key === "Escape" && cancel()}
          onBlur={() => !busy && !error && onDone()}
        />
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </li>
  );
}

/** How far the pointer goes before a click becomes a drag. */
const SLIP = 6;
/** How long it rests on a closed folder before that opens. */
const OPENS = 600;

/** Dragging an entry to another folder. The page's own way is taken by files from other programs. */
function useDrag(onMove: Props["onMove"], onRest: (folder: string) => void) {
  const [at, setAt] = useState<{ name: string; x: number; y: number } | null>(null);
  /** The folder it would go to; null if it can't go there. */
  const [over, setOver] = useState<string | null>(null);
  const wasDragged = useRef(false);
  const latest = useRef({ onMove, onRest });
  latest.current = { onMove, onRest };
  const stop = useRef(() => {});
  useEffect(() => () => stop.current(), []);

  const start = (down: PointerEvent, { path, name }: Entry) => {
    wasDragged.current = false;
    if (down.button !== 0) return;
    let dragging = false;
    let folder: string | null = null;
    let rest = 0;
    const move = (e: globalThis.PointerEvent) => {
      if (!dragging && Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < SLIP) return;
      dragging = wasDragged.current = true;
      setAt({ name, x: e.clientX, y: e.clientY });
      const under = document.elementFromPoint(e.clientX, e.clientY);
      const to = under?.closest(".tree") ? (under.closest<HTMLElement>("[data-folder]")?.dataset.folder ?? "") : null;
      const next = to === null || to === folderOf(path) || isWithin(to, path) ? null : to;
      if (next === folder) return;
      clearTimeout(rest);
      folder = next;
      setOver(next);
      if (next) rest = window.setTimeout(() => latest.current.onRest(next), OPENS);
    };
    const end = (e?: Event) => {
      clearTimeout(rest);
      removeEventListener("pointermove", move);
      for (const kind of ["pointerup", "pointercancel", "blur"]) removeEventListener(kind, end);
      removeEventListener("keydown", key, true);
      setAt(null);
      setOver(null);
      // After the click that this may be the end of.
      setTimeout(() => (wasDragged.current = false));
      if (dragging && e?.type === "pointerup" && folder !== null) latest.current.onMove(path, folder);
    };
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || !dragging) return;
      e.preventDefault();
      e.stopPropagation();
      end();
    };
    stop.current = end;
    addEventListener("pointermove", move);
    for (const kind of ["pointerup", "pointercancel", "blur"]) addEventListener(kind, end);
    addEventListener("keydown", key, true);
  };
  /** Whether the click that comes now is only the end of a drag. */
  const ended = () => wasDragged.current;
  return { at, over, start, ended };
}

export function FileTree({ entries, active, dirty, onOpen, onCreate, onRename, onDuplicate, onMove, onAdd, onTrash, more }: Props) {
  /** Folders that differ from how they start: open at the top, closed below. */
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  const [naming, setNaming] = useState<Naming | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  /** The entry that is to go to another folder, chosen from a list. */
  const [moving, setMoving] = useState<(Menu & { entry: Entry }) | null>(null);
  const drag = useDrag(onMove, (folder) => isOpen(folder) || toggle(folder));

  /** Row to focus once the list has been drawn, so that the keyboard stays in it. */
  const next = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (next.current) list.current!.querySelector<HTMLElement>(`[data-path="${CSS.escape(next.current)}"]`)?.focus();
    next.current = undefined;
  });
  const list = useRef<HTMLUListElement>(null);

  const isOpen = (path: string) => !path.includes("/") !== toggled.has(path);
  const toggle = (path: string) => {
    const now = new Set(toggled);
    if (!now.delete(path)) now.add(path);
    setToggled(now);
  };
  const folders = (items: Entry[]): string[] => items.flatMap((e) => (e.children ? [e.path, ...folders(e.children)] : []));
  const placesFor = ({ path }: Entry) => ["", ...folders(entries)].filter((f) => f !== folderOf(path) && !isWithin(f, path));
  const add = (folder: string, kind: "file" | "folder") => {
    if (folder && !isOpen(folder)) toggle(folder);
    setNaming({ folder, kind });
  };
  const rename = (entry: Entry) => setNaming({ folder: folderOf(entry.path), entry });

  const duplicate = (entry: Entry, beside: Entry[]) =>
    setNaming({ folder: folderOf(entry.path), entry, copy: copyName(entry.name, new Set(beside.map((e) => e.name))) });

  const openMenu = (e: MouseEvent, entry: Entry | null) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({ entry, x: e.clientX, y: e.clientY });
  };
  const onKey = (e: KeyboardEvent, entry: Entry) => {
    if (matches(e, "rename")) rename(entry);
    else if (matches(e, "trash")) onTrash(entry);
    else if (matches(e, "fileMenu")) {
      const box = e.currentTarget.getBoundingClientRect();
      setMenu({ entry, x: box.left + 24, y: box.bottom });
    } else return;
    e.preventDefault();
  };

  const nameField = (depth: number) => (
    <NameField key="naming" naming={naming!} depth={depth} onDone={(row) => ((next.current = row), setNaming(null))} onCreate={onCreate} onRename={onRename} onDuplicate={onDuplicate} />
  );
  const level = (items: Entry[], folder: string, depth: number) => (
    <>
      {naming && "kind" in naming && naming.folder === folder && nameField(depth)}
      {items.map((entry) => {
        const named = naming && "entry" in naming && naming.entry.path === entry.path ? naming : null;
        if (named && !named.copy) return nameField(depth);
        const open = entry.children !== null && isOpen(entry.path);
        return (
          <Fragment key={entry.path}>
          <li>
            <button
              className={"row" + (entry.path === active ? " active" : "") + (entry.children && drag.over === entry.path ? " drop" : "")}
              data-path={entry.path}
              // Where a file that is dropped here goes.
              data-folder={entry.children ? entry.path : folder}
              style={indent(depth)}
              aria-expanded={entry.children ? open : undefined}
              onPointerDown={(e) => drag.start(e, entry)}
              onClick={() => drag.ended() || (entry.children ? toggle(entry.path) : onOpen(entry.path))}
              onContextMenu={(e) => openMenu(e, entry)}
              onKeyDown={(e) => onKey(e, entry)}
            >
              {entry.children ? <Twisty open={open} /> : <FileIcon name={entry.name} />}
              <span className="name">{entry.name}</span>
              {dirty.has(entry.path) && <span className="dot" title="Unsaved changes" />}
            </button>
            {open && <ul className="nested" style={{ "--guide": `${17 + depth * 14}px` } as CSSProperties}>{level(entry.children!, entry.path, depth + 1)}</ul>}
          </li>
          {named && nameField(depth)}
          </Fragment>
        );
      })}
    </>
  );

  const siblings = (entry: Entry) => folderOf(entry.path).split("/").filter(Boolean).reduce((level, name) => level.find((e) => e.name === name)?.children ?? [], entries);
  const target = menu?.entry ?? null;
  const folder = target ? (target.children ? target.path : folderOf(target.path)) : "";
  return (
    <>
      <div className="bar side-head">
        <strong className="grow">Files</strong>
        <button className="tool" aria-label="New file" title="New file" onClick={() => add("", "file")}><Icon name="newFile" /></button>
        <button className="tool" aria-label="New folder" title="New folder" onClick={() => add("", "folder")}><Icon name="newFolder" /></button>
      </div>
      <ul className={"tree" + (drag.over === "" ? " drop" : "")} ref={list} onContextMenu={(e) => openMenu(e, null)}>
        {level(entries, "", 0)}
      </ul>
      {drag.at && <div className="dragged" style={{ left: drag.at.x + 12, top: drag.at.y + 8 }}>{drag.at.name}</div>}
      {moving && (
        <MenuList
          at={moving}
          note={`Move ${moving.entry.name} to`}
          onClose={(back) => ((next.current = back ? moving.entry.path : undefined), setMoving(null))}
          items={placesFor(moving.entry).map((f) => ({ label: f || "The project's folder", run: () => onMove(moving.entry.path, f) }))}
        />
      )}
      {menu && (
        <MenuList
          at={menu}
          onClose={(back) => ((next.current = back ? menu.entry?.path : undefined), setMenu(null))}
          items={[
            ...(target ? more(target) : []),
            { label: "New file", run: () => add(folder, "file") },
            { label: "New folder", run: () => add(folder, "folder") },
            { label: "Add files from elsewhere…", run: () => onAdd(folder) },
            ...(target
              ? [
                  { label: "Duplicate", run: () => duplicate(target, siblings(target)) },
                  { label: "Rename", key: keyOf("rename"), run: () => rename(target) },
                  ...(placesFor(target).length > 0 ? [{ label: "Move to another folder…", run: () => setMoving({ entry: target, x: menu.x, y: menu.y }) }] : []),
                  { label: "Move to trash", key: keyOf("trash"), run: () => onTrash(target) },
                ]
              : []),
          ]}
        />
      )}
    </>
  );
}
