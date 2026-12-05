"""Create a reproducible release ZIP using only the Python standard library."""
import hashlib
import json
import sys
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

root = Path(__file__).resolve().parent.parent / "skill" / "electron-runtime-debug"
if len(sys.argv) != 2:
    raise SystemExit("usage: package-skill.py <output.zip>")
destination = Path(sys.argv[1]).resolve()
if destination.is_relative_to(root):
    raise SystemExit("release archive must be outside the Skill directory")
destination.parent.mkdir(parents=True, exist_ok=True)
manifest = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
if manifest.get("schemaVersion") != 2 or manifest.get("kind") != "instruction-only":
    raise SystemExit("expected instruction-only manifest")
sources = sorted(root.rglob("*"))
files = {}
for source in sources:
    if source.is_symlink():
        raise SystemExit(f"symlink not allowed in release package: {source.name}")
    if source.is_file():
        name = source.relative_to(root).as_posix()
        if name != "manifest.json" and not (name.endswith(".md") or name == "LICENSE"):
            raise SystemExit(f"unexpected executable/data in release package: {name}")
        files[name] = source.read_bytes()
expected = manifest.get("files", {})
if set(files) - {"manifest.json"} != set(expected):
    raise SystemExit("manifest does not match the package file set")
for name, digest in expected.items():
    if hashlib.sha256(files[name]).hexdigest() != digest:
        raise SystemExit(f"manifest digest mismatch: {name}")
with ZipFile(destination, "w", compression=ZIP_DEFLATED, compresslevel=9) as archive:
    for relative, content in sorted(files.items()):
        name = "electron-runtime-debug/" + relative
        info = ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
        info.create_system = 3
        info.compress_type = ZIP_DEFLATED
        info.external_attr = 0o100644 << 16
        archive.writestr(info, content, compresslevel=9)
print(destination)
