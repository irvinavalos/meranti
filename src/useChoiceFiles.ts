import { useState } from "react";
import { ask } from "@tauri-apps/plugin-dialog";
import { api } from "./api";
import { allChoices, readChoices, takeChoices, writeChoices, type Choices } from "./choices";
import { rereadPrefs } from "./prefs";

/** Saving settings, snippets and preambles as a file, and taking them from one. */
export interface ChoiceFiles {
  /** What became of the last one. */
  note: { text: string; bad: boolean } | null;
  /** Everything, or only some of it under this name. */
  save: (some?: Partial<Choices>, name?: string) => Promise<void>;
  load: () => Promise<void>;
}

/** `onWords` hears when words were added to the user's list. */
export function useChoiceFiles(onWords: () => void): ChoiceFiles {
  const [note, setNote] = useState<ChoiceFiles["note"]>(null);
  const attempt = async (job: () => Promise<string | null>) => {
    setNote(null);
    try {
      const text = await job();
      if (text) setNote({ text, bad: false });
    } catch (e) {
      setNote({ text: String(e), bad: true });
    }
  };
  return {
    note,
    save: (some, name = "meranti-settings") =>
      attempt(async () => {
        const all = some ?? allChoices(localStorage, await api.listThemes(), (await api.spellWords()).personal);
        const to = await api.saveChoices(`${name.replace(/[^\p{L}\p{N}-]+/gu, "-").replace(/^-|-$/g, "") || "snippets"}.json`, writeChoices(all));
        return to && `Saved as ${to}.`;
      }),
    load: () =>
      attempt(async () => {
        const text = await api.openChoices();
        if (text === null) return null;
        const file = readChoices(text);
        if (!file) throw "This isn't a file that Meranti saved.";
        const replaces = Object.keys(file.settings).length > 0;
        const yes = !replaces || (await ask("Replace your settings with those of this file? Your own snippets, preambles, themes and words stay, and the file's are added to them.", { title: "Load settings", kind: "warning", okLabel: "Replace settings", cancelLabel: "Cancel" }));
        if (!yes) return null;
        const names = await api.addThemes(file.themes);
        const look = file.themes.findIndex((t) => `file:${t.name}` === file.settings.look);
        if (look >= 0) file.settings.look = `file:${names[look]}`;
        for (const w of file.words) await api.spellAdd(w, false);
        if (file.words.length > 0) onWords();
        const added = takeChoices(localStorage, file);
        rereadPrefs();
        const what = [...added, ...(file.words.length > 0 ? [`${file.words.length} words`] : [])];
        if (replaces) return `Your settings are those of the file now.${what.length > 0 ? ` Added ${what.join(", ")}.` : ""}`;
        return what.length > 0 ? `Added ${what.join(", ")}. Tick it where you want to use it.` : "You have everything in this file already.";
      }),
  };
}
