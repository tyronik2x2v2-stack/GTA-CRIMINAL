#!/usr/bin/env python3
"""Batch-export IDE-referenced GTA SA map DFF/TXD pairs to GLB with Blender + DragonFF.

Run:
  blender -b --python tools/gtasa/blender-export.py -- --input D:/GTASA-EXTRACTED --package D:/VEXORIUM-GTASA-PRIVATE

This script only exports map models referenced by the package manifest. It does not process
player, weapon or other unrelated model archives. Source assets are read in place and are
never copied into this repository.
"""
import argparse
import json
import os
import sys
from pathlib import Path

import bpy


def arguments():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description="Export GTA SA map DFF/TXD pairs to VEXORIUM GLB assets.")
    parser.add_argument("--input", required=True, help="Directory containing extracted DFF/TXD files.")
    parser.add_argument("--package", required=True, help="Private map package directory created by import-map.mjs.")
    parser.add_argument("--limit", type=int, default=0, help="Optional maximum number of models to export (0 = all).")
    return parser.parse_args(argv)


def index_files(root, extension):
    index = {}
    for path in root.rglob("*"):
        if path.is_file() and path.suffix.lower() == extension:
            index.setdefault(path.stem.lower(), path)
    return index


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for collection in list(bpy.data.collections):
        if collection.name != "Collection" and collection.users == 0:
            bpy.data.collections.remove(collection)


def export_model(model, dff_path, txd_path, output_path):
    clear_scene()
    operator = bpy.ops.import_scene.dff
    files = []
    if txd_path:
        if txd_path.parent != dff_path.parent:
            raise RuntimeError("Matching DFF and TXD must be in the same extracted folder: " + model["name"])
        files.append({"name": txd_path.name})
    files.append({"name": dff_path.name})
    result = operator(
        filepath=str(dff_path),
        directory=str(dff_path.parent) + os.sep,
        files=files,
        txd_pack=True,
        txd_apply_to_objects=True,
        txd_skip_mipmaps=False,
        load_images=True,
        import_normals=True,
        remove_doubles=False,
        group_materials=True,
    )
    if "FINISHED" not in result:
        raise RuntimeError("DragonFF did not finish importing " + model["name"])
    imported = [obj for obj in bpy.context.scene.objects if obj.type in {"MESH", "EMPTY"}]
    if not any(obj.type == "MESH" for obj in imported):
        raise RuntimeError("No renderable mesh objects were imported for " + model["name"])
    bpy.ops.object.select_all(action="DESELECT")
    for obj in imported:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = next(obj for obj in imported if obj.type == "MESH")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    result = bpy.ops.export_scene.gltf(
        filepath=str(output_path),
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_materials="EXPORT",
        export_texcoords=True,
        export_normals=True,
        export_lights=False,
        export_cameras=False,
    )
    if "FINISHED" not in result or not output_path.is_file() or output_path.stat().st_size < 256:
        raise RuntimeError("GLB export failed for " + model["name"])
    return output_path.stat().st_size


def main():
    args = arguments()
    input_root = Path(args.input).expanduser().resolve()
    package_root = Path(args.package).expanduser().resolve()
    if not input_root.is_dir():
        raise SystemExit("Input directory does not exist: " + str(input_root))
    if not package_root.is_dir():
        raise SystemExit("Package directory does not exist: " + str(package_root))
    manifest_path = package_root / "manifest.json"
    if not manifest_path.is_file():
        raise SystemExit("manifest.json not found. Run import-map.mjs first.")
    if not hasattr(bpy.ops.import_scene, "dff"):
        raise SystemExit("DragonFF is not enabled. Install/enable it in Blender Preferences.")
    if not hasattr(bpy.ops.export_scene, "gltf"):
        raise SystemExit("Blender glTF exporter is unavailable. Enable the glTF 2.0 exporter add-on.")

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if manifest.get("schema") != "vexorium.gtasa.map.v1":
        raise SystemExit("Unsupported map package schema.")
    dff_index = index_files(input_root, ".dff")
    txd_index = index_files(input_root, ".txd")
    models = manifest.get("models") or []
    if args.limit > 0:
        models = models[:args.limit]

    exported = []
    failures = []
    for number, model in enumerate(models, 1):
        name = str(model.get("name", ""))
        dff_path = dff_index.get(name.lower())
        txd_path = txd_index.get(str(model.get("txd", "")).lower())
        if not dff_path:
            failures.append({"id": model.get("id"), "name": name, "reason": "DFF not found"})
            continue
        if model.get("txd") and not txd_path:
            failures.append({"id": model.get("id"), "name": name, "reason": "TXD not found"})
            continue
        output_path = package_root / model["glb"]
        try:
            byte_count = export_model(model, dff_path, txd_path, output_path)
            exported.append({"id": model.get("id"), "name": name, "glb": model["glb"], "bytes": byte_count})
            print("[{}/{}] OK {} ({} bytes)".format(number, len(models), name, byte_count), flush=True)
        except Exception as error:
            failures.append({"id": model.get("id"), "name": name, "reason": str(error)})
            print("[{}/{}] FAILED {}: {}".format(number, len(models), name, error), flush=True)

    manifest["modelExport"] = {
        "exported": exported,
        "failed": failures,
        "complete": len(exported) == len(manifest.get("models") or []) and not failures,
        "tool": "Blender + DragonFF",
    }
    # Keep the activation gate closed until collision, roads, water and runtime adapters are validated.
    manifest["ready"] = False
    manifest["status"] = "awaiting-world-data" if not failures else "conversion-has-errors"
    manifest["missingGlb"] = [
        {"id": model.get("id"), "name": model.get("name"), "glb": model.get("glb")}
        for model in manifest.get("models", [])
        if not (package_root / model.get("glb", "")).is_file()
    ]
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    report_path = package_root / "BLENDER-EXPORT-REPORT.json"
    report_path.write_text(json.dumps({"exported": exported, "failed": failures}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("Exported {} models; {} failed. Map activation remains disabled until road/collision/water data is validated.".format(len(exported), len(failures)))


if __name__ == "__main__":
    main()
