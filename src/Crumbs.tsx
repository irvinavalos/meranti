import { Fragment } from "react";
import type { Heading } from "./editor/structure";
import { Icon } from "./Icon";
import { tip } from "./shortcuts";

interface Props {
  path: string;
  /** Those the cursor is under, outermost first. */
  headings: readonly Heading[];
  onHeadings: () => void;
  onJump: (line: number) => void;
}

/** Where the cursor is: the file, then its chapter, section and so on. */
export function Crumbs({ path, headings, onHeadings, onJump }: Props) {
  const parts = path.split("/");
  const name = parts.pop()!;
  return (
    <nav className="crumbs" aria-label="Where the cursor is">
      {parts.map((p, i) => (
        <Fragment key={i}><span>{p}</span><Icon name="chevron" size={10} /></Fragment>
      ))}
      <button title={tip("Go to a heading", "goToHeading")} onClick={onHeadings}>{name}</button>
      {headings.map((h) => (
        <Fragment key={h.line}>
          <Icon name="chevron" size={10} />
          <button title={h.title} onClick={() => onJump(h.line)}>{h.title}</button>
        </Fragment>
      ))}
    </nav>
  );
}
