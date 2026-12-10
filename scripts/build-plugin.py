#!/usr/bin/env python3
"""Build the standalone Structure Agent Plugins ZIP with a stable file layout."""

import argparse
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
FILES = (
    "assets/icon.png",
    "assets/icon-dark.png",
    "mcp.json",
    "plugin.json",
    "skills/structure-fork/SKILL.md",
)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", nargs="?", type=Path, default=ROOT / "dist/structure-fork.zip")
    output = parser.parse_args().output.resolve()
    source = ROOT / "plugin"
    if output.is_relative_to(source):
        parser.error("Place the archive outside the plugin source directory.")

    files = {}
    for name in FILES:
        path = source / name
        if path.resolve() != path or not path.is_file():
            parser.error(f"Missing or symlinked plugin component: {name}")
        files[name] = path.read_bytes()

    output.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(output, "w") as archive:
        for name, content in files.items():
            entry = ZipInfo(f"structure-fork/{name}", date_time=(1980, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, content, compress_type=ZIP_DEFLATED, compresslevel=9)
    print(output)


if __name__ == "__main__":
    main()
