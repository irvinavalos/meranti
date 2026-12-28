import { describe, expect, it } from "vitest";
import { BUILT_IN, colourOf, ownTheme, starterCss } from "./themes";

/** WCAG contrast of two colours like #aabbcc. */
function contrast(a: string, b: string) {
  const light = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

describe("built-in themes", () => {
  for (const theme of BUILT_IN)
    for (const mode of [0, 1])
      it(`${theme.name} is readable in ${mode ? "dark" : "light"} mode`, () => {
        const colour = (name: Parameters<typeof colourOf>[1]) => colourOf(theme, name).match(/#[0-9a-f]{6}/g)![mode];
        for (const name of ["text", "faint", "error", "syn-command", "syn-arg", "syn-math", "syn-style"] as const)
          expect.soft(contrast(colour(name), colour("bg")), name).toBeGreaterThanOrEqual(4.5);
        // The status bar is on the frame.
        for (const name of ["text", "faint", "error", "syn-math"] as const)
          expect.soft(contrast(colour(name), colour("shell")), `${name} on shell`).toBeGreaterThanOrEqual(4.5);
        expect.soft(contrast(colour("strong"), colour("bg")), "main button").toBeGreaterThanOrEqual(4.5);
        expect.soft(contrast(colour("on-accent"), colour("accent")), "on-accent").toBeGreaterThanOrEqual(4.5);
        expect.soft(contrast(colour("text"), colour("selection")), "selection").toBeGreaterThanOrEqual(4.5);
      });
});

it("reads colours from a theme file, or takes the usual ones", () => {
  const mine = ownTheme({ name: "x", css: ":root{--bg:red;--text: var(--bg)}" });
  expect(colourOf(mine, "bg")).toBe("red");
  expect(colourOf(mine, "text")).toBe(colourOf(BUILT_IN[0], "text"));
});

it("starts a new theme from the one in use", () => {
  const copy = ownTheme({ name: "copy", css: starterCss(BUILT_IN[4]) });
  expect(colourOf(copy, "accent")).toBe(colourOf(BUILT_IN[4], "accent"));
});
