import json
import subprocess
import sys
from pathlib import Path

from geointel.risk import site_split


def _regional(tmp_path: Path) -> Path:
    payload = {
        "generated_at": "2026-12-10T17:30:31+00:00",
        "model_version": "1.22.1",
        "countries": {
            "UKR": {"level_median": 3, "regions": [{"code": "UKR-1", "ru": "Киев", "level": 3}]},
            "JPN": {"level_median": 1, "regions": []},
            "../x": {"level_median": 9},
        },
    }
    source = tmp_path / "regional.json"
    source.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    return source


def test_split_keeps_each_country_and_the_header(tmp_path):
    source = _regional(tmp_path)
    out = tmp_path / "regional"
    codes = site_split.split_by_country(source, out)
    assert codes == ["UKR", "JPN"]
    full = json.loads(source.read_text(encoding="utf-8"))
    for code in codes:
        part = json.loads((out / f"{code}.json").read_text(encoding="utf-8"))
        assert part["generated_at"] == full["generated_at"]
        assert part["model_version"] == full["model_version"]
        # Identical content: the per-country entry is the same data as in the whole file.
        assert part["countries"] == {code: full["countries"][code]}
    # An unsafe code is never written as a file name.
    assert sorted(p.name for p in out.iterdir()) == ["JPN.json", "UKR.json"]


def test_split_files_are_compact_utf8(tmp_path):
    out = tmp_path / "regional"
    site_split.split_by_country(_regional(tmp_path), out)
    text = (out / "UKR.json").read_text(encoding="utf-8")
    assert "Киев" in text  # not \u-escaped
    assert "\n" not in text and ": " not in text and ", " not in text


def test_script_runs_without_the_package(tmp_path):
    # The site build calls it with the runner's own Python (-I: no installed package, no cwd).
    source = _regional(tmp_path)
    script = Path(site_split.__file__)
    run = subprocess.run(
        [sys.executable, "-I", str(script), str(source), str(tmp_path / "out")],
        capture_output=True,
        text=True,
        check=True,
    )
    assert "2 countries" in run.stdout
    assert (tmp_path / "out" / "UKR.json").is_file()


def test_missing_source_is_not_an_error(tmp_path):
    assert site_split.main([str(tmp_path / "none.json"), str(tmp_path / "out")]) == 0
    assert not (tmp_path / "out").exists()
