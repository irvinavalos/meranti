import { useState } from "react";
import type { CompileResult, Diagnostic } from "./api";
import { explain } from "./explain";
import { Icon } from "./Icon";

interface Props {
  result: CompileResult;
  onJump: (d: Diagnostic) => void;
  onClose: () => void;
  onSettings: () => void;
  /** Null while that is running. */
  onDownloadPackages: (() => void) | null;
}

export function ProblemsPanel({ result, onJump, onClose, onSettings, onDownloadPackages }: Props) {
  const [showLog, setShowLog] = useState(false);
  return (
    <section className="problems" aria-label="Problems">
      <div className="bar views">
        <button aria-pressed={!showLog} onClick={() => setShowLog(false)}>Problems</button>
        <button aria-pressed={showLog} onClick={() => setShowLog(true)}>Full log</button>
        <span className="grow" />
        <button className="tool" aria-label="Close problems" onClick={onClose}><Icon name="close" size={14} /></button>
      </div>
      {showLog ? (
        <pre>{result.log}</pre>
      ) : (
        <ul>
          {result.hint && (
            <li className="hint">
              {result.hint}
              {/switch this project/i.test(result.hint) && (
                <button className="link" onClick={onSettings}>Change the engine in the settings</button>
              )}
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
                <span className={"mark " + d.severity} role="img" aria-label={d.severity}><Icon name={d.severity} size={14} /></span>
                <span className="grow" title={d.message}>{d.message}</span>
                {d.file && <span className="where">{d.file}{d.line ? `:${d.line}` : ""}</span>}
              </button>
              {d.severity === "error" && explain(d.message) && <p className="why">{explain(d.message)}</p>}
            </li>
          ))}
          {!result.hint && result.diagnostics.length === 0 && <li className="hint">{result.empty ? "No problems. The document has no text yet." : "No problems found."}</li>}
        </ul>
      )}
    </section>
  );
}
