import { useState } from "react";
import { Icon } from "./Icon";
import { forgetProject, recentProjects } from "./session";
import { keyOf } from "./shortcuts";

/** Shown while no project is open. */
export function Welcome({ onNew, onPick, onOpen }: { onNew: () => void; onPick: () => void; onOpen: (root: string) => void }) {
  const [recent, setRecent] = useState(recentProjects);
  return (
    <div className="welcome">
      <h1>Underleaf</h1>
      <p>Open a folder with your LaTeX files, or start a new one.</p>
      <div className="start">
        <button className="primary" onClick={onPick}><Icon name="folder" /> Open folder <kbd>{keyOf("open")}</kbd></button>
        <button className="outlined" onClick={onNew}><Icon name="newFolder" /> New project <kbd>{keyOf("newProject")}</kbd></button>
      </div>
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
