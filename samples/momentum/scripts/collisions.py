"""Simulated collisions for "Conservation of momentum, tested on simulated collisions".

Run it from the project folder:  python3 scripts/collisions.py
It needs numpy. It writes data/*.csv for the plots and data/numbers.tex for the text.

The bodies only know forces. In every short step the acceleration is constant, so
    x = x + v t + a t^2 / 2     and     v = v + a t
and no formula for the outcome of a collision, nor conservation itself, is used.
Away from the contact the acceleration doesn't change, so long steps are exact there.
"""

from pathlib import Path

import numpy as np

SEED = 20261228
G = 9.81  # m/s^2
STEP = 1e-4  # s, one step while the bodies touch
SAMPLE = 0.02  # s between two readings
TOUCH = (0.98, 1.4)  # s, the bodies touch only within this time
SIGMA_X = 1e-3  # m, noise of one position reading
SIGMA_M = 5e-4  # kg, noise of the scales
BEFORE = (0.0, 0.9)  # s, readings used for the velocities before contact
AFTER = (1.4, 2.3)  # s, and after it; contact begins at 1 s

DATA = Path(__file__).resolve().parent.parent / "data"
rng = np.random.default_rng(SEED)
numbers: dict[str, str] = {}


# --- Simulation ---------------------------------------------------------------


def simulate(m, x, v, k, c, size=0.0, friction=None, violation=0.0, step=STEP, end=AFTER[1], every=SAMPLE):
    """Move pairs of bodies; arrays have the shape (runs, body, direction).

    While they overlap, a spring (k) and a damper (c) push them apart. `violation`
    makes the force on the second body too large by that fraction, against
    Newton's third law. `friction` is the size of the drag on each body.
    """
    m = m[:, :, None]

    def acceleration(x, v):
        apart = x[:, 1] - x[:, 0]
        distance = np.linalg.norm(apart, axis=1)
        # On a line there is one direction, also while the two overlap.
        normal = apart / distance[:, None] if size else np.ones_like(apart)
        overlap = size - distance if size else -apart[:, 0]
        closing = ((v[:, 0] - v[:, 1]) * normal).sum(axis=1)
        push = np.where(overlap > 0, np.maximum(k * overlap + c * closing, 0), 0)[:, None] * normal
        force = np.stack([-push, (1 + violation) * push], axis=1)
        if friction is not None:
            force = force - friction[:, :, None] * np.sign(v)
        return force / m

    times, xs, vs = [], [], []
    a = acceleration(x, v)
    lengths = [SAMPLE] * round(TOUCH[0] / SAMPLE) + [step] * round((TOUCH[1] - TOUCH[0]) / step)
    lengths += [SAMPLE] * round((AFTER[1] - TOUCH[1]) / SAMPLE + 1)
    now = due = 0.0
    for step in lengths:
        if now > due - 1e-9:
            times.append(now)
            xs.append(x)
            vs.append(v)
            due = now + every
        if now > end - 1e-9:
            break
        x = x + v * step + a * step**2 / 2
        new = acceleration(x, v + a * step)
        v = v + (a + new) / 2 * step
        a = new
        now += step
    return np.array(times), np.array(xs), np.array(vs)


def contact(m, stiffness, damping):
    """Spring and damper for a given stiffness and damping ratio."""
    reduced = m[:, 0] * m[:, 1] / m.sum(axis=1)
    return stiffness, 2 * damping * np.sqrt(stiffness * reduced)


def carts(n, m, v, damping):
    """Carts on a line that touch after one second."""
    k, c = contact(m, rng.uniform(800, 2000, n), damping)
    x = np.stack([np.zeros(n), v[:, 0] - v[:, 1]], axis=1)
    return x[:, :, None], v[:, :, None], k, c


# --- Measurement --------------------------------------------------------------


def velocity(t, x, window):
    """Slope of a straight line through noisy readings, and its uncertainty."""
    use = (t >= window[0] - 1e-9) & (t <= window[1] + 1e-9)
    t = t[use] - t[use].mean()
    read = x[use] + rng.normal(0, SIGMA_X, x[use].shape)
    return np.tensordot(t, read, axes=1) / (t @ t), SIGMA_X / np.sqrt(t @ t)


def measure(t, x, m):
    """What the lab sees: momenta before and after, the change and its uncertainty."""
    m = (m + rng.normal(0, SIGMA_M, m.shape))[:, :, None]
    v0, s0 = velocity(t, x, BEFORE)
    v1, s1 = velocity(t, x, AFTER)
    p0, p1 = (m * v0).sum(axis=1), (m * v1).sum(axis=1)
    sigma = np.sqrt((m**2 * (s0**2 + s1**2) + SIGMA_M**2 * (v1 - v0) ** 2).sum(axis=1))
    return m, v0, v1, p0, p1, sigma


def kinetic(m, v):
    return (m * v**2).sum(axis=(1, 2)) / 2


def slope(x, y, sigma):
    """Weighted fit of y = s x."""
    w = 1 / sigma**2
    return (w * x * y).sum() / (w * x**2).sum(), 1 / np.sqrt((w * x**2).sum())


# --- Output -------------------------------------------------------------------


def table(name, **columns):
    rows = np.column_stack(list(columns.values()))
    np.savetxt(DATA / f"{name}.csv", rows, delimiter=",", header=",".join(columns), comments="", fmt="%.6g")


def number(name, value, form=".3g"):
    numbers[name] = format(value, form)


def histogram(name, z):
    edges = np.linspace(-4, 4, 33)
    count, _ = np.histogram(z, edges)
    middle = (edges[1:] + edges[:-1]) / 2
    table(name, z=middle, density=count / len(z) / (edges[1] - edges[0]))


# --- Experiments --------------------------------------------------------------


def one_collision():
    """The moments around one contact, as they are, without measurement noise."""
    m = np.array([[0.50, 0.30]])
    v = np.array([[0.80, -0.40]])
    x, v, k, c = carts(1, m, v, np.array([0.15]))
    k, c = contact(m, np.array([1000.0]), np.array([0.15]))
    t, _, vs = simulate(m, x, v, k, c, end=1.08, every=5e-4)
    p = m[0] * vs[:, 0, :, 0]
    show = t >= 0.98
    table("one", t=(t[show] - 1) * 1000, p1=p[show, 0], p2=p[show, 1], total=p[show].sum(axis=1))


def line(n=5000):
    """Many different collisions on a line."""
    m = rng.uniform(0.2, 1.0, (n, 2))
    v = np.stack([rng.uniform(0.3, 1.2, n), rng.uniform(-0.8, 0.1, n)], axis=1)
    x, v, k, c = carts(n, m, v, rng.uniform(0, 0.7, n))
    t, xs, _ = simulate(m, x, v, k, c)
    mm, v0, v1, p0, p1, sigma = measure(t, xs, m)
    p0, p1, sigma = p0[:, 0], p1[:, 0], sigma[:, 0]
    z = (p1 - p0) / sigma
    gone = 1 - kinetic(mm, v1) / kinetic(mm, v0)
    e = (v1[:, 1, 0] - v1[:, 0, 0]) / (v0[:, 0, 0] - v0[:, 1, 0])

    histogram("line-residuals", z)
    some = slice(0, 400)
    table("line", before=p0[some], after=p1[some], restitution=e[some], energy=gone[some])
    number("Runs", n, "d")
    number("LineMean", (p1 - p0).mean() * 1e3, ".3f")
    number("LineMeanError", (p1 - p0).std(ddof=1) / np.sqrt(n) * 1e3, ".3f")
    number("LineSigma", np.median(sigma) * 1e3, ".2f")
    number("LineTypical", np.median(np.abs(mm[:, :, 0] * v0[:, :, 0]).sum(axis=1)), ".2f")
    number("LineChi", (z**2).mean(), ".3f")
    number("LineChiError", np.sqrt(2 / n), ".3f")
    number("LineWithin", (np.abs(z) < 2).mean() * 100, ".1f")
    number("EnergyMean", gone.mean() * 100, ".0f")
    number("EnergyMax", gone.max() * 100, ".0f")
    number("RestitutionMin", e.min(), ".2f")


def third_law(n=5000):
    """How large a breach of the third law would this experiment notice?"""
    rows = []
    for violation in (0, 1e-4, 3e-4, 1e-3, 3e-3, 1e-2):
        m = rng.uniform(0.2, 1.0, (n, 2))
        v = np.stack([rng.uniform(0.3, 1.2, n), rng.uniform(-0.8, 0.1, n)], axis=1)
        x, v, k, c = carts(n, m, v, rng.uniform(0, 0.7, n))
        t, xs, _ = simulate(m, x, v, k, c, violation=violation)
        mm, v0, v1, p0, p1, sigma = measure(t, xs, m)
        impulse = -(mm[:, 0] * (v1[:, 0] - v0[:, 0]))[:, 0]
        found, error = slope(impulse, (p1 - p0)[:, 0], sigma[:, 0])
        rows.append((violation * 1e3, found * 1e3, error * 1e3, found / error))
    rows = np.array(rows)
    table("third-law", put=rows[:, 0], found=rows[:, 1], error=rows[:, 2], ratio=rows[:, 3])
    number("BreachZero", rows[0, 1], ".3f")
    number("BreachError", rows[0, 2], ".3f")
    number("BreachLimit", abs(rows[0, 1]) + 2 * rows[0, 2], ".2f")


def with_friction(n=2000):
    """An outside force: the momentum of the carts should drop by its impulse."""
    m = np.sort(rng.uniform(0.2, 1.0, (n, 2)), axis=1)[:, ::-1]  # so that no cart stops or turns
    v = np.stack([rng.uniform(2.0, 3.0, n), rng.uniform(0.9, 1.4, n)], axis=1)
    friction = rng.uniform(0.005, 0.03, (n, 1)) * m * G
    x, v, k, c = carts(n, m, v, rng.uniform(0, 0.7, n))
    t, xs, vs = simulate(m, x, v, k, c, friction=friction)
    assert (vs > 0).all(), "a cart stopped, so friction wasn't constant"
    _, _, _, p0, p1, sigma = measure(t, xs, m)
    lost, sigma = (p1 - p0)[:, 0], sigma[:, 0]
    # A straight line through evenly spaced readings gives the velocity in the middle of the window.
    between = (sum(AFTER) - sum(BEFORE)) / 2
    impulse = -friction.sum(axis=1) * between
    s, error = slope(impulse, lost, sigma)
    z = (lost - impulse) / sigma
    some = slice(0, 300)
    table("friction", impulse=impulse[some], lost=lost[some])
    number("FrictionRuns", n, "d")
    number("FrictionLost", (-lost / p0[:, 0]).mean() * 100, ".1f")
    number("FrictionNoises", np.median(-lost / sigma), ".0f")
    number("FrictionSlope", s, ".4f")
    number("FrictionSlopeError", error, ".4f")
    number("FrictionChi", (z**2).mean(), ".2f")
    number("FrictionChiError", np.sqrt(2 / n), ".2f")


def plane(n=3000):
    """Round pucks that hit each other off centre."""
    size = 0.08
    m = rng.uniform(0.2, 1.0, (n, 2))
    speed, offset = rng.uniform(0.6, 1.5, n), rng.uniform(-0.9, 0.9, n) * size
    drift = rng.uniform(-0.3, 0.3, (n, 2))
    v = np.stack([np.stack([speed, np.zeros(n)], axis=1) + drift, drift], axis=1)
    x = np.zeros((n, 2, 2))
    x[:, 1, 0] = speed + np.sqrt(size**2 - offset**2)
    x[:, 1, 1] = offset
    k, c = contact(m, rng.uniform(800, 2000, n), rng.uniform(0, 0.7, n))
    t, xs, _ = simulate(m, x, v, k, c, size=size)
    _, v0, v1, p0, p1, sigma = measure(t, xs, m)
    z = (p1 - p0) / sigma
    turned = np.degrees(np.abs(np.angle((v1[:, 0, 0] - drift[:, 0]) + 1j * (v1[:, 0, 1] - drift[:, 1]))))
    some = slice(0, 500)
    table("plane", x=z[some, 0], y=z[some, 1])
    number("PlaneRuns", n, "d")
    number("PlaneChi", (z**2).mean(), ".3f")
    number("PlaneChiError", np.sqrt(1 / n), ".3f")
    number("PlaneInside", ((z**2).sum(axis=1) < 4).mean() * 100, ".1f")
    number("PlaneInsideExpected", (1 - np.exp(-2)) * 100, ".1f")
    number("PlaneTurned", np.median(turned), ".0f")


def steps(n=200):
    """Which errors come from the length of a step? Elastic collisions, no noise."""
    m = rng.uniform(0.2, 1.0, (n, 2))
    v = np.stack([rng.uniform(0.3, 1.2, n), rng.uniform(-0.8, 0.1, n)], axis=1)
    x, v, k, c = carts(n, m, v, np.zeros(n))
    sizes = np.array([4e-3, 2e-3, 1e-3, 5e-4, 2e-4, 1e-4, 5e-5])
    momentum, energy = [], []
    for step in sizes:
        _, _, vs = simulate(m, x, v, k, c, step=step, end=TOUCH[1], every=TOUCH[1])
        p = (m[:, :, None] * vs).sum(axis=(2, 3))
        scale = np.abs(m[:, :, None] * vs[0]).sum(axis=(1, 2))
        e0, e1 = kinetic(m[:, :, None], vs[0]), kinetic(m[:, :, None], vs[-1])
        momentum.append(np.sqrt((((p[-1] - p[0]) / scale) ** 2).mean()))
        energy.append(np.sqrt(((e1 / e0 - 1) ** 2).mean()))
    order = np.polyfit(np.log(sizes), np.log(energy), 1)[0]
    table("steps", step=sizes * 1e3, momentum=momentum, energy=energy)
    number("Order", order, ".1f")
    number("StepMomentum", np.floor(np.log10(max(momentum))) + 1, ".0f")
    number("StepEnergyWorst", energy[0] * 100, ".2g")
    number("StepEnergyUsed", energy[list(sizes).index(STEP)] * 1e6, ".1g")


if __name__ == "__main__":
    DATA.mkdir(exist_ok=True)
    for experiment in (one_collision, line, third_law, with_friction, plane, steps):
        print(f"{experiment.__name__} ...", flush=True)
        experiment()
    number("Step", STEP * 1e3, "g")
    number("Seed", SEED, "d")
    lines = [f"\\newcommand{{\\num{name}}}{{{value}}}" for name, value in sorted(numbers.items())]
    (DATA / "numbers.tex").write_text("% Written by scripts/collisions.py; changes here are lost.\n" + "\n".join(lines) + "\n")
    print(f"Wrote {len(numbers)} numbers and {len(list(DATA.glob('*.csv')))} tables to {DATA.name}/")
