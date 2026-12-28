import { useEffect, useRef, type ReactNode } from "react";
import { Icon } from "./Icon";

interface Props {
  title: string;
  onClose: () => void;
  children: ReactNode;
}

/** A panel over the app that the user asked for. Escape or a click beside it closes it. */
export function Dialog({ title, onClose, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current!.open) ref.current!.showModal();
    // Opening moves the focus to the first button.
    ref.current!.querySelector<HTMLElement>("[data-focus]")?.focus();
  }, []);
  const close = () => ref.current?.close();
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      onMouseDown={(e) => e.target === ref.current && close()}
      // The browser does this too, but not from every kind of field.
      onKeyDown={(e) => e.key === "Escape" && close()}
    >
      <div className="dialog">
        <div className="bar">
          <strong className="grow">{title}</strong>
          <button className="tool" aria-label={`Close ${title.toLowerCase()}`} onClick={close}><Icon name="close" size={14} /></button>
        </div>
        <div className="dialog-body">{children}</div>
      </div>
    </dialog>
  );
}
