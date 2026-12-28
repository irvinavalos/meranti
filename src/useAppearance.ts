import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { api, type Font } from "./api";
import { redrawMinimaps } from "./editor/minimap";
import { remeasureEditors } from "./editor/setup";
import {
  CORNERS, DEFAULT_EDITOR_SIZE, LINE_SPACINGS, ROW_SPACINGS, isBoolean, isCorners, isEditorSize, isLineSpacing, isRowSpacing, isString, isTheme, usePref,
  type Corners, type LineSpacing, type RowSpacing, type Theme as Mode,
} from "./prefs";
import { BUILT_IN, ownTheme, starterCss, type Theme } from "./themes";

/** Everything about looks that the user can choose, applied to the page. */
export function useAppearance() {
  const [mode, setMode] = usePref<Mode>("theme", "system", isTheme);
  const [themeId, setThemeId] = usePref("look", BUILT_IN[0].id, isString);
  /** The CSS last applied, so that the user's own theme is there from the first moment. */
  const [lastCss, setLastCss] = usePref("look.css", "", isString);
  /** Null until they are read. */
  const [own, setOwn] = useState<Theme[] | null>(null);
  const [fonts, setFonts] = useState<Font[]>([]);
  const [error, setError] = useState<string | null>(null);
  /** Empty for the theme's own fonts. */
  const [uiFont, setUiFont] = usePref("font.ui", "", isString);
  const [editorFont, setEditorFont] = usePref("font.editor", "", isString);
  const [editorSize, setEditorSize] = usePref("editor.size", DEFAULT_EDITOR_SIZE, isEditorSize);
  const [spacing, setSpacing] = usePref<LineSpacing>("editor.spacing", "normal", isLineSpacing);
  const [ligatures, setLigatures] = usePref("editor.ligatures", false, isBoolean);

  const [rows, setRows] = usePref<RowSpacing>("look.rows", "compact", isRowSpacing);
  const [corners, setCorners] = usePref<Corners>("look.corners", "round", isCorners);
  const [animations, setAnimations] = usePref("look.animations", false, isBoolean);
  /** Outlines around the buttons of the status bar. */
  const [pills, setPills] = usePref("look.pills", true, isBoolean);

  useEffect(() => {
    const load = () => void api.listThemes().then((found) => setOwn(found.map(ownTheme)), (e) => setError(String(e)));
    load();
    const un = api.onThemesChanged(load);
    return () => void un.then((f) => f());
  }, []);

  const themes = useMemo(() => [...BUILT_IN, ...(own ?? [])], [own]);
  const chosen = themes.find((t) => t.id === themeId);
  const theme = chosen ?? BUILT_IN[0];
  const css = chosen || own ? theme.css : lastCss;

  useLayoutEffect(() => {
    let style = document.getElementById("theme");
    if (!style) {
      style = document.createElement("style");
      style.id = "theme";
      document.head.append(style); // After styles.css, so it wins.
    }
    // A file may set only some of the colours.
    style.textContent = BUILT_IN[0].css + css;
    setLastCss(css);
    remeasureEditors();
  }, [css, setLastCss]);

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = mode;
    // Menus and dialogs are drawn by the system, not by the page.
    getCurrentWindow().setTheme(mode === "system" ? null : mode).catch(console.error);
  }, [mode]);
  useEffect(redrawMinimaps, [mode, theme]);

  useLayoutEffect(() => {
    const { style } = document.documentElement;
    const font = (variable: string, name: string, fallback: string) =>
      name ? style.setProperty(variable, `${JSON.stringify(name)}, ${fallback}`) : style.removeProperty(variable);
    font("--sans", uiFont, "system-ui, sans-serif");
    font("--mono", editorFont, "monospace");
    style.setProperty("--editor-size", `${editorSize}px`);
    style.setProperty("--editor-leading", String(LINE_SPACINGS[spacing]));
    style.setProperty("--editor-ligatures", ligatures ? "normal" : "none");
    remeasureEditors();
  }, [editorFont, editorSize, ligatures, spacing, uiFont]);

  useLayoutEffect(() => {
    const { dataset, style } = document.documentElement;
    style.setProperty("--row", `${ROW_SPACINGS[rows]}px`);
    ["--r-s", "--r-m", "--r-l"].forEach((name, i) => {
      const sizes = CORNERS[corners];
      if (sizes) style.setProperty(name, `${sizes[i]}px`);
      else style.removeProperty(name);
    });
    dataset.animations = animations ? "on" : "off";
    dataset.pills = pills ? "on" : "off";
  }, [animations, corners, pills, rows]);

  const attempt = useCallback(async (job: () => Promise<unknown>) => {
    setError(null);
    try {
      await job();
    } catch (e) {
      setError(String(e));
    }
  }, []);
  const loadFonts = useCallback(() => void attempt(async () => setFonts(await api.listFonts())), [attempt]);
  const newTheme = () =>
    void attempt(async () => {
      const name = await api.createTheme(starterCss(theme));
      setOwn((await api.listThemes()).map(ownTheme));
      setThemeId(`file:${name}`);
      await api.openThemesFolder();
    });
  const openFolder = () => void attempt(api.openThemesFolder);

  return {
    mode, setMode, themes, theme, setThemeId, newTheme, openFolder, error,
    /** The chosen theme's file, if that is gone. */
    missing: !chosen && own ? themeId.replace(/^file:/, "") : null,
    fonts, loadFonts, uiFont, setUiFont, editorFont, setEditorFont,
    editorSize, setEditorSize, spacing, setSpacing, ligatures, setLigatures,
    rows, setRows, corners, setCorners, animations, setAnimations, pills, setPills,
  };
}

export type Appearance = ReturnType<typeof useAppearance>;
