# Shortcuts for trying and testing Meranti. `just` alone lists them.

set positional-arguments

app := justfile_directory() / "src-tauri/target/debug/meranti"
# Outside the repository, so that the Git panel doesn't show Meranti's own.
copies := env("XDG_CACHE_HOME", home_directory() / ".cache") / "meranti-samples"

_default:
    @just --list --unsorted

# Open a copy of a sample, with what you changed in it before: just try thesis
try sample="momentum": (_copy sample) build
    @"{{app}}" "{{copies}}/{{sample}}"

# Put the copy of a sample in the trash, then open a new one
fresh sample="momentum": (_known sample)
    @[ ! -e "{{copies}}/{{sample}}" ] || gio trash "{{copies}}/{{sample}}"
    @just try "{{sample}}"

# Open the app without a project, or with a folder of yours: just open ~/thesis
[no-cd]
open *folder: build
    @"{{app}}" "$@"

# List the samples
samples:
    @ls "{{justfile_directory()}}/samples"

# Build the app for testing (quick if little changed)
build: _tools
    #!/usr/bin/env bash
    echo "Building Meranti (minutes the first time, then seconds)…"
    out=$(pnpm tauri build --debug --no-bundle 2>&1) || { echo "$out"; exit 1; }

# Types and the quick tests, a minute or less
test: _tools
    pnpm exec tsc
    pnpm test
    cd src-tauri && cargo test

# Also really compile the samples; takes minutes, and TeX Live
test-all: test
    cd src-tauri && cargo test -- --ignored --skip real_papers

_known sample:
    @[ -n "{{sample}}" ] && [ -d "samples/{{sample}}" ] || { echo "There is no sample called '{{sample}}'. There are:"; ls samples; exit 1; }

_copy sample: (_known sample)
    @# From before the app was renamed.
    @[ -e "{{copies}}" ] || [ ! -d "{{parent_directory(copies)}}/underleaf-samples" ] || mv "{{parent_directory(copies)}}/underleaf-samples" "{{copies}}"
    @mkdir -p "{{copies}}"
    @[ -e "{{copies}}/{{sample}}" ] || cp -r "samples/{{sample}}" "{{copies}}/{{sample}}"

# What a fresh clone lacks.
_tools:
    @[ -d node_modules ] || pnpm install
    @[ -x src-tauri/binaries/tectonic ] || pnpm fetch-tools
