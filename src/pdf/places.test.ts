import { beforeEach, expect, it, vi } from "vitest";
import { heightOf } from "./links";
import { keepPlace, placeIn } from "./places";
import { copied } from "./text";

vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({ TextLayer: class {} }));

const kept = new Map<string, string>();
beforeEach(() => {
  kept.clear();
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
});

it("keeps the place in the PDFs that were read last", () => {
  for (let i = 0; i < 70; i++) keepPlace(`/p/${i}.pdf`, { page: i + 1, down: 0.25 });
  keepPlace("/p/69.pdf", { page: 3, down: 0.5 });
  expect(placeIn("/p/69.pdf")).toEqual({ page: 3, down: 0.5 });
  expect(placeIn("/p/20.pdf")).toEqual({ page: 21, down: 0.25 });
  expect(placeIn("/p/2.pdf")).toBeNull();
});

it("isn't put off by what else is stored", () => {
  for (const odd of ["{", "{}", '[["/p/a.pdf",0,1],["/p/a.pdf","2",1],null]']) {
    kept.set("pdf.places", odd);
    expect(placeIn("/p/a.pdf")).toBeNull();
  }
});

it("reads how high up a link leads", () => {
  const ref = { num: 1, gen: 0 };
  expect(heightOf([ref, { name: "XYZ" }, 72, 640.5, null])).toBe(640.5);
  expect(heightOf([ref, { name: "XYZ" }, null, null, null])).toBeNull();
  expect(heightOf([ref, { name: "FitH" }, 500])).toBe(500);
  expect(heightOf([ref, { name: "FitR" }, 1, 2, 3, 4])).toBe(4);
  expect(heightOf([ref, { name: "Fit" }])).toBeNull();
});

it("copies text without what can't be seen", () => {
  expect(copied("e\u0301t\u0000e  \nnew")).toBe("éte\nnew");
});
