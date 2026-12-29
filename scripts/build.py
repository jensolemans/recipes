#!/usr/bin/env python3
"""Build the public recipe site.

Usage: build.py RECIPES_DIR APP_DIR OUT_DIR [--keep-photos]

Copies the web app from APP_DIR to OUT_DIR (naming the home-screen app in
manifest.webmanifest after the site title) and writes:
  data/recipes.json  every .cook file: path, source text, md5, modified time,
                     image and step photos
  img/<id>.jpg       full-size photo (max 1600 px)
  thumb/<id>.jpg     card thumbnail (max 640 px)
  version.txt        a fingerprint of all of it except the build time, so the
                     scheduled publish can tell that nothing changed

With --keep-photos the resized photos already in OUT_DIR stay (only new
ones are made) and the ones no recipe uses any more are removed.

The photo id changes with the photo, so a replaced photo gets a new address
and no cached copy of the old one can stand in for it.

The md5 matches Google Drive's md5Checksum, so the signed-in editor can tell
which files changed in Drive after this build.
"""
import hashlib
import json
import os
import re
import shutil
import sys
import time
from pathlib import Path

from PIL import Image, ImageOps

IMAGE_EXTS = (".jpg", ".jpeg", ".png", ".webp")
# <recipe>.S.N.jpg is step N of section S, <recipe>.N.jpg step N of the whole
# recipe, both counted from 1: how the Cooklang apps name them.
STEP_NAME = re.compile(r"^(.+?)\.([1-9]\d*(?:\.[1-9]\d*)?)\.(jpe?g|png|webp)$", re.IGNORECASE)
FULL_MAX = 1600
THUMB_MAX = 640


def image_id(rel_path: str, md5: str) -> str:
    return hashlib.sha1(f"{rel_path}:{md5}".encode("utf-8")).hexdigest()[:16]


def save_resized(src: Path, dest: Path, max_side: int, quality: int) -> None:
    if dest.exists():
        return  # the name follows the photo's md5 (local preview keeps its photos between runs)
    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im)
        im.thumbnail((max_side, max_side), Image.LANCZOS)
        if im.mode not in ("RGB", "L"):
            im = im.convert("RGB")
        dest.parent.mkdir(parents=True, exist_ok=True)
        im.save(dest, "JPEG", quality=quality, optimize=True, progressive=True)


def find_image(cook: Path) -> Path | None:
    for ext in IMAGE_EXTS:
        for cand in (cook.with_suffix(ext), cook.with_suffix(ext.upper())):
            if cand.exists():
                return cand
    return None


def step_photos(recipes_dir: Path) -> dict[Path, dict[str, Path]]:
    """Step photos per recipe, as {recipe path without .cook: {"3.2": photo}}."""
    found: dict[Path, dict[str, Path]] = {}
    for p in sorted(recipes_dir.rglob("*")):
        m = STEP_NAME.match(p.name)
        if not m or not p.is_file():
            continue
        steps = found.setdefault(p.parent / m[1], {})
        if m[2] not in steps or m[3].lower() in ("jpg", "jpeg"):
            steps[m[2]] = p
    return found


def photo_ids(entry: dict) -> set[str]:
    """Every photo a recipe in the index uses."""
    ids = {s[0] for s in entry.get("steps", {}).values()}
    return ids | {entry["image"]} if "image" in entry else ids


def site_files(app_dir: Path) -> list[str]:
    """Every file the site needs offline, as paths relative to app/."""
    skip = {"sw.js"}
    return sorted(
        p.relative_to(app_dir).as_posix() for p in app_dir.rglob("*")
        if p.is_file() and p.name not in skip and p.suffix not in (".txt", ".md")
        and not p.name.endswith(".d.ts")  # types for the type check only
        and p.name != "package.json"
    )


def stamp_service_worker(app_dir: Path, out_dir: Path) -> None:
    """Names the offline cache after a fingerprint of the site files and lists them.

    A change to the site then changes sw.js, so phones install the whole new
    version at once instead of picking it up file by file. Recipe changes do
    not count: the recipe index refreshes on its own. The file list comes
    from app/ itself, so a new file is never left out of the offline copy.
    """
    sw = out_dir / "sw.js"
    if not sw.exists():
        return
    digest = hashlib.sha1()
    for f in sorted(p for p in app_dir.rglob("*") if p.is_file()):
        digest.update(f.relative_to(app_dir).as_posix().encode("utf-8"))
        digest.update(f.read_bytes().replace(b"\r\n", b"\n"))
    text = sw.read_text(encoding="utf-8")
    for old, new in (
        ("const CACHE = 'recipes-dev';", f"const CACHE = 'recipes-{digest.hexdigest()[:10]}';"),
        ("const SITE = [];", f"const SITE = {json.dumps(site_files(app_dir))};"),
    ):
        if old not in text:
            raise SystemExit(f"error: sw.js no longer has {old!r} for build.py to fill in")
        text = text.replace(old, new)
    sw.write_text(text, encoding="utf-8")


def build(recipes_dir: Path, app_dir: Path, out_dir: Path, keep_photos: bool = False) -> int:
    if out_dir.exists():
        for child in out_dir.iterdir():
            if keep_photos and child.name in ("img", "thumb"):
                continue
            shutil.rmtree(child) if child.is_dir() else child.unlink()
    out_dir.mkdir(parents=True, exist_ok=True)
    shutil.copytree(app_dir, out_dir, dirs_exist_ok=True)
    stamp_service_worker(app_dir, out_dir)

    def add_photo(src: Path, name: str) -> tuple[str, str] | None:
        md5 = hashlib.md5(src.read_bytes()).hexdigest()
        iid = image_id(name, md5)
        try:
            save_resized(src, out_dir / "img" / f"{iid}.jpg", FULL_MAX, 82)
            save_resized(src, out_dir / "thumb" / f"{iid}.jpg", THUMB_MAX, 74)
            return iid, md5
        except Exception as exc:  # a broken photo should not break the site
            print(f"warning: skipped image {src}: {exc}", file=sys.stderr)
            return None

    steps_of = step_photos(recipes_dir)
    recipes = []
    for cook in sorted(recipes_dir.rglob("*.cook")):
        rel = cook.relative_to(recipes_dir).with_suffix("").as_posix()
        if any(part.startswith(".") for part in rel.split("/")):
            continue
        raw = cook.read_bytes()
        entry = {
            "path": rel,
            "src": raw.decode("utf-8", errors="replace"),
            "md5": hashlib.md5(raw).hexdigest(),
            "modified": int(cook.stat().st_mtime),
        }
        img = find_image(cook)
        if img is not None:
            photo = add_photo(img, rel)
            if photo:
                entry["image"], entry["imageMd5"] = photo
                entry["imageName"] = img.name
        steps = {k: add_photo(p, f"{rel}.{k}") for k, p in steps_of.get(cook.with_suffix(""), {}).items()}
        steps = {k: v for k, v in steps.items() if v}
        if steps:
            entry["steps"] = steps
        recipes.append(entry)

    skip_top = {"config", "tools"}
    folders = sorted(
        p.relative_to(recipes_dir).as_posix() for p in recipes_dir.rglob("*")
        if p.is_dir()
        and p.relative_to(recipes_dir).parts[0] not in skip_top
        and not any(s.startswith(".") for s in p.relative_to(recipes_dir).parts)
    )

    data_dir = out_dir / "data"
    data_dir.mkdir(parents=True, exist_ok=True)
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    config = {
        "title": os.environ.get("SITE_TITLE") or "Recipes",
        "clientId": os.environ.get("GOOGLE_CLIENT_ID", ""),
        "authUrl": os.environ.get("AUTH_URL", ""),
        "folderId": os.environ.get("GDRIVE_FOLDER_ID", ""),
        "publishUrl": f"https://github.com/{repo}/actions/workflows/publish.yml" if repo else "",
    }
    # The store order, so friends can sort a recipe's ingredients by aisle too.
    aisle_conf = recipes_dir / "config" / "aisle.conf"
    aisle = aisle_conf.read_text(encoding="utf-8") if aisle_conf.exists() else ""
    payload = {"built": int(time.time()), "config": config, "folders": folders, "recipes": recipes, "aisle": aisle}
    manifest_path = out_dir / "manifest.webmanifest"
    if manifest_path.exists():  # the home-screen app is named after the site
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        manifest["name"] = manifest["short_name"] = config["title"]
        manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    (data_dir / "recipes.json").write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    if keep_photos:  # photos of recipes that are gone or got a new photo
        used = {i for r in recipes for i in photo_ids(r)}
        for kind in ("img", "thumb"):
            for f in (out_dir / kind).glob("*.jpg"):
                if f.stem not in used:
                    f.unlink()
    version = hashlib.sha1(
        json.dumps({**payload, "built": 0}, sort_keys=True).encode("utf-8") + (out_dir / "sw.js").read_bytes()
    ).hexdigest()
    (out_dir / "version.txt").write_text(version + "\n", encoding="utf-8")
    print(f"Built {len(recipes)} recipes, "
          f"{sum(1 for r in recipes if 'image' in r)} photos, {len(folders)} folders")
    if not recipes:
        print("error: no recipes found", file=sys.stderr)
        return 1
    return 0


def main() -> int:
    args = [a for a in sys.argv[1:] if a != "--keep-photos"]
    if len(args) != 3:
        print(__doc__, file=sys.stderr)
        return 2
    recipes_dir, app_dir, out_dir = (Path(a).resolve() for a in args)
    return build(recipes_dir, app_dir, out_dir, keep_photos="--keep-photos" in sys.argv)


if __name__ == "__main__":
    sys.exit(main())
