"""Per-country site files: a country page downloads one small file, not the whole set.

`regional.json` (all countries, about 1.3 MB) stays as it is for the archive and other readers;
the site build splits it into `regional/<ISO3>.json`, each with the same top-level fields and
only that country under "countries", so every per-country entry is byte-for-byte the same data.

Standard library only: the site build runs it with the runner's own Python, without installing
the package (`python3 -I src/geointel/risk/site_split.py regional.json out/regional`).
"""

import json
import re
import sys
from pathlib import Path

_CODE = re.compile(r"[A-Z]{3}")


def dumps(payload: object) -> str:
    """Compact JSON, as the pipeline writes every site file (no indentation, UTF-8 text)."""
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":"))


def split_by_country(source: Path, out_dir: Path) -> list[str]:
    """Write one file per country code; returns the codes written.

    Codes that are not three capital letters are skipped (they would not be safe file names);
    the pipeline only produces ISO 3166-1 alpha-3 codes (and XKX), so none is expected.
    """
    data = json.loads(source.read_text(encoding="utf-8"))
    meta = {k: v for k, v in data.items() if k != "countries"}
    out_dir.mkdir(parents=True, exist_ok=True)
    written = []
    for code, entry in (data.get("countries") or {}).items():
        if not _CODE.fullmatch(code):
            print(f"[site-split] skipped unexpected code {code!r}", file=sys.stderr)
            continue
        (out_dir / f"{code}.json").write_text(
            dumps({**meta, "countries": {code: entry}}), encoding="utf-8"
        )
        written.append(code)
    return written


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    if len(args) != 2:
        print("usage: site_split.py SOURCE.json OUT_DIR", file=sys.stderr)
        return 2
    source, out_dir = Path(args[0]), Path(args[1])
    if not source.is_file():
        print(f"[site-split] {source} not found: nothing to split")
        return 0
    codes = split_by_country(source, out_dir)
    print(f"[site-split] {source.name}: {len(codes)} countries -> {out_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
