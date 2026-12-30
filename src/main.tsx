import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { keepOldChoices } from "./prefs";
import "@fontsource-variable/inter/wght.css";
import "@fontsource-variable/jetbrains-mono/wght.css";
import "@fontsource-variable/jetbrains-mono/wght-italic.css";
import "./styles.css";

// The editor measures its letters once, so they have to be there first.
await Promise.allSettled(
  ['14px "Inter Variable"', '14px "JetBrains Mono Variable"', 'italic 14px "JetBrains Mono Variable"'].map((f) => document.fonts.load(f)),
);

keepOldChoices(localStorage);

// The menu that comes with the web view can reload the page, and unsaved text would be gone. It is only
// of use where text can be edited or is selected, and has no such command there.
addEventListener("contextmenu", (e) => {
  const at = e.target as HTMLElement;
  if (!at.closest("input, textarea, [contenteditable=true]") && getSelection()?.isCollapsed !== false) e.preventDefault();
});

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
