# Combinatorics, week by week

A course of homework as one folder: five finished sheets, and a sixth for you.
The proofs are complete, so the sheets are also something to look things up in.

| Sheet | About | Shows |
| --- | --- | --- |
| 1 | Counting, lattice paths | a drawing on a grid |
| 2 | Pigeonholes, inclusion and exclusion | a table read from `data/derangements.csv` |
| 3 | Generating functions, partitions | long formulas, tiles, another table |
| 4 | Catalan numbers | a plot of a formula and data |
| 5 | Graphs, trees, Ramsey numbers | drawings of graphs |
| 6 | Double counting, tournaments, matchings | empty: yours |

All sheets share `preamble.tex`. `scripts/count.py` counts the slow way, one case at a time, and writes `data/`.

## Things to try

1. In sheet 6, go into the first `solution`, type `$`, then `bin` and Tab: a binomial coefficient. Tab goes to its next place.
2. Type `coef` or `gf` and Tab in a sentence: they bring their own dollar signs. One Tab more than there are places leaves the formula.
3. Type `indu` and Tab for a proof by induction. Its variable changes everywhere at once.
4. Type `graph` and Tab for a drawing with three vertices.
5. Right-click `data/partitions.csv` and choose "Insert into the text".
6. Open `scripts/count.py`, change `POINTS` to 6, and press F5. Underleaf asks before a project may run anything. The plot on sheet 4 changes with it.
7. Double-click something in the PDF to get to its source.

The samples `algebra` and `stochastic` are courses like this one.
