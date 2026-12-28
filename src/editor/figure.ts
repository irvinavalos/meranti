// Pictures that are pasted or dropped into the text.
import { snippet } from "@codemirror/autocomplete";
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

/** Whether the text before the cursor has opened a figure that isn't closed yet. */
export const inFigure = (before: string) => {
  const last = [...before.matchAll(/\\(begin|end)\{(?:sub|wrap|sideways)?figure\*?\}/g)].pop();
  return last?.[1] === "begin";
};

/** A snippet for the pictures, side by side if there are more. `paths` are from the folder of the main file, `line` is the text on the line so far. */
export function figureSnippet(paths: readonly string[], before: string, line: string): string {
  const width = paths.length > 1 ? Math.floor(95 / Math.min(paths.length, 3)) / 100 : 0.8;
  const images = paths.map((p) => `\\includegraphics[width=${width}\\linewidth]{${p}}`);
  if (inFigure(before)) return images.join("\n");
  const name = paths[0].slice(paths[0].lastIndexOf("/") + 1).replace(/\.\w+$/, "");
  return [
    ...(line.trim() ? [""] : []),
    "\\begin{figure}[htbp]",
    "\t\\centering",
    ...images.map((i) => `\t${i}`),
    "\t\\caption{${}}",
    `\t\\label{fig:\${${name}}}`,
    "\\end{figure}",
    "${}",
  ].join("\n");
}

export function insertFigure(view: EditorView, paths: readonly string[]) {
  const { from, to } = view.state.selection.main;
  const line = view.state.doc.lineAt(from);
  const text = figureSnippet(paths, view.state.sliceDoc(0, from), line.text.slice(0, from - line.from));
  snippet(text)(view, null, from, to);
  view.focus();
}

/** `add` gets the pictures that are pasted. Those that are dropped come from Rust, as WebKitGTK doesn't tell the page about them. */
export function takesPictures(add: (files: File[]) => void): Extension {
  return EditorView.domEventHandlers({
    paste(e) {
      // Text copied from an office program comes with a picture of itself.
      if (e.clipboardData?.getData("text/plain")) return false;
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/") || f.type === "application/pdf");
      if (files.length === 0) return false;
      e.preventDefault();
      add(files);
      return true;
    },
  });
}

const TYPES: Record<string, string> = { jpg: "image/jpeg", svg: "image/svg+xml", pdf: "application/pdf" };
export const typeOf = (name: string) => {
  const ending = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  return TYPES[ending] ?? `image/${ending}`;
};

/** As something LaTeX can use: other pictures that the window can draw become PNG. */
export async function usable(file: File): Promise<ArrayBuffer> {
  if (["image/png", "image/jpeg", "application/pdf"].includes(file.type)) return file.arrayBuffer();
  if (file.type === "image/svg+xml") throw new Error("LaTeX can't use SVG pictures. Save it as a PDF first, which stays as sharp.");
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error(`${file.name} isn't a kind of picture that can be used. PNG, JPEG and PDF can.`);
  });
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  if (!blob) throw new Error(`${file.name} couldn't be turned into a PNG.`);
  return blob.arrayBuffer();
}
