import { useEffect, useRef, useState, type KeyboardEvent } from "react";

export interface MenuItem {
  label: string;
  key?: string;
  /** Starts a new group. */
  apart?: boolean;
  run: () => void;
}

interface Props {
  /** Where on the screen; a new object each time it opens. */
  at: { x: number; y: number };
  /** Text above the items. */
  note?: string;
  items: MenuItem[];
  /** With `back` if the user went back by the keyboard, without choosing. */
  onClose: (back: boolean) => void;
}

/** A menu at the pointer or a row, which closes when the focus leaves it. */
export function MenuList({ at: place, note, items, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ left: place.x, top: place.y });
  useEffect(() => {
    const box = ref.current!.getBoundingClientRect();
    setAt({ left: Math.min(place.x, innerWidth - box.width - 4), top: Math.min(place.y, innerHeight - box.height - 4) });
    ref.current!.querySelector("button")?.focus();
  }, [place, items.length]);
  const onKey = (e: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (e.key === "Escape" || e.key === "Tab") onClose(true);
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
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && onClose(false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {note && <p className="note">{note}</p>}
      {items.map(({ label, key, apart, run }) => (
        // Keeps the focus in the menu, which closes when it leaves.
        <button key={label} role="menuitem" className={apart ? "apart" : undefined} onMouseDown={(e) => e.preventDefault()} onClick={() => (onClose(false), run())}>
          <span className="grow">{label}</span>
          {key && <span className="where">{key}</span>}
        </button>
      ))}
    </div>
  );
}
