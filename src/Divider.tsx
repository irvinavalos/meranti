import { useRef } from "react";

interface Props {
  label: string;
  /** Distance from the window's left edge, in pixels. */
  at: number;
  /** Size of the pane it controls, for assistive technology. */
  size: number;
  min: number;
  max: number;
  /** Asked to move to a new distance from the left edge. */
  onMove: (x: number) => void;
  onReset: () => void;
}

export function Divider({ label, at, size, min, max, onMove, onReset }: Props) {
  const latest = useRef(onMove);
  latest.current = onMove;
  return (
    <div
      className="divider"
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={size}
      aria-valuemin={Math.round(min)}
      aria-valuemax={Math.round(max)}
      tabIndex={0}
      title="Drag to resize, double-click to reset"
      style={{ left: at }}
      // Not pointer events: after a native dropdown closes, WebKitGTK thinks its
      // button is still held and sends no pointerdown for the next press.
      onMouseDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault(); // Keep the cursor in the editor.
        const grab = e.clientX - at; // So it doesn't jump when grabbed.
        const move = (m: MouseEvent) => {
          if (m.buttons & 1) latest.current(m.clientX - grab);
          else stop();
        };
        const stop = () => {
          window.removeEventListener("mousemove", move);
          window.removeEventListener("mouseup", stop);
        };
        window.addEventListener("mousemove", move);
        window.addEventListener("mouseup", stop);
      }}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") onMove(at - 20);
        else if (e.key === "ArrowRight") onMove(at + 20);
        else return;
        e.preventDefault();
      }}
    />
  );
}
