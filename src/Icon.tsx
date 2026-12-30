// Line icons on a 16 by 16 grid, in the colour of the text around them.
const PATHS = {
  files: "M9.5 1.5h-5a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1v-9zM9.5 1.5v3h3M6 8h4M6 11h4",
  branch: "M4.5 5.5v5M4.5 5.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM4.5 14.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM11.5 5.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM11.5 5.5c0 3-3 3-7 5",
  settings: "M2 4.5h6M12 4.5h2M2 11.5h2M8 11.5h6M10 6.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 13.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  keyboard: "M2.5 3.5h11a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1zM4 6.5h.01M6.7 6.5h.01M9.3 6.5h.01M12 6.5h.01M5 9.5h6",
  folder: "M1.5 12.5v-9a1 1 0 0 1 1-1h3.2l1.6 2h6.2a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z",
  file: "M9.5 1.5h-5a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1v-9zM9.5 1.5v3h3",
  newFile: "M12.5 7V4.5l-3-3h-5a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1H7M9.5 1.5v3h3M11.5 9.5v5M9 12h5",
  newFolder: "M7.5 13.5h-5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h3.2l1.6 2h6.2a1 1 0 0 1 1 1V8M12 9.5v5M9.5 12h5",
  tick: "M3 8.5l3.5 3.5 6.5-7.5",
  search: "M7 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM10.6 10.6L14 14",
  chevron: "M6 4l4 4-4 4",
  close: "M4 4l8 8M12 4l-8 8",
  play: "M4.5 2.5l8 5.5-8 5.5z",
  stop: "M4 4h8v8H4z",
  error: "M8 14.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4",
  warning: "M8 2l6.5 11.5h-13zM8 6.5v3.2M8 11.6v.01",
  info: "M8 14.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM8 7.5v3.5M8 5v.01",
  fetch: "M13.5 2.5v3.5H10M2.5 13.5V10H6M13.2 6A5.6 5.6 0 0 0 3.3 4.9M2.8 10a5.6 5.6 0 0 0 9.9 1.1",
  down: "M8 2.5v11M3.5 9L8 13.5 12.5 9",
  up: "M8 13.5v-11M3.5 7L8 2.5 12.5 7",
  save: "M8 2v8M4.5 6.5L8 10l3.5-3.5M2.5 10.5v2a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-2",
  outside: "M9.5 2.5h4v4M13.5 2.5L7.5 8.5M12.5 9.5v3a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1h3",
  locate: "M8 12.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM8 1.5v3.5M8 11v3.5M1.5 8H5M11 8h3.5",
  preview: "M2.5 2.5h11a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zM9 2.5v11",
  sidebar: "M2.5 2.5h11a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zM6 2.5v11",
  command: "M3 4.5l3.5 3.5L3 11.5M8 12h5",
  moon: "M13.5 9.6A5.8 5.8 0 0 1 6.4 2.5a5.8 5.8 0 1 0 7.1 7.1z",
  undo: "M5.5 2.5L2.5 5.5l3 3M2.5 5.5h7a4 4 0 0 1 0 8H6",
  minus: "M3.5 8h9",
  plus: "M3.5 8h9M8 3.5v9",
} as const;

export type IconName = keyof typeof PATHS;

/** Decoration only: its button needs a text or an `aria-label`. */
export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg className={"icon icon-" + name} width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Points right when closed and down when open. */
export function Twisty({ open }: { open: boolean }) {
  return <span className={"twisty" + (open ? " open" : "")}><Icon name="chevron" size={12} /></span>;
}

/** Picks the colour of a file's icon. */
const fileKind = (name: string) =>
  /\.(tex|ltx)$/i.test(name) ? "tex" : /\.(bib|bst)$/i.test(name) ? "bib" : /\.(sty|cls)$/i.test(name) ? "sty" : "";

export function FileIcon({ name }: { name: string }) {
  return <span className={"file-icon " + fileKind(name)}><Icon name="file" size={14} /></span>;
}
