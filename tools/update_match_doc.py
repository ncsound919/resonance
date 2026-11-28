#!/usr/bin/env python3
"""Splice the generated measurement tables into docs/REFERENCE_MATCH.md.

The document carries two marker pairs; everything between a pair is replaced
with the output of the matching generator, so no per-cell number in the doc is
hand-copied:

    <!-- BEGIN GENERATED TABLES ... -->  tools/ref_report.py   (rounds 1-4)
    <!-- BEGIN ROUND5 TABLES ... -->     tools/r5_report.py    (round 5)

    python tools/update_match_doc.py
    python tools/update_match_doc.py --check    # exit 1 if the doc is stale
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOC = ROOT / "docs" / "REFERENCE_MATCH.md"

BLOCKS = [
    ("<!-- BEGIN GENERATED TABLES", "<!-- END GENERATED TABLES -->", "ref_report.py"),
    ("<!-- BEGIN ROUND5 TABLES", "<!-- END ROUND5 TABLES -->", "r5_report.py"),
]


def splice(doc: str, begin: str, end: str, script: str) -> tuple[str, int]:
    if begin not in doc or end not in doc:
        raise SystemExit(f"markers missing from docs/REFERENCE_MATCH.md: {begin}")
    begin_at = doc.index(begin)
    begin_end = doc.index("\n", begin_at)
    begin_line = doc[begin_at:begin_end].strip()
    end_at = doc.index(end)
    head = doc[:begin_at]
    tail = doc[end_at + len(end):]

    out = subprocess.run([sys.executable, str(ROOT / "tools" / script)],
                         capture_output=True, cwd=ROOT)
    if out.returncode != 0:
        sys.stderr.write(out.stderr.decode())
        raise SystemExit(out.returncode)
    tables = out.stdout.decode("utf-8").replace("\r\n", "\n").strip("\n")
    return f"{head}{begin_line}\n\n{tables}\n\n{end}{tail}", len(tables.splitlines())


def main() -> int:
    doc = DOC.read_text(encoding="utf-8")
    rows = 0
    for begin, end, script in BLOCKS:
        doc, n = splice(doc, begin, end, script)
        rows += n
    if "--check" in sys.argv:
        if doc != DOC.read_text(encoding="utf-8"):
            print("docs/REFERENCE_MATCH.md is stale: run tools/update_match_doc.py")
            return 1
        print("docs/REFERENCE_MATCH.md is up to date with the JSON results")
        return 0
    DOC.write_text(doc, encoding="utf-8", newline="\n")
    print(f"injected {rows} lines from {len(BLOCKS)} generators")
    return 0


if __name__ == "__main__":
    sys.exit(main())
