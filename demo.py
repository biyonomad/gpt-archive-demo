"""Create the fictional local archive with the recovered V1 and V2.1 processors."""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent

def build(destination=ROOT):
    p = ROOT / "processing"
    with tempfile.TemporaryDirectory(prefix="archive-demo-") as folder:
        stage = Path(folder)
        (stage / "processing").mkdir()
        (stage / "processing/category_rules.json").write_bytes((p / "category_rules.json").read_bytes())
        commands = [
            [p / "build_history.py", "--archive", ROOT / "fixtures", "--output", stage,
             "--extraction-report", ROOT / "fixtures/extraction.json"],
            [p / "build_discovery.py", "--project", stage, "--archive", ROOT / "fixtures"],
            [p / "build_v21.py", "--project", stage],
        ]
        for command in commands:
            subprocess.run([sys.executable, *map(str, command)], check=True, stdout=subprocess.DEVNULL)
        path = stage / "data/discovery.json"
        discovery = json.loads(path.read_text())
        discovery.pop("source_archive", None)
        discovery["source_files"] = {key: Path(value).name for key, value in discovery["source_files"].items()}
        path.write_text(json.dumps(discovery, ensure_ascii=False))
        data = destination / "data"
        if data.is_symlink():
            raise ValueError("The generated data directory must be a real directory.")
        data.mkdir(exist_ok=True)
        for f in (stage / "data").glob("*.json"):
            if f.name in {"category-reclassification-audit.json", "processing-summary.json"}:
                continue
            final = data / f.name
            with tempfile.NamedTemporaryFile(dir=data, delete=False) as out:
                out.write(f.read_bytes())
            Path(out.name).replace(final)

if __name__ == "__main__":
    build()
