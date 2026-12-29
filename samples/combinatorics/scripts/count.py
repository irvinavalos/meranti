"""Counts for sheets 2, 3 and 4, by going through every case.

Run it from the project folder:  python3 scripts/count.py
It needs nothing but Python, and writes the tables in data/.
"""

from itertools import permutations
from math import factorial
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"
# How far the plot on sheet 4 goes. Each more takes four times as long.
POINTS = 10


def derangements(n: int) -> int:
    """Permutations that leave nothing in its place."""
    return sum(all(p[i] != i for i in range(n)) for p in permutations(range(n)))


def partitions(n: int, largest: int):
    """The ways to write n as a sum of parts up to `largest`, the largest first."""
    if n == 0:
        yield ()
    for part in range(min(n, largest), 0, -1):
        for rest in partitions(n - part, part):
            yield (part, *rest)


def dyck_paths(steps: int, height: int = 0) -> int:
    """Paths of so many steps up or down that end at 0 and never go below it."""
    if height < 0 or height > steps:
        return 0
    if steps == 0:
        return 1
    return dyck_paths(steps - 1, height + 1) + dyck_paths(steps - 1, height - 1)


def write(name: str, head: str, rows: list[tuple]) -> None:
    lines = [head, *(",".join(map(str, row)) for row in rows)]
    (DATA / name).write_text("\n".join(lines) + "\n")
    print(f"data/{name}: {len(rows)} rows")


DATA.mkdir(exist_ok=True)

rows = []
for n in range(1, 9):
    d = derangements(n)
    rows.append((n, d, factorial(n), f"{d / factorial(n):.6f}"))
write("derangements.csv", "n,derangements,permutations,share", rows)

rows = []
for n in range(1, 13):
    every = list(partitions(n, n))
    odd = sum(all(part % 2 for part in p) for p in every)
    different = sum(len(set(p)) == len(p) for p in every)
    rows.append((n, len(every), odd, different))
write("partitions.csv", "n,all,odd,different", rows)

paths = [dyck_paths(2 * n) for n in range(POINTS + 2)]
write("catalan.csv", "n,paths,growth", [(n, paths[n], f"{paths[n + 1] / paths[n]:.6f}") for n in range(POINTS + 1)])
