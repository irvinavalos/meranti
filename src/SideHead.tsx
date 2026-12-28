import type { ReactNode } from "react";
import { Icon } from "./Icon";
import { tip } from "./shortcuts";

/** The top of the side panel: the project, and buttons for what is below. */
export function SideHead({ name, onOpen, children }: { name: string; onOpen: () => void; children?: ReactNode }) {
  return (
    <div className="bar side-head">
      <strong className="grow" title={name}>{name}</strong>
      {children}
      <button className="tool" aria-label="Open a folder" title={tip("Open a folder", "open")} onClick={onOpen}>
        <Icon name="folder" />
      </button>
    </div>
  );
}
