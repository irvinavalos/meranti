// Where the cursor has been, for going back and forward as in a browser.

export interface Place {
  path: string;
  /** Offset in the text. */
  at: number;
}

const MOST = 50;
const same = (a: Place | undefined, b: Place) => a?.path === b.path && a.at === b.at;

export class Jumps {
  private past: Place[] = [];
  private future: Place[] = [];

  /** Call with the current place just before going somewhere else. */
  leave(here: Place) {
    this.future = [];
    if (!same(this.past.at(-1), here)) this.past = [...this.past, here].slice(-MOST);
  }

  /** Where to go back to, or null. */
  back(here: Place | null): Place | null {
    return this.move(this.past, this.future, here);
  }

  forward(here: Place | null): Place | null {
    return this.move(this.future, this.past, here);
  }

  private move(from: Place[], to: Place[], here: Place | null): Place | null {
    let next = from.pop();
    while (next && here && same(next, here)) next = from.pop();
    if (next && here) to.push(here);
    return next ?? null;
  }

  /** After files were renamed or deleted; `follow` returns null for those that are gone. */
  follow(follow: (path: string) => string | null) {
    const moved = (places: Place[]) =>
      places.flatMap((p) => {
        const path = follow(p.path);
        return path === null ? [] : [{ ...p, path }];
      });
    this.past = moved(this.past);
    this.future = moved(this.future);
  }

  clear() {
    this.past = this.future = [];
  }
}
