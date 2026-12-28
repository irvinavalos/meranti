import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from "react";
import type { Entry } from "./api";
import { Icon, Twisty } from "./Icon";
import { folderOf, joinPath } from "./paths";
import { SideHead } from "./SideHead";
import { SHORTCUTS, matches } from "./shortcuts";

interface Props {
  project: string;
  onOpenFolder: () => void;
  entries: Entry[];
  active: string | null;
  dirty: ReadonlySet<string>;
  onOpen: (path: string) => void;
  /** These two reject with the reason if it wasn't possible. */
  onCreate: (path: string, folder: boolean) => Promise<void>;
  onRename: (from: string, to: string) => Promise<void>;
  onTrash: (entry: Entry) => void;
}

/** A name being typed: of something new in `folder`, or for `entry`. */
type Naming = { folder: string; kind: "file" | "folder" } | { folder: string; entry: Entry };
interface Menu {
  /** Null for the project itself. */
  entry: Entry | null;
  x: number;
  y: number;
}

/** Picks the colour of a file's icon. */
const fileKind = (name: string) =>
  /\.(tex|ltx)$/i.test(name) ? "tex" : /\.(bib|bst)$/i.test(name) ? "bib" : /\.(sty|cls)$/i.test(name) ? "sty" : "";

const indent = (depth: number) => ({ paddingLeft: 10 + depth * 14 });

/** `onDone` gets the row that should have the focus next, if any. */
function NameField({ naming, depth, onDone, onCreate, onRename }: { naming: Naming; depth: number; onDone: (row?: string) => void } & Pick<Props, "onCreate" | "onRename">) {
  const old = "entry" in naming ? naming.entry.name : "";
  const [name, setName] = useState(old);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current!.focus();
    // The ending usually stays.
    const dot = old.lastIndexOf(".");
    input.current!.setSelectionRange(0, dot > 0 ? dot : old.length);
  }, [old]);

  const cancel = () => onDone("entry" in naming ? naming.entry.path : naming.folder);
  const submit = async () => {
    const wanted = name.trim();
    if (!wanted || wanted === old) return cancel();
    setBusy(true);
    try {
      const path = joinPath(naming.folder, wanted);
      if ("entry" in naming) await onRename(naming.entry.path, path);
      else await onCreate(path, naming.kind === "folder");
      // A new file is open in the editor now.
      onDone("entry" in naming || naming.kind === "folder" ? path : undefined);
    } catch (e) {
      setError(String(e));
      setBusy(false);
      input.current?.focus();
    }
  };
  const label = "entry" in naming ? `New name for ${old}` : naming.kind === "folder" ? "Folder name" : "File name";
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

function MenuList({ menu, onClose, items }: { menu: Menu; onClose: (row?: string) => void; items: { label: string; key?: string; run: () => void }[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ left: menu.x, top: menu.y });
  useEffect(() => {
    const box = ref.current!.getBoundingClientRect();
    setAt({ left: Math.min(menu.x, innerWidth - box.width - 4), top: Math.min(menu.y, innerHeight - box.height - 4) });
    ref.current!.querySelector("button")!.focus();
  }, [menu]);
  const onKey = (e: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (e.key === "Escape" || e.key === "Tab") {
      onClose(menu.entry?.path);
    }
    else if (step) {
      const all = [...ref.current!.querySelectorAll("button")];
      all[(all.indexOf(document.activeElement as HTMLButtonElement) + step + all.length) % all.length].focus();
    } else return;
    e.preventDefault();
  };
  return (
    <div
      ref={ref}
      className="menu"
      role="menu"
      style={at}
      onKeyDown={onKey}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && onClose()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map(({ label, key, run }) => (
        // Keeps the focus in the menu, which closes when it leaves.
        <button key={label} role="menuitem" onMouseDown={(e) => e.preventDefault()} onClick={() => (onClose(), run())}>
          <span className="grow">{label}</span>
          {key && <span className="where">{key}</span>}
        </button>
      ))}
    </div>
  );
}

export function FileTree({ project, onOpenFolder, entries, active, dirty, onOpen, onCreate, onRename, onTrash }: Props) {
  /** Folders that differ from how they start: open at the top, closed below. */
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  const [naming, setNaming] = useState<Naming | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);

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
  const add = (folder: string, kind: "file" | "folder") => {
    if (folder && !isOpen(folder)) toggle(folder);
    setNaming({ folder, kind });
  };
  const rename = (entry: Entry) => setNaming({ folder: folderOf(entry.path), entry });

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
    <NameField key="naming" naming={naming!} depth={depth} onDone={(row) => ((next.current = row), setNaming(null))} onCreate={onCreate} onRename={onRename} />
  );
  const level = (items: Entry[], folder: string, depth: number) => (
    <>
      {naming && "kind" in naming && naming.folder === folder && nameField(depth)}
      {items.map((entry) => {
        if (naming && "entry" in naming && naming.entry.path === entry.path) return nameField(depth);
        const open = entry.children !== null && isOpen(entry.path);
        return (
          <li key={entry.path}>
            <button
              className={"row" + (entry.path === active ? " active" : "")}
              data-path={entry.path}
              style={indent(depth)}
              aria-expanded={entry.children ? open : undefined}
              onClick={() => (entry.children ? toggle(entry.path) : onOpen(entry.path))}
              onContextMenu={(e) => openMenu(e, entry)}
              onKeyDown={(e) => onKey(e, entry)}
            >
              {entry.children ? <Twisty open={open} /> : <span className={"file-icon " + fileKind(entry.name)}><Icon name="file" size={14} /></span>}
              <span className="name">{entry.name}</span>
              {dirty.has(entry.path) && <span className="dot" title="Unsaved changes" />}
            </button>
            {open && <ul className="nested" style={{ "--guide": `${17 + depth * 14}px` } as CSSProperties}>{level(entry.children!, entry.path, depth + 1)}</ul>}
          </li>
        );
      })}
    </>
  );

  const target = menu?.entry ?? null;
  const folder = target ? (target.children ? target.path : folderOf(target.path)) : "";
  return (
    <>
      <SideHead name={project} onOpen={onOpenFolder}>
        <button className="tool" aria-label="New file" title="New file" onClick={() => add("", "file")}><Icon name="newFile" /></button>
        <button className="tool" aria-label="New folder" title="New folder" onClick={() => add("", "folder")}><Icon name="newFolder" /></button>
      </SideHead>
      <ul className="tree" ref={list} onContextMenu={(e) => openMenu(e, null)}>
        {level(entries, "", 0)}
      </ul>
      {menu && (
        <MenuList
          menu={menu}
          onClose={(row) => ((next.current = row), setMenu(null))}
          items={[
            { label: "New file", run: () => add(folder, "file") },
            { label: "New folder", run: () => add(folder, "folder") },
            ...(target
              ? [
                  { label: "Rename", key: SHORTCUTS.rename.keys[0], run: () => rename(target) },
                  { label: "Move to trash", key: SHORTCUTS.trash.keys[0], run: () => onTrash(target) },
                ]
              : []),
          ]}
        />
      )}
    </>
  );
}
