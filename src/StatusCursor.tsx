import { cursorPlace, vimStatus } from "./editor/place";

/** Vim's mode, and the keys typed so far of a command. */
export function VimMode() {
  const vim = vimStatus.use();
  const place = cursorPlace.use();
  if (!vim || !place) return null;
  return (
    <>
      <span className={"mode " + vim.mode.split(" ")[0]} role="status" aria-label={`Vim: ${vim.mode}`}>{vim.mode}</span>
      {vim.keys && <span className="keys-typed">{vim.keys}</span>}
    </>
  );
}

export function CursorButton({ onClick }: { onClick: () => void }) {
  const place = cursorPlace.use();
  if (!place) return null;
  return (
    <button title="Line and column. Click to go to a line." onClick={onClick}>
      Ln {place.line}, Col {place.column}
      {place.cursors > 1 && ` · ${place.cursors} cursors`}
      {place.selected > 0 && ` · ${place.selected} selected`}
    </button>
  );
}
