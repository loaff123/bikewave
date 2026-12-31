"""Independent exhaustive test for BikeWave. Run python3 -B reference.py."""
import json
import subprocess
from copy import deepcopy
from itertools import product
from pathlib import Path
from random import Random

SEED = 69066
COUNT = 512


def slots(p, direction):
    """Tabulate safe unit departures for each signal and each signed shift."""
    c = p["cycle"]
    signals = p["signals"]
    table = [None] * len(signals)
    lo = hi = 0
    j = 1 + 2 * direction
    indices = range(len(signals))
    for i in reversed(indices) if direction else indices:
        signal = signals[i]
        start, green = signal[j:j + 2]
        table[i] = {}
        for shift in range(-signal[-1], signal[-1] + 1):
            lit = {(start + shift + t) % c for t in range(green)}
            # For departures in [t,t+1), all possible arrivals are exactly
            # the union of unit slots at t+lo through t+hi, both included.
            table[i][shift] = {t for t in range(c)
                               if all((t + dt) % c in lit for dt in range(lo, hi + 1))}
        leg = i - direction
        if 0 <= leg < len(p["legs"]):
            lo += p["legs"][leg][j]
            hi += p["legs"][leg][j + 1]
    return table


def earliest(table, shifts, c):
    legal = set.intersection(*(row[s] for row, s in zip(table, shifts)))
    first = {}
    for t in sorted(legal):
        for w in range(1, c + 1):
            if (t + w - 1) % c not in legal:
                break
            first.setdefault(w, t)
    return first


def enumerate_plans(p, tables):
    """For fixed shifts the two launch phases can be chosen independently."""
    winners = {}
    for shifts in product(*tables[0]):
        f, r = [earliest(table, shifts, p["cycle"]) for table in tables]
        cost = sum(map(abs, shifts))
        for width in f.keys() & r.keys():
            # With phases fixed every minimum-cost vector attains each local
            # minimum absolute shift. Signed lexicographic order breaks ties.
            rank = (cost, [f[width], r[width]], list(shifts))
            if width not in winners or rank < winners[width]:
                winners[width] = rank
    rows = [dict(width=0, cost=0, starts=None, shifts=[0] * len(p["signals"]))]
    for width, (cost, starts, shifts) in sorted(winners.items()):
        rows.append(dict(width=width, cost=cost, starts=starts, shifts=shifts))
    return rows


def check(p, tables, expected, result):
    rows = result["frontier"]
    if [row["width"] for row in rows] != list(range(len(expected))):
        return "frontier coverage"
    if rows[0] != expected[0]:
        return "fallback"
    for row, optimum in zip(rows[1:], expected[1:]):
        shifts = row["shifts"]
        if len(shifts) != len(tables[0]) or any(
                type(s) is not int or s not in tab for s, tab in zip(shifts, tables[0])):
            return "shift limits"
        if row["cost"] != sum(map(abs, shifts)):
            return "cost accounting"
        c = p["cycle"]
        if len(row["starts"]) != 2 or any(type(t) is not int or not 0 <= t < c for t in row["starts"]):
            return "phase range"
        for table, t in zip(tables, row["starts"]):
            for tab, s in zip(table, shifts):
                if any((t + dt) % c not in tab[s] for dt in range(row["width"])):
                    return "unsafe arrival"
        if row["cost"] != optimum["cost"]:
            return "minimum cost"
        if row["starts"] != optimum["starts"]:
            return "phase tie"
        if shifts != optimum["shifts"]:
            return "signed tie"
    best = max((x for x in expected if x["cost"] <= p["budget"]), key=lambda x: x["width"])
    if result["best"] != best:
        return "budget selection"
    return None


def fixtures():
    # Exact half-cycle tie, uncertainty at both endpoints, wrapped schedule,
    # cost vs phase ties, then loss of every positive width and a long route.
    return [
        dict(cycle=6, budget=3, signals=[["A", 0, 1, 0, 1, 0], ["B", 3, 1, 3, 1, 3]],
             legs=[[20, 6, 6, 6, 6]]),
        dict(cycle=7, budget=0, signals=[["A", 0, 5, 0, 4, 0], ["B", 0, 4, 0, 5, 0]],
             legs=[[40, 7, 9, 7, 9]]),
        dict(cycle=7, budget=1, signals=[["A", 6, 3, 5, 3, 1], ["B", 6, 3, 5, 3, 1]],
             legs=[[40, 7, 7, 7, 7]]),
        dict(cycle=6, budget=0, signals=[["A", 0, 3, 2, 3, 1], ["B", 1, 3, 3, 3, 1]],
             legs=[[40, 6, 6, 6, 6]]),
        dict(cycle=6, budget=6, signals=[["A", 0, 5, 0, 5, 3], ["B", 0, 5, 0, 5, 3]],
             legs=[[1, 1, 900, 1, 1]]),
        dict(cycle=150, budget=1800, signals=[[f"S{i}", 93, 149, 62, 149, 0] for i in range(24)],
             legs=[[5000, 900, 900, 900, 900] for _ in range(23)]),
    ]


def generated():
    rng = Random(SEED)
    for k in range(COUNT):
        c = rng.randint(6, 13)
        n = rng.randint(2, 4)
        legs = []
        for _ in range(n - 1):
            leg = [rng.randint(1, 5000)]
            for _ in range(2):
                lo = rng.randint(1, 4 * c)
                leg.extend([lo, lo + rng.randint(0, 2 if k % 3 else 0)])
            legs.append(leg)
        phases = [rng.randrange(c), rng.randrange(c)]
        signals = []
        for i in range(n):
            cap = rng.randint(0, 2)
            delta = rng.randint(-cap, cap)
            signal = [f"S{i}"]
            for d in range(2):
                j = 1 + 2 * d
                path = legs[i:] if d else legs[:i]
                arrival = phases[d] + sum(leg[j] for leg in path)
                spread = sum(leg[j + 1] - leg[j] for leg in path)
                if k % 4 == 0:
                    start, green = rng.randrange(c), rng.randint(1, c - 1)
                else:
                    green = rng.randint(min(c - 1, spread + 1), c - 1)
                    start = (arrival - delta - rng.randrange(max(1, green - spread))) % c
                signal.extend([start, green])
            signals.append(signal + [cap])
        yield dict(cycle=c, budget=rng.randint(0, sum(s[-1] for s in signals)),
                   signals=signals, legs=legs)


def negative_controls(cases, results):
    tests = [
        (0, "signed tie", -1, dict(shifts=[0, 3])),
        (0, "shift limits", -1, dict(shifts=[1, -3])),
        (0, "cost accounting", -1, dict(cost=2)),
        (1, "unsafe arrival", -1, dict(starts=[1, 0])),
        (2, "phase range", 1, dict(starts=[7, 0])),
        (2, "minimum cost", 1, dict(shifts=[1, 0], cost=1)),
        (3, "phase tie", -1, dict(starts=[1, 3], shifts=[1, 0])),
        (3, "fallback", 0, dict(starts=[0, 0])),
        (3, "frontier coverage", 1, None),
        (3, "budget selection", None, None),
    ]
    for i, reason, index, changes in tests:
        p = cases[i]
        tables = [slots(p, d) for d in range(2)]
        bad = deepcopy(results[i])
        if index is None:
            bad["best"] = bad["frontier"][-1]
        elif changes is None:
            bad["frontier"].pop(index)
        else:
            bad["frontier"][index].update(changes)
        observed = check(p, tables, enumerate_plans(p, tables), bad)
        if observed != reason:
            raise AssertionError((reason, observed, bad))
    return [t[1] for t in tests]


def main():
    cases = fixtures() + list(generated())
    output = subprocess.run(["node", "cli.mjs", "batch"], cwd=Path(__file__).parent,
                            input=json.dumps(cases), text=True, stdout=subprocess.PIPE, check=True)
    results = json.loads(output.stdout)
    if len(results) != len(cases):
        raise AssertionError("batch length mismatch")
    rows = impossible = odd = limited = 0
    for i, (p, result) in enumerate(zip(cases, results)):
        tables = [slots(p, d) for d in range(2)]
        expected = enumerate_plans(p, tables)
        reason = check(p, tables, expected, result)
        if reason:
            raise SystemExit(json.dumps(dict(index=i, error=reason, input=p,
                                             expected=expected, actual=result)))
        rows += len(expected)
        impossible += len(expected) == 1
        odd += p["cycle"] % 2
        limited += result["best"]["width"] < expected[-1]["width"]
    rejected = negative_controls(cases, results)
    print(json.dumps(dict(seed=SEED, generated=COUNT, cases=len(cases), rows=rows,
                          impossible=impossible, odd=odd, even=len(cases) - odd,
                          budgetLimited=limited, rejected=len(rejected), controls=rejected),
                     separators=(",", ":")))


if __name__ == "__main__":
    main()
