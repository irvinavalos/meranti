import { history, undo, redo } from "@codemirror/commands";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { chosen, segments, versions } from "./chunks";
import { begin, decide, fromDraft, openConflicts, progress, progressField, resultText, toDraft, type Decision } from "./result";

class Session {
  readonly v;
  state: EditorState;
  constructor(b: string, y: string, t: string) {
    this.v = versions(b, y, t);
    const { doc, progress: p } = begin(this.v, segments(this.v));
    this.state = EditorState.create({ doc, extensions: [history(), progress(p)] });
  }
  run(spec: TransactionSpec) {
    this.state = this.state.update(spec).state;
    return this;
  }
  decide(i: number, d: Decision) {
    return this.run(decide(this.state, this.v, i, d));
  }
  back(command = undo) {
    command({ state: this.state, dispatch: (tr) => (this.state = tr.state) });
    return this;
  }
  type(at: number, insert: string) {
    return this.run({ changes: { from: at, insert }, userEvent: "input.type" });
  }
  get text() {
    return resultText(this.state, this.v);
  }
  get progress() {
    return this.state.field(progressField);
  }
  /** Lines of each segment in the result. */
  get parts() {
    const lines = this.state.doc.toJSON();
    return this.progress.segments.map((_, i) => lines.slice(this.progress.starts[i], this.progress.starts[i + 1]));
  }
}

const two = () => new Session("a\nb\nc\nd\ne\n", "a\nB\nc\nD\ne\n", "a\n2\n2\nc\n4\ne\n");

describe("deciding", () => {
  it("replaces one conflict and can change its mind", () => {
    const s = two();
    expect(openConflicts(s.progress)).toEqual([1, 3]);
    expect(s.text).toBe("a\nb\nc\nd\ne\n");
    s.decide(1, "theirs").decide(3, "both");
    expect(s.text).toBe("a\n2\n2\nc\nD\n4\ne\n");
    s.decide(1, "yours");
    expect(s.text).toBe("a\nB\nc\nD\n4\ne\n");
    expect(openConflicts(s.progress)).toEqual([]);
  });

  it("undoes and redoes decisions with their text", () => {
    const s = two().decide(1, "theirs");
    const { starts } = s.progress;
    s.decide(3, "edited").back();
    expect(openConflicts(s.progress)).toEqual([3]);
    s.back();
    expect([s.text, openConflicts(s.progress)]).toEqual(["a\nb\nc\nd\ne\n", [1, 3]]);
    s.back(redo);
    expect([s.text, s.progress.starts]).toEqual(["a\n2\n2\nc\nd\ne\n", starts]);
  });

  it("reaches every combination, in any order, whatever the texts", () => {
    const texts = ["", "\n", "a", "a\n", "a\nb\nc", "x\nb\ny", "a\n\nb\n", "c\nb\na\n", "q\nb\n\nz"];
    for (const b of texts)
      for (const y of texts)
        for (const t of texts)
          for (const d of ["yours", "theirs", "both"] as const) {
            const s = new Session(b, y, t);
            const open = openConflicts(s.progress);
            for (const i of [...open].reverse()) s.decide(i, d === "yours" ? "theirs" : "yours");
            for (const i of open) s.decide(i, d);
            const lines = s.progress.segments.flatMap((g) =>
              g.kind === "conflict" ? chosen(s.v, g, d) : g.kind === "theirs" ? s.v.theirs.slice(...g.theirs) : s.v.yours.slice(...g.yours));
            expect(s.text).toBe(lines.join("\n"));
            expect(s.parts.flat().join("\n")).toBe(s.text);
            const again = fromDraft(toDraft(s.state), s.v);
            expect(again?.doc.eq(s.state.doc)).toBe(true);
            expect(again?.progress).toEqual(s.progress);
          }
  });
});

describe("typing", () => {
  it("keeps segments with their lines", () => {
    const s = two();
    s.type(3, "x"); // End of "b".
    expect(s.parts).toEqual([["a"], ["bx"], ["c"], ["d"], ["e", ""]]);
    s.type(2, "new\n"); // Start of the same line.
    expect(s.parts[1]).toEqual(["new", "bx"]);
    s.type(1, "\n!");
    expect(s.parts[0]).toEqual(["a", "!"]);
    expect(openConflicts(s.progress)).toEqual([1, 3]);
    s.decide(1, "yours");
    expect(s.text).toBe("a\n!\nB\nc\nd\ne\n");
  });

  it("undoes typing in one go, including where segments are", () => {
    const s = two();
    const before = s.progress.starts;
    s.type(3, "\n").type(4, "y").type(5, "\n");
    while (s.text !== "a\nb\nc\nd\ne\n") s.back();
    expect(s.progress.starts).toEqual(before);
  });

  it("marks a decided conflict as edited, and only that one", () => {
    const s = two().decide(1, "yours").decide(3, "yours").type(3, "x");
    expect(s.progress.decisions).toEqual([null, "edited", null, "yours", null]);
    s.type(4, "\n").type(0, "x");
    expect(s.progress.decisions[3]).toBe("yours");
  });

  it("survives joining and deleting everything", () => {
    const s = two();
    s.run({ changes: { from: 1, to: 2 } });
    expect(s.parts.flat()).toEqual(["ab", "c", "d", "e", ""]);
    s.decide(1, "theirs");
    expect(s.text).toBe("ab\n2\n2\nc\nd\ne\n");
    s.run({ changes: { from: 0, to: s.state.doc.length } }).decide(3, "yours");
    expect(s.text).toContain("D");
  });
});

describe("drafts", () => {
  it("are refused if damaged or made for other versions", () => {
    const s = two();
    const draft = toDraft(s.state);
    expect(fromDraft(draft, versions("a", "b", "c"))).toBeNull();
    expect(fromDraft(draft.replace(/"starts":\[0,/, '"starts":[1,'), s.v)).toBeNull();
    expect(fromDraft("half done", s.v)).toBeNull();
  });
  it("write the file with its own line endings", () => {
    const s = new Session("a\r\nb\r\n", "a\r\nY\r\n", "a\r\nT\r\n").decide(1, "yours");
    expect(s.text).toBe("a\r\nY\r\n");
  });
});
