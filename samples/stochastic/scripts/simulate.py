"""Random experiments for sheets 1 to 5.

Run it from the project folder:  python3 scripts/simulate.py
It needs nothing but Python, and writes the tables in data/. The same SEED
gives the same numbers every time.
"""

from math import comb
from pathlib import Path
from random import Random

DATA = Path(__file__).resolve().parent.parent / "data"
SEED = 1
GAMES = 5000  # for each average


def tosses_until(pattern: str, rng: Random) -> int:
    """How often a fair coin is tossed until the pattern shows up."""
    last, count = "", 0
    while last != pattern:
        last = (last + rng.choice("HT"))[-len(pattern):]
        count += 1
    return count


def urn(balls: int, steps: int, rng: Random) -> list[int]:
    """How long the left half holds 0, 1, 2, … balls if a random ball changes sides each time."""
    left, seen = balls // 2, [0] * (balls + 1)
    for _ in range(steps):
        left += -1 if rng.random() * balls < left else 1
        seen[left] += 1
    return seen


def wins(start: int, goal: int, p: float, rng: Random) -> bool:
    """Whether a player reaches the goal before losing everything."""
    while 0 < start < goal:
        start += 1 if rng.random() < p else -1
    return start == goal


def poisson(rate: float, end: float, rng: Random) -> list[float]:
    """The times of the events of a Poisson process."""
    times, t = [], rng.expovariate(rate)
    while t < end:
        times.append(t)
        t += rng.expovariate(rate)
    return times


def polya(draws: int, rng: Random) -> list[float]:
    """The share of red balls if each ball drawn goes back with another of its colour."""
    red, share = 1, [0.5]
    for balls in range(2, draws + 2):
        red += rng.random() * balls < red
        share.append(red / (balls + 1))
    return share


def write(name: str, head: str, rows: list[tuple]) -> None:
    lines = [head, *(",".join(f"{x:.4f}" if isinstance(x, float) else str(x) for x in row) for row in rows)]
    (DATA / name).write_text("\n".join(lines) + "\n")
    print(f"data/{name}: {len(rows)} rows")


DATA.mkdir(exist_ok=True)

# Each table has its own generator, so that changing one leaves the others alone.
rng = Random(SEED)
rows = [(p, e, sum(tosses_until(p, rng) for _ in range(GAMES)) / GAMES) for p, e in [("HH", 6), ("HT", 4), ("TH", 4), ("TT", 6)]]
write("tosses.csv", "pattern,expected,simulated", rows)

seen = urn(10, 20 * GAMES, Random(SEED))
write("urn.csv", "left,expected,simulated", [(i, comb(10, i) / 2**10, n / sum(seen)) for i, n in enumerate(seen)])

rng = Random(SEED)
rows = [(k, *(sum(wins(k, 20, p, rng) for _ in range(GAMES)) / GAMES for p in (0.5, 0.45))) for k in range(0, 21, 2)]
write("ruin.csv", "start,fair,unfair", rows)

times = poisson(2, 10, Random(SEED))
write("poisson.csv", "time,events", [(0.0, 0), *((t, n) for n, t in enumerate(times, 1)), (10.0, len(times))])

rng = Random(SEED)
write("polya.csv", "draws,a,b,c,d,e", [(n, *shares) for n, shares in enumerate(zip(*(polya(300, rng) for _ in range(5))))])
