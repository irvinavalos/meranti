import { useState } from "react";
import type { CompileResult, Diagnostic } from "./api";

interface Props {
  result: CompileResult;
  onJump: (d: Diagnostic) => void;
  onClose: () => void;
  /** Null while that is running. */
  onDownloadPackages: (() => void) | null;
}

const MARK = { error: "✕", warning: "!", info: "i" };

export function ProblemsPanel({ result, onJump, onClose, onDownloadPackages }: Props) {
  const [showLog, setShowLog] = useState(false);
  return (
    <section className="problems" aria-label="Problems">
      <div className="bar">
        <button aria-pressed={!showLog} onClick={() => setShowLog(false)}>Problems</button>
        <button aria-pressed={showLog} onClick={() => setShowLog(true)}>Full log</button>
        <span className="grow" />
        <button aria-label="Close problems" onClick={onClose}>×</button>
      </div>
      {showLog ? (
        <pre>{result.log}</pre>
      ) : (
        <ul>
          {result.hint && (
            <li className="hint">
              {result.hint}
              {result.offerPackages && (
                <button className="link" disabled={!onDownloadPackages} onClick={() => onDownloadPackages?.()}>
                  Download common packages, to be ready for working offline
                </button>
              )}
            </li>
          )}
          {result.diagnostics.map((d, i) => (
            <li key={i}>
              <button className="row" disabled={!d.file} onClick={() => onJump(d)}>
                <span className={"mark " + d.severity} aria-label={d.severity}>{MARK[d.severity]}</span>
                <span className="grow" title={d.message}>{d.message}</span>
                {d.file && <span className="where">{d.file}{d.line ? `:${d.line}` : ""}</span>}
              </button>
            </li>
          ))}
          {!result.hint && result.diagnostics.length === 0 && <li className="hint">No problems found.</li>}
        </ul>
      )}
    </section>
  );
}
