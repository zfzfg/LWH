#!/usr/bin/env python3
"""Reproducible lexicon build for LWH phonetics (plan S10, D49).

Downloads the third-party sources at pinned commits, normalizes them and
writes the data files that `lwh-core` embeds at compile time:

    crates/lwh-core/data/phonetics/
        en_cmudict.tsv        word <TAB> ARPAbet (first pronunciation), sorted bytewise
        en_freq.txt           English words by frequency (rank = line number)
        de_freq.txt           German words by frequency (rank = line number)
        hyph_en_us.pat        Liang hyphenation patterns (American English)
        hyph_en_us.hyp        hyphenation exceptions (American English)
        hyph_de_1996.pat      Liang hyphenation patterns (German, reformed spelling)

`de_lexicon.tsv` in the same folder is hand-written LWH data (not generated).

Usage:  python tools/lexicon/build.py            (needs network access)
        python tools/lexicon/build.py --check    (verifies the checked-in files)
"""

from __future__ import annotations

import argparse
import hashlib
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "crates" / "lwh-core" / "data" / "phonetics"

CMUDICT = (
    "https://raw.githubusercontent.com/cmusphinx/cmudict/"
    "74790861f652b15e4ac49015a90074ad62a27690/cmudict.dict"
)
FREQ = (
    "https://raw.githubusercontent.com/hermitdave/FrequencyWords/"
    "525f9b560de45753a5ea01069454e72e9aa541c6/content/2018/{lang}/{lang}_50k.txt"
)
HYPH = (
    "https://raw.githubusercontent.com/hyphenation/tex-hyphen/"
    "5684c0f51c0b81133db2efbe60a408b4155a3ff5/hyph-utf8/tex/generic/hyph-utf8/patterns/txt/{name}"
)

EN_WORD = re.compile(r"^[a-z][a-z']*$|^'[a-z]+$")
DE_WORD = re.compile(r"^[a-zäöüß]+$")
VARIANT = re.compile(r"\(\d+\)$")


def fetch(url: str) -> str:
    request = urllib.request.Request(url, headers={"User-Agent": "lwh-lexicon-build"})
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read().decode("utf-8")


def build_cmudict(raw: str) -> str:
    entries: dict[str, str] = {}
    for line in raw.splitlines():
        line = line.split("#", 1)[0].strip()
        if not line:
            continue
        word, _, phones = line.partition(" ")
        if VARIANT.search(word):
            continue  # keep the first (most common) pronunciation only
        if not EN_WORD.match(word) or word in entries:
            continue
        entries[word] = " ".join(phones.split())
    rows = sorted(entries.items(), key=lambda kv: kv[0].encode("utf-8"))
    return "".join(f"{w}\t{p}\n" for w, p in rows)


def build_freq(raw: str, pattern: re.Pattern[str], min_len: int) -> str:
    seen: set[str] = set()
    words: list[str] = []
    for line in raw.splitlines():
        word = line.split(" ", 1)[0].strip().lower()
        if len(word) < min_len or not pattern.match(word) or word in seen:
            continue
        seen.add(word)
        words.append(word)
    return "".join(f"{w}\n" for w in words)


def outputs() -> dict[str, str]:
    return {
        "en_cmudict.tsv": build_cmudict(fetch(CMUDICT)),
        "en_freq.txt": build_freq(fetch(FREQ.format(lang="en")), EN_WORD, 1),
        "de_freq.txt": build_freq(fetch(FREQ.format(lang="de")), DE_WORD, 2),
        "hyph_en_us.pat": fetch(HYPH.format(name="hyph-en-us.pat.txt")),
        "hyph_en_us.hyp": fetch(HYPH.format(name="hyph-en-us.hyp.txt")),
        "hyph_de_1996.pat": fetch(HYPH.format(name="hyph-de-1996.pat.txt")),
    }


def digest(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="compare instead of writing")
    args = parser.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    stale = []
    for name, text in outputs().items():
        target = OUT / name
        if args.check:
            current = target.read_text(encoding="utf-8") if target.exists() else ""
            state = "ok" if current == text else "STALE"
            if state != "ok":
                stale.append(name)
            print(f"{state:5} {name} ({digest(text)})")
        else:
            target.write_text(text, encoding="utf-8", newline="\n")
            print(f"wrote {name}: {len(text.splitlines())} lines ({digest(text)})")
    return 1 if stale else 0


if __name__ == "__main__":
    sys.exit(main())
