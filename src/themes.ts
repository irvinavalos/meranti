// A theme is CSS that sets the colour variables of styles.css. The built-in
// ones are written as palettes; the user's own are files (appearance.rs).

export interface Theme {
  /** Also what is stored as the choice. The user's own start with "file:". */
  id: string;
  name: string;
  css: string;
}

/** The colours a theme sets, in the order palettes give them. The rest follow from these. */
const COLOURS = {
  shell: "the frame around the panels",
  bg: "editor and other panels",
  panel: "find box and suggestions",
  raised: "menus and lists to choose from",
  border: "lines",
  text: "text",
  strong: "headings, what is selected, and the main button",
  faint: "secondary text",
  accent: "cursor, focus, and small signals",
  "on-accent": "text on the accent colour",
  selection: "selected text",
  error: "errors",
  "syn-command": "\\commands",
  "syn-arg": "labels, citations and paths, and added lines",
  "syn-math": "maths, and warnings",
  "syn-style": "\\section, \\begin and the like, and style files",
};

type Palette = [name: string, light: string, dark: string];

const PALETTES: Palette[] = [
  [
    "Underleaf",
    "f1f1f1 ffffff f7f7f7 ffffff e3e3e3 262626 111111 636363 1f7a5c ffffff d9e2ec b3261e 2f62b5 1f7a5c 96580f 7a4bab",
    "222222 141414 1b1b1b 1f1f1f 2e2e2e dedede f7f7f7 a0a0a0 62cba6 0b1712 2f3d4d ff8f85 8ab6f5 8fd6b8 e5b87a c3a3ee",
  ],
  [
    "Catppuccin",
    "dce0e8 eff1f5 e6e9ef f7f8fa ccd0da 4c4f69 33354a 5e6176 8839ef ffffff d5c9f2 c50e36 1d62eb 2e7c1e a94104 8839ef",
    "2a2a3d 1e1e2e 181825 313244 363850 cdd6f4 e6ebfb a6adc8 cba6f7 11111b 45406a f38ba8 89b4fa a6e3a1 fab387 cba6f7",
  ],
  [
    "Gruvbox",
    "f0e3b8 fbf1c7 f5eac0 fdf6d8 dfcf9f 3c3836 1d1b1a 6f6256 746f0d fbf1c7 e3d79a 9d0006 076678 6b660b af3a03 8f3f71",
    "34312f 282828 32302f 3c3836 45403d ebdbb2 fbf1c7 a89984 b8bb26 1d2021 504945 fb6d58 83a598 b8bb26 fe9a4a d3869b",
  ],
  [
    "High contrast",
    "ffffff ffffff ffffff ffffff 5c5c5c 000000 000000 333333 0040c0 ffffff b3d4ff a80000 0033a0 005c1e 7a3500 5a0099",
    "000000 000000 0a0a0a 141414 8c8c8c ffffff ffffff d0d0d0 ffd60a 000000 004b99 ff9c93 7cc4ff 7df09a ffd27a e0b0ff",
  ],
  [
    "Nord",
    "e5e9f0 f8f9fb eceff4 ffffff d3dae5 3b4252 2e3440 5b667c 4c6f9c ffffff cfdcea b0434e 3f6593 56753e a0522d 85587f",
    "383f4d 2e3440 343b49 3b4252 434c5e d8dee9 eceff4 a3aec1 88c0d0 272c36 4c5a72 e3959d 88b0d8 a3be8c ebcb8b c9a3c4",
  ],
  [
    "Rosé Pine",
    "f2e9e1 faf4ed f7efe7 fffaf3 e3dad3 575279 3b3659 6a6682 286983 ffffff dcd5e0 985467 286983 3d7881 995b0b 7d649b",
    "24212f 191724 1f1d2e 26233a 322f48 e0def4 f4f2ff 9a96b5 ebbcba 191724 403d5c eb6f92 9ccfd8 a3c9b8 f6c177 c4a7e7",
  ],
  [
    "Solarized",
    "eee8d5 fdf6e3 f6efdc fffbf0 e0d9c3 52666d 073642 576b72 2075b5 ffffff d5e3e0 c52926 1f70ad 657500 b5430f 5a5fb5",
    "073742 002b36 04313d 0a3a47 12444f b0bcbc eee8d5 8d9d9f 35a0a0 00212b 17505e f0746f 58a8e0 a3b81c e0a03a 9a9ee6",
  ],
  [
    "Tokyo Night",
    "d6d8df eceef3 e1e2e7 f7f7fa c8cbd6 343b58 1a1f36 555b80 2e5fd0 ffffff c4d0f0 b2224d 2e5fd0 4c6830 934b00 7340b5",
    "242636 1a1b26 1f2130 24283b 2b3047 c0caf5 e1e7ff 8a93bd 7aa2f7 16161e 2f3f6b f7768e 7aa2f7 9ece6a ff9e64 bb9af7",
  ],
];

const names = Object.keys(COLOURS) as (keyof typeof COLOURS)[];

export const BUILT_IN: Theme[] = PALETTES.map(([name, light, dark]) => {
  const [l, d] = [light.split(" "), dark.split(" ")];
  const lines = names.map((n, i) => `  --${n}: light-dark(#${l[i]}, #${d[i]});`);
  return { id: name, name, css: `:root {\n${lines.join("\n")}\n}\n` };
});

export const ownTheme = (file: { name: string; css: string }): Theme => ({
  id: `file:${file.name}`,
  name: file.name,
  css: file.css,
});

/** What a theme sets a variable to, for its picture in the settings. */
export function colourOf(theme: Theme, name: keyof typeof COLOURS): string {
  const find = (css: string) => css.match(new RegExp(`--${name}\\s*:\\s*([^;}]+)`))?.[1].trim();
  const value = find(theme.css);
  // One that refers to others means nothing outside of its own theme.
  return value && !value.includes("var(") ? value : find(BUILT_IN[0].css)!;
}

/** A file to start from, with the colours of the theme in use. */
export function starterCss(from: Theme): string {
  const lines = names.map((n) => `  --${n}: ${colourOf(from, n)}; /* ${COLOURS[n]} */`);
  return `/* A theme for Underleaf. Changes show as soon as you save this file.
   Rename the file to rename the theme; delete it to remove the theme.

   light-dark(a, b) is a in light mode and b in dark mode. A single colour is
   used in both. Any CSS works here, but only the variables are sure to keep
   their names in later versions. Nothing can be loaded from the internet. */

:root {
${lines.join("\n")}

  /* Remove the comment signs to change these too. */
  /* color-scheme: dark;  for a theme that is only dark (or: light) */
  /* --sans: "Inter Variable", sans-serif;            interface font */
  /* --mono: "JetBrains Mono Variable", monospace;    editor font */
  /* --r-s: 6px;   corners of buttons */
  /* --r-m: 7px;   corners of fields */
  /* --r-l: 12px;  corners of the panels */
  /* --syn-env: teal;  names of environments */
  /* --desk: #dddddd;  around the PDF pages */
}

/* An example of going further:
.tab.active { text-decoration: underline; }
*/
`;
}
