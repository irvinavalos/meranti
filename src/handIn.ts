// What to know before the PDF leaves the app.
import type { CompileResult } from "./api";

/** What the file is called at first: a sheet named main.tex goes by its folder. */
export function pdfName(main: string, project: string): string {
  const stem = main.split("/").pop()!.replace(/\.\w+$/, "");
  return `${stem === "main" ? project : stem}.pdf`;
}

/** Why the user may not want to hand it in like this; null if there is no reason. */
export function doubts({ diagnostics }: Pick<CompileResult, "diagnostics">): string | null {
  const errors = diagnostics.filter((d) => d.severity === "error").length;
  const unknown = diagnostics.filter((d) => d.severity === "warning" && /^(Reference|Citation) .* undefined/.test(d.message)).length;
  const found = [
    errors && `${errors} error${errors === 1 ? "" : "s"}, so parts may be missing or wrong`,
    unknown && `${unknown} reference${unknown === 1 ? "" : "s"} to nothing, shown as question marks or keys`,
  ].filter(Boolean);
  return found.length ? `This PDF has ${found.join(", and ")}.` : null;
}
