"""Embebe models.json + STL en base64 para el build de un solo HTML.

No usa build123d: lee lo que ya generó export_models.py.
"""

from __future__ import annotations

import base64
import json
from pathlib import Path

PLATFORM_DIR = Path(__file__).resolve().parents[1]
PUBLIC_DIR = PLATFORM_DIR / "public"
OUT = PLATFORM_DIR / "src" / "lib" / "models-embedded.json"


def main() -> None:
    payload = json.loads((PUBLIC_DIR / "models" / "models.json").read_text(encoding="utf-8"))
    total = 0
    for model in payload["models"].values():
        for part in model["parts"]:
            stl_path = PUBLIC_DIR / part["file"]
            data = stl_path.read_bytes()
            part["stlBase64"] = base64.b64encode(data).decode("ascii")
            total += len(data)
    OUT.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    print(f"Embebido: {OUT.relative_to(PLATFORM_DIR)} ({OUT.stat().st_size // 1024} KB, {total // 1024} KB de STL)")


if __name__ == "__main__":
    main()
