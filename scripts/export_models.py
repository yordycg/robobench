"""Exporta P1/P2/P3 a STL + models.json para la plataforma web.

La fuente de verdad sigue siendo learning/exercises/w3-c1/foot/skeleton_cad.py.
Este script solo copia mallas y metadatos a platform/public/models.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from build123d import export_stl

PLATFORM_DIR = Path(__file__).resolve().parents[1]
REPO_DIR = PLATFORM_DIR.parent
FOOT_DIR = REPO_DIR / "learning" / "exercises" / "w3-c1" / "foot"
sys.path.insert(0, str(FOOT_DIR))

from skeleton_cad import (  # noqa: E402
    COLORS,
    GROUPS,
    PART_INFO,
    build_proposal,
)

OUT_DIR = PLATFORM_DIR / "public" / "models"

LINKS = {
    "P1": [
        {"a": [72, 0, 78], "ga": "foot", "b": [108, 0, 26], "gb": "toe", "kind": "rod"},
        {"a": [45, 0, 79], "ga": "fixed", "b": [72, 0, 80], "gb": "foot", "kind": "rod"},
    ],
    "P2": [
        {"a": [80, 0, 42], "ga": "foot", "b": [120, 0, 26], "gb": "toe", "kind": "spring"},
        {"a": [45, 0, 79], "ga": "fixed", "b": [72, 0, 80], "gb": "foot", "kind": "rod"},
    ],
    "P3": [
        {"a": [75, 0, 143.5], "ga": "fixed", "b": [65, 0, 78], "gb": "foot", "kind": "rod"},
        {"a": [86, 24, 61.5], "ga": "foot", "b": [108, 0, 26], "gb": "toe", "kind": "rod"},
    ],
}

DESCRIPTIONS = {
    "P1": {
        "title": "P1 · A — Guía literal",
        "sub": "T invertida + revolute de tobillo + U de puntera. Un servo mueve el tobillo y una biela arrastra la puntera.",
        "points": [
            "1 servo (MG996R) fuera del pie",
            "Tobillo y puntera acoplados por la biela",
            "La T, el codo y los tubos son la estructura",
            "Sin suela: el apoyo es el PVC",
        ],
        "servos": 1,
    },
    "P2": {
        "title": "P2 · A+ — Puntera pasiva",
        "sub": "Igual que P1, pero la puntera no está atada al servo: un elástico la empuja contra un tope.",
        "points": [
            "1 servo solo para el tobillo",
            "Puntera pasiva con elástico y tope",
            "Menos control, más simple y barato",
            "La puntera se adapta al piso",
        ],
        "servos": 1,
    },
    "P3": {
        "title": "P3 · B — Tubo + rodamientos 688ZZ",
        "sub": "El tobillo es un tubo de PVC con dos rodamientos 688ZZ y eje de 8 mm; la puntera tiene bisagra y servo propio.",
        "points": [
            "2 servos: tobillo y puntera independientes",
            "2 rodamientos 688ZZ dentro del tubo",
            "Eje de 8 mm y eje de 4 mm",
            "La T superior hace de barril del tobillo",
        ],
        "servos": 2,
    },
}

MODULE_EXCLUDE = {
    "leg_stub",
    "leg_knuckle",
    "leg_clevis",
    "servo_ankle",
    "servo_bracket",
    "ankle_servo_link",
}

DENSITY = {
    "pvc": 1.40e-3,
    "petg": 1.27e-3,
    "steel": 7.85e-3,
}


def _density_for(name: str) -> float:
    if name.startswith("pvc_") or name == "leg_stub":
        return DENSITY["pvc"]
    if name.startswith("axle") or name.startswith("bearing") or name in {
        "coupling_rod",
        "servo_link",
        "toe_servo_link",
        "ankle_servo_link",
        "spring",
    }:
        return DENSITY["steel"]
    return DENSITY["petg"]


def _mass_g(name: str, part) -> float:
    override = {
        "servo_ankle": 55.0,
        "servo_toe": 13.0,
        "bearing_688_a": 3.3,
        "bearing_688_b": 3.3,
    }.get(name)
    if override is not None:
        return override
    return float(part.volume) * _density_for(name)


def _explode(name: str, group: str) -> list[float]:
    if name.startswith("servo"):
        return [0, 28, 0]
    if group == "toe":
        return [28, 0, 0]
    if group == "fixed":
        return [0, 0, 30]
    return [0, 0, 0]


def export_model(name: str) -> dict:
    parts, groups, props = build_proposal(name)
    model_dir = OUT_DIR / name
    model_dir.mkdir(parents=True, exist_ok=True)

    entries = []
    for part_name, part in parts.items():
        stl_path = model_dir / f"{part_name}.stl"
        export_stl(part, str(stl_path), tolerance=0.3, angular_tolerance=0.5)
        bb = part.bounding_box()
        com = part.center()
        entries.append(
            {
                "name": part_name,
                "label": PART_INFO[part_name]["label"],
                "group": groups[part_name],
                "color": COLORS[PART_INFO[part_name]["color"]],
                "mass_g": round(_mass_g(part_name, part), 2),
                "bbox": [
                    [round(float(bb.min.X), 2), round(float(bb.min.Y), 2), round(float(bb.min.Z), 2)],
                    [round(float(bb.max.X), 2), round(float(bb.max.Y), 2), round(float(bb.max.Z), 2)],
                ],
                "com_mm": [round(float(com.X), 2), round(float(com.Y), 2), round(float(com.Z), 2)],
                "explode": _explode(part_name, groups[part_name]),
                "file": f"models/{name}/{part_name}.stl",
            }
        )

    module_parts = [e for e in entries if e["name"] not in MODULE_EXCLUDE]
    mass = sum(e["mass_g"] for e in module_parts)
    com_x = sum(e["mass_g"] * e["com_mm"][0] for e in module_parts) / max(mass, 1e-9)
    com_y = sum(e["mass_g"] * e["com_mm"][1] for e in module_parts) / max(mass, 1e-9)
    com_z = sum(e["mass_g"] * e["com_mm"][2] for e in module_parts) / max(mass, 1e-9)
    tau = (
        sum(
            e["mass_g"] / 1000.0 * 9.81 * abs(e["com_mm"][0] - 75.0) / 1000.0
            for e in module_parts
        )
        * 2.5
    )

    return {
        "id": name,
        **DESCRIPTIONS[name],
        "ankle": [75.0, 70.0],
        "toe": [100.0, 20.0],
        "center": [75.0, 0.0, 55.0],
        "mass_g": round(mass, 2),
        "mass_total_g": round(sum(e["mass_g"] for e in entries), 2),
        "com_mm": [round(com_x, 2), round(com_y, 2), round(com_z, 2)],
        "tau_own_nm": round(tau, 4),
        "bbox": props["module_bbox_mm"],
        "links": LINKS[name],
        "parts": entries,
    }


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    models = {name: export_model(name) for name in ("P1", "P2", "P3")}
    payload = {
        "version": 1,
        "units": "mm",
        "printer": {
            "name": "Anet ET4",
            "slicer": "Ultimaker Cura",
            "layer_mm": 0.2,
            "walls": 3,
            "infill_pct": 25,
            "material": "PETG carcasa / TPU suela",
        },
        "models": models,
    }
    (OUT_DIR / "models.json").write_text(
        json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    for name, model in models.items():
        print(f"{name}: {len(model['parts'])} piezas · {model['mass_g']:.1f} g · τ={model['tau_own_nm']:.3f} N·m")
    print(f"Escrito en {OUT_DIR}")


if __name__ == "__main__":
    main()
