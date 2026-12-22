"""Build an offline HTML playtest of the shared C++ game with WASI SDK 25.

Run after generating the native game's Content/Data files, for example
  python3 Unreal/Preview/build.py --sdk /opt/wasi-sdk --out ../native-preview.html
"""
import argparse
import base64
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

PREVIEW = Path(__file__).resolve().parent
PROJECT = PREVIEW.parent / "Fude"
SOURCE = PROJECT / "Source" / "Fude"
DATA = PROJECT / "Content" / "Data"


def encode(path):
    return base64.b64encode(path.read_bytes()).decode("ascii")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sdk", type=Path, default=os.environ.get("WASI_SDK_PATH"))
    parser.add_argument("--out", type=Path, default=Path("native-preview.html"))
    args = parser.parse_args()
    if not args.sdk:
        parser.error("Pass --sdk or set WASI_SDK_PATH to your WASI SDK directory.")

    textures = ["letters", "actors", "bosses"] + [f"map-{i}" for i in range(1, 13)]
    bundle = {
        "book": encode(DATA / "Book.tsv"),
        "images": [encode(DATA / (name + ".png")) for name in textures],
    }
    with TemporaryDirectory() as temp:
        module = Path(temp) / "game.wasm"
        subprocess.run([
            args.sdk / "bin" / "clang++", "-std=c++17", "-O2", "-fno-exceptions",
            "-fno-rtti", "-mexec-model=reactor", "-Wl,--strip-all",
            "-I", SOURCE / "Public", SOURCE / "Private" / "FudeGame.cpp", SOURCE / "Private" / "FudeDisplay.cpp",
            PREVIEW / "Bridge.cpp", "-o", module,
        ], check=True)
        bundle["wasm"] = encode(module)

    template = (PREVIEW / "play.html").read_text(encoding="utf-8")
    license_text = (DATA / "Noto-LICENSE.txt").read_text(encoding="utf-8")
    html = template.replace("/*FONT_LICENSE*/", f"/*\n{license_text}\n*/")
    args.out.write_text(html.replace("null /*BUNDLE*/", json.dumps(bundle)), encoding="utf-8")
    print(f"Built {args.out} ({args.out.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
