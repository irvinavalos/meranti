#!/usr/bin/env bash
# Keeps what Claude reads short and true: a limit of words for each file, and no
# paths in docs/map.md that are gone. Shorten a file rather than raising its limit.
set -euo pipefail
cd "$(dirname "$0")/.."
bad=0
while read -r limit file; do
  words=$(wc -w < "$file")
  [ "$words" -le "$limit" ] || { echo "$file has $words words; the limit is $limit."; bad=1; }
done <<'END'
430 CLAUDE.md
450 docs/roadmap.md
700 docs/architecture.md
1150 docs/decisions.md
500 docs/design.md
350 docs/subagents.md
350 docs/packaging.md
END
# The first column has the paths, in backticks.
while read -r path; do
  [ -e "$path" ] || { echo "docs/map.md names $path, which doesn't exist."; bad=1; }
done < <(grep '^| `' docs/map.md | cut -d'|' -f2 | grep -o '`[^`]*`' | tr -d '`' | grep /)
exit $bad
