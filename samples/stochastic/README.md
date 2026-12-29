# Stochastic processes, week by week

A course of homework as one folder: five finished sheets, and a sixth for you.
The proofs are complete, so the sheets are also something to look things up in.

| Sheet | About | Shows |
| --- | --- | --- |
| 1 | Markov chains | chains as drawings, a table read from `data/tosses.csv` |
| 2 | The long run, stationary distributions | bars that compare theory with an experiment |
| 3 | Random walks, ruin | a plot of formulas and data |
| 4 | Poisson processes | a plot with steps |
| 5 | Martingales | five random runs in one plot |
| 6 | Umbrellas, waiting, products | empty: yours |

All sheets share `preamble.tex`. `scripts/simulate.py` does the experiments, and writes `data/`.

## Things to try

1. In sheet 6, go into the first `solution`, type `chain` and Tab: a drawing of a Markov chain. Tab goes through its states and probabilities.
2. In a formula, type `trans` and Tab for a transition matrix, or `stat` and Tab for the stationary distribution.
3. Type `PP` or `EE` and Tab in a sentence: they bring their own dollar signs. One Tab more than there are places leaves the formula.
4. Open `scripts/simulate.py`, change `SEED`, and press F5. Underleaf asks before a project may run anything. The dots and runs on the sheets are then different ones.
5. Right-click `data/tosses.csv` and choose "Insert into the text".
6. Press F12 on a `\cref` to go to what it refers to, and Alt+Left to come back.

The samples `algebra` and `combinatorics` are courses like this one.
