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

Synonyms (plan S11): English WordNet (NLTK data mirror, pinned commit) is
normalized to `en_synonyms.tsv` (embedded, BSD-like WordNet license);
German OpenThesaurus data via LibreOffice's `th_de_DE_v2.dat` (derived from
OpenThesaurus, LGPL-2.1) is normalized to `src-tauri/resources/de_synonyms.tsv`
- a separate, replaceable data file (plan §4.5), never embedded in lwh-core.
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
RESOURCES = ROOT / "src-tauri" / "resources"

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
# Synonyms (S11): WordNet via the NLTK data mirror (pinned gh-pages commit)
# and the German thesaurus from the LibreOffice dictionaries repo (pinned
# commit; the .dat file is derived from OpenThesaurus, LGPL-2.1).
WORDNET_ZIP = (
    "https://raw.githubusercontent.com/nltk/nltk_data/"
    "550b6625bcef1f2abff2ff770a5a0d272c9c6b2a/packages/corpora/wordnet.zip"
)
DE_THESAURUS = (
    "https://raw.githubusercontent.com/LibreOffice/dictionaries/"
    "79195b017e6d70151337856c59e7d13d311d6630/de/th_de_DE_v2.dat"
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


def _clean_synonym(form: str) -> str:
    form = form.strip()
    # Hypernyms/hyponyms ("(Oberbegriff)"/"(Unterbegriff)") are not synonyms.
    if "(Oberbegriff)" in form or "(Unterbegriff)" in form:
        return ""
    # Drop trailing usage annotations like " (ugs.)".
    while True:
        cleaned = re.sub(r"\s*\([^)]*\)\s*$", "", form).strip()
        if cleaned == form:
            break
        form = cleaned
    return form


def build_de_synonyms(raw: str) -> str:
    """Normalize the LibreOffice German thesaurus (.dat) to `word<TAB>syn|syn`.

    Keys are lowercased single words; forms keep their original case. The
    first line lists the lowercased forms of capitalized (noun) headwords so
    the UI can capitalize German rhyme suggestions (B22).
    """
    entries: dict[str, list[str]] = {}
    fallback: dict[str, list[str]] = {}
    seen: dict[str, set[str]] = {}
    capitalized: set[str] = set()
    headword: str | None = None
    groups_left = 0
    single = re.compile(r"^[A-Za-zÄÖÜäöüß]+(?:-[A-Za-zÄÖÜäöüß]+)?$")
    for line in raw.splitlines():
        if line.startswith("-|"):
            if headword is None or groups_left <= 0:
                continue
            groups_left -= 1
            forms_in_group = line[2:].split("|")
            # The first form is the canonical written headword ("Stadt" for the
            # lowercased key "stadt"): capitalized => noun (needed for B22).
            if forms_in_group and forms_in_group[0].strip().lower() == headword:
                first = forms_in_group[0].strip()
                if first[:1].isupper():
                    capitalized.add(headword)
            for raw_form in forms_in_group:
                form = _clean_synonym(raw_form)
                if not form or form.startswith("(") or len(form) > 40:
                    # Hypernyms are collected as a fallback for headwords that
                    # have no true synonyms (e.g. "Stadt" only lists hypernyms).
                    if "(Oberbegriff)" in raw_form or "(Unterbegriff)" in raw_form:
                        cleaned = re.sub(r"\s*\([^)]*\)\s*$", "", raw_form).strip()
                        bucket = fallback.setdefault(headword, [])
                        if (
                            cleaned
                            and cleaned.lower() != headword
                            and cleaned.lower() not in {f.lower() for f in bucket}
                            and len(bucket) < 24
                        ):
                            bucket.append(cleaned)
                    continue
                if len(form.split()) > 4 or "\t" in form:
                    continue
                if form.lower() == headword:
                    continue
                bucket = seen.setdefault(headword, set())
                if form.lower() in bucket:
                    continue
                bucket.add(form.lower())
                entries.setdefault(headword, []).append(form)
            continue
        if "|" not in line or line.startswith("UTF-8"):
            headword, groups_left = None, 0
            continue
        word, _, count = line.partition("|")
        word = word.strip()
        if not single.match(word):
            headword, groups_left = None, 0
            continue
        if word[:1].isupper():
            capitalized.add(word.lower())
        headword = word.lower()
        try:
            groups_left = int(count.strip())
        except ValueError:
            groups_left = 0
    for word, forms in fallback.items():
        entries.setdefault(word, forms)
    rows = sorted(entries.items(), key=lambda kv: kv[0].encode("utf-8"))
    lines = ["#capitalized\t" + "|".join(sorted(capitalized))]
    lines += [f"{w}\t{'|'.join(forms[:24])}" for w, forms in rows if forms]
    return "\n".join(lines) + "\n"


def build_en_synonyms(zip_bytes: bytes, freq_words: list[str]) -> str:
    """Normalize WordNet synsets to `word<TAB>syn|syn` (underscores become spaces).

    Only words from the English frequency list become keys (keeps the file
    small and the suggestions common); forms are ranked by that list.
    """
    import io
    import zipfile

    ranks = {w: i for i, w in enumerate(freq_words)}
    per_word: dict[str, set[str]] = {}
    with zipfile.ZipFile(io.BytesIO(zip_bytes)) as archive:
        for name in archive.namelist():
            base = name.rsplit("/", 1)[-1]
            if base not in {"data.verb", "data.adj", "data.adv", "data.noun"}:
                continue
            for line in archive.read(name).decode("utf-8", "replace").splitlines():
                if not line or not line[0].isdigit():
                    continue
                head = line.split(" | ", 1)[0]
                parts = head.split()
                if len(parts) < 4:
                    continue
                try:
                    w_cnt = int(parts[3], 16)
                except ValueError:
                    continue
                lemmas: list[str] = []
                idx = 4
                for _ in range(w_cnt):
                    if idx + 1 >= len(parts):
                        break
                    lemmas.append(parts[idx].replace("_", " "))
                    idx += 2
                for lemma in lemmas:
                    key = lemma.lower()
                    if key not in ranks:
                        continue
                    bucket = per_word.setdefault(key, set())
                    for other in lemmas:
                        if other.lower() != key and 1 < len(other) <= 32:
                            bucket.add(other)
    rows = []
    for word in sorted(per_word, key=lambda w: w.encode("utf-8")):
        forms = sorted(
            per_word[word],
            key=lambda f: (ranks.get(f.lower(), 1_000_000), f),
        )[:24]
        if forms:
            rows.append(f"{word}\t{'|'.join(forms)}")
    return "\n".join(rows) + "\n" if rows else ""


def fetch_bytes(url: str) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": "lwh-lexicon-build"})
    with urllib.request.urlopen(request, timeout=120) as response:
        return response.read()


def outputs() -> list[tuple[Path, str]]:
    en_freq = build_freq(fetch(FREQ.format(lang="en")), EN_WORD, 1)
    result: list[tuple[Path, str]] = [
        (OUT / "en_cmudict.tsv", build_cmudict(fetch(CMUDICT))),
        (OUT / "en_freq.txt", en_freq),
        (OUT / "de_freq.txt", build_freq(fetch(FREQ.format(lang="de")), DE_WORD, 2)),
        (OUT / "hyph_en_us.pat", fetch(HYPH.format(name="hyph-en-us.pat.txt"))),
        (OUT / "hyph_en_us.hyp", fetch(HYPH.format(name="hyph-en-us.hyp.txt"))),
        (OUT / "hyph_de_1996.pat", fetch(HYPH.format(name="hyph-de-1996.pat.txt"))),
        (
            OUT / "en_synonyms.tsv",
            build_en_synonyms(fetch_bytes(WORDNET_ZIP), en_freq.splitlines()),
        ),
        (
            RESOURCES / "de_synonyms.tsv",
            build_de_synonyms(fetch_bytes(DE_THESAURUS).decode("utf-8")),
        ),
    ]
    return result


def digest(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="compare instead of writing")
    args = parser.parse_args()
    stale = []
    for target, text in outputs():
        name = target.name
        if args.check:
            current = target.read_text(encoding="utf-8") if target.exists() else ""
            state = "ok" if current == text else "STALE"
            if state != "ok":
                stale.append(name)
            print(f"{state:5} {name} ({digest(text)})")
        else:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(text, encoding="utf-8", newline="\n")
            print(f"wrote {name}: {len(text.splitlines())} lines ({digest(text)})")
    return 1 if stale else 0


if __name__ == "__main__":
    sys.exit(main())
