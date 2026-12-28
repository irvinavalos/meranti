// Which label or citation key is at a place in a line.
export interface Key {
  kind: "label" | "cite";
  name: string;
}

const COMMAND = /\\([A-Za-z]*label|[A-Za-z]*ref(?:range|s)?|[A-Za-z]*[Cc]ite[A-Za-z]*|bibitem)\*?((?:\s*(?:\[[^\]]*\]|\{[^{}]*\}))+)/g;
const ENTRY = /@([A-Za-z]+)\s*[{(]\s*([^\s,{}()]+)/g;

/** The key under the cursor, or the only one of the command that the cursor is in. */
export function keyAt(line: string, column: number, bib: boolean): Key | null {
  if (bib) {
    for (const m of line.matchAll(ENTRY)) if (m.index <= column && column <= m.index + m[0].length) return { kind: "cite", name: m[2] };
    return null;
  }
  for (const m of line.matchAll(COMMAND)) {
    if (m[1] === "href" || column < m.index || column > m.index + m[0].length) continue;
    const kind = /cite/i.test(m[1]) || m[1] === "bibitem" ? "cite" : "label";
    const names: string[] = [];
    let at = m.index + m[0].length - m[2].length;
    for (const g of m[2].matchAll(m[1] === "hyperref" ? /\[([^\]]*)\]/g : /\{([^{}]*)\}/g)) {
      let from = at + g.index + 1;
      for (const part of g[1].split(",")) {
        const name = part.trim();
        if (name && from <= column && column <= from + part.length) return { kind, name };
        if (name) names.push(name);
        from += part.length + 1;
      }
    }
    if (names.length === 1) return { kind, name: names[0] };
  }
  return null;
}
