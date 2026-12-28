import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "@fontsource-variable/inter/wght.css";
import "@fontsource-variable/jetbrains-mono/wght.css";
import "@fontsource-variable/jetbrains-mono/wght-italic.css";
import "./styles.css";

// The editor measures its letters once, so they have to be there first.
await Promise.allSettled(
  ['14px "Inter Variable"', '14px "JetBrains Mono Variable"', 'italic 14px "JetBrains Mono Variable"'].map((f) => document.fonts.load(f)),
);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
