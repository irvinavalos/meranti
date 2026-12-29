"""Counts for sheets 1 and 3, by going through every case.

Run it from the project folder:  python3 scripts/count.py
It needs nothing but Python, and writes data/orders.csv and data/necklaces.csv.
"""

from collections import Counter
from itertools import permutations, product
from math import lcm
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"
BEADS = 6


def cycle_type(p: tuple[int, ...]) -> tuple[int, ...]:
    """The lengths of the cycles of a permutation, the longest first."""
    seen: set[int] = set()
    lengths = []
    for start in range(len(p)):
        length, at = 0, start
        while at not in seen:
            seen.add(at)
            length, at = length + 1, p[at]
        if length:
            lengths.append(length)
    return tuple(sorted(lengths, reverse=True))


def rings(colours: int, flips: bool) -> int:
    """How many colourings there are that can't be moved into one another."""
    turns = [[(i + t) % BEADS for i in range(BEADS)] for t in range(BEADS)]
    moves = turns + [turn[::-1] for turn in turns] if flips else turns
    # Of all that are the same, only the first in the alphabet is its own smallest.
    return sum(
        all(c <= tuple(c[i] for i in move) for move in moves)
        for c in product(range(colours), repeat=BEADS)
    )


def write(name: str, head: str, rows: list[tuple]) -> None:
    lines = [head, *(",".join(map(str, row)) for row in rows)]
    (DATA / name).write_text("\n".join(lines) + "\n")
    print(f"data/{name}: {len(rows)} rows")


DATA.mkdir(exist_ok=True)

types = Counter(cycle_type(p) for p in permutations(range(5)))
write("orders.csv", "type,elements,order", [("+".join(map(str, t)), n, lcm(*t)) for t, n in sorted(types.items())])

write("necklaces.csv", "colours,turned,flipped", [(k, rings(k, False), rings(k, True)) for k in range(1, 7)])
