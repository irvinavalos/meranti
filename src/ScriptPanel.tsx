import { useLayoutEffect, useMemo, useRef } from "react";
import type { ScriptResult } from "./api";
import { Icon } from "./Icon";
import { hintFor, placesIn } from "./scripts";
import { tip } from "./shortcuts";

export interface ScriptRun {
  path: string;
  program: string;
  output: string;
  /** Null while it runs. */
  result: ScriptResult | null;
  /** Why it didn't start. */
  error?: string;
}

export const failed = (r: ScriptRun) => !!r.error || (!!r.result && !r.result.stopped && r.result.code !== 0);

/** How a run went, in a few words. */
export function outcome({ result, error }: ScriptRun): string {
  if (error) return "Didn't start";
  if (!result) return "Running…";
  const time = `${(result.millis / 1000).toFixed(1)} s`;
  if (result.stopped) return `Stopped after ${time}`;
  return result.code === 0 ? `Finished in ${time}` : `Failed after ${time}${result.code === null ? "" : ` (exit code ${result.code})`}`;
}

interface Props {
  run: ScriptRun;
  root: string;
  onJump: (at: { file: string; line: number }) => void;
  onRun: () => void;
  onStop: () => void;
  onSettings: () => void;
  onClose: () => void;
}

/** What a script prints, while it runs and after. */
export function ScriptPanel({ run, root, onJump, onRun, onStop, onSettings, onClose }: Props) {
  const { result, output, error } = run;
  const box = useRef<HTMLPreElement>(null);
  /** Follows the output until the user scrolls up. */
  const follow = useRef(true);
  useLayoutEffect(() => {
    if (follow.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [output, result]);
  const pieces = useMemo(() => placesIn(output, root), [output, root]);
  const hint = failed(run) ? hintFor(output, run.program, result?.environment ?? null) : null;
  const changed = result?.changed ?? [];
  return (
    <section className="problems" aria-label="Script output">
      <div className="bar">
        <strong title={run.path}>{run.path.split("/").pop()}</strong>
        <span className={"grow" + (failed(run) ? " error" : "")} role="status">{outcome(run)}</span>
        {result || error ? (
          <button title={tip("Run it again", "runScript")} onClick={onRun}><Icon name="play" size={12} /> Run again</button>
        ) : (
          <button onClick={onStop}><Icon name="stop" size={12} /> Stop</button>
        )}
        <button className="tool" aria-label="Close script output" onClick={onClose}><Icon name="close" size={14} /></button>
      </div>
      <pre
        ref={box}
        tabIndex={0}
        onScroll={(e) => {
          const { scrollHeight, scrollTop, clientHeight } = e.currentTarget;
          follow.current = scrollHeight - scrollTop - clientHeight < 24;
        }}
      >
        {error && <span className="said">{error} <button className="link" onClick={onSettings}>Open the settings</button>{"\n"}</span>}
        {pieces.map(({ text, at }, i) => (at ? <button key={i} className="link" onClick={() => onJump(at)}>{text}</button> : text))}
        {output && !output.endsWith("\n") && "\n"}
        {hint && <span className="said">{hint}{"\n"}</span>}
        {result && changed.length > 0 && <span className="said">Files changed: {changed.join(", ")}</span>}
        {result && !output && changed.length === 0 && <span className="said">It printed nothing and changed no files.</span>}
      </pre>
    </section>
  );
}
