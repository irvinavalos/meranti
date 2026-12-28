import { useEffect, useRef, useState } from "react";
import type { Font } from "./api";

interface Props {
  label: string;
  /** Empty for the theme's own font. */
  value: string;
  fonts: Font[];
  /** Lists fonts with letters of equal width first. */
  mono?: boolean;
  onChange: (name: string) => void;
}

/** A button that opens a searchable list, each font written in itself. */
export function FontPicker({ label, value, fonts, mono = false, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (open) list.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "center" });
  }, [open, fonts]);

  const close = () => {
    setOpen(false);
    setQuery("");
    button.current?.focus();
  };
  const words = query.toLowerCase().split(/\s+/);
  const found = fonts.filter((f) => words.every((w) => f.name.toLowerCase().includes(w)));
  const sorted = mono ? [...found.filter((f) => f.mono), ...found.filter((f) => !f.mono)] : found;
  const option = (name: string, text: string) => (
    <li key={name}>
      <button className="row" aria-pressed={name === value} style={name ? { fontFamily: JSON.stringify(name) } : undefined} onClick={() => (onChange(name), close())}>
        <span className="grow">{text}</span>
      </button>
    </li>
  );
  return (
    <div className="setting font-setting">
      <span className="grow">{label}</span>
      <button ref={button} className="outlined pick" aria-label={`${label}: ${value || "Default"}`} aria-expanded={open} onClick={() => (open ? close() : setOpen(true))}>
        {value || "Default"}
      </button>
      {open && (
        <div
          className="fonts"
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            // Closes the list, not the settings.
            e.preventDefault();
            e.stopPropagation();
            close();
          }}
        >
          <input autoFocus aria-label="Search fonts" placeholder="Search the fonts on this computer" value={query} onChange={(e) => setQuery(e.target.value)} />
          <ul ref={list}>
            {!query && option("", "Default")}
            {sorted.map((f) => option(f.name, f.name))}
            {query && found.length === 0 && <li className="note">No font matches.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
