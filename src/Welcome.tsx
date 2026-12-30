import { useState } from "react";
import { Icon } from "./Icon";
import { forgetProject, recentProjects } from "./session";
import { keyOf } from "./shortcuts";

/** Shown while no project is open. */
export function Welcome({ onNew, onPick, onFile, onManual, onOpen }: { onNew: () => void; onPick: () => void; onFile: () => void; onManual: () => void; onOpen: (root: string) => void }) {
  const [recent, setRecent] = useState(recentProjects);
  return (
    <div className="welcome">
      <h1>Meranti</h1>
      <p>Open a folder with your LaTeX files or a single file, or start a new one. You can also drop either here.</p>
      <div className="start">
        <button className="primary" onClick={onPick}><Icon name="folder" /> Open folder <kbd>{keyOf("open")}</kbd></button>
        <button className="outlined" onClick={onFile}><Icon name="file" /> Open file <kbd>{keyOf("openFile")}</kbd></button>
        <button className="outlined" onClick={onNew}><Icon name="newFolder" /> New project <kbd>{keyOf("newProject")}</kbd></button>
      </div>
      {recent.length === 0 && <button className="link" onClick={onManual}>New here? Read the manual in your browser</button>}
      {recent.length > 0 && (
        <section aria-label="Recent projects">
          <h2>Recent</h2>
          <ul>
            {recent.map(({ root, name }) => (
              <li key={root}>
                <button className="row" title={root} onClick={() => onOpen(root)}>
                  <Icon name="folder" size={14} />
                  <strong>{name}</strong>
                  {/* Cut at the start, as the end tells projects apart. */}
                  <span className="where grow"><bdi>{root.slice(0, root.lastIndexOf("/")) || "/"}</bdi></span>
                </button>
                <button
                  className="tool"
                  aria-label={`Remove ${name} from this list`}
                  title="Remove from this list. The files stay."
                  onClick={() => (forgetProject(root), setRecent(recentProjects()))}
                >
                  <Icon name="close" size={12} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
