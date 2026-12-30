import { homeDir } from "@tauri-apps/api/path";
import { open, type OpenDialogOptions } from "@tauri-apps/plugin-dialog";

/** Asks for a file or folder, from home on. In an AppImage, the system would start in a folder of the app. */
export async function pick(options: Omit<OpenDialogOptions, "multiple">): Promise<string | null> {
  const defaultPath = options.defaultPath || (await homeDir().catch(() => undefined));
  return open({ ...options, multiple: false, defaultPath });
}
