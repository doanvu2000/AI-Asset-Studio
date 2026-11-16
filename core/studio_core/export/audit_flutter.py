"""Flutter project audit: pubspec `assets:` vs. the files on disk, missing 2.0x / 3.0x variants, heavy PNG / JPG and assets
no Dart file mentions; one-click fixes (declare, make a variant, convert to WebP) with a zip backup, a manifest and
undo. Every fix is a unit that lands whole or not at all; a scan cancel or a failing unit never leaves half a change."""
from __future__ import annotations

import io
import json
import os
import re
import time
import uuid
import zipfile
from zipfile import ZIP_DEFLATED, ZIP_STORED
from concurrent.futures import Future, ThreadPoolExecutor
from pathlib import Path, PurePosixPath
from typing import Any, Callable

import yaml
from PIL import Image

from studio_core.export import audit as au
from studio_core.export import mobile
from studio_core.export.restyle import _is_link, file_hash
from studio_core.scan_jobs import ScanCancelled

FIX_TYPES = ("flutter_declare", "flutter_variant", "flutter_webp", "flutter_font")
IMAGE_EXTS = (".png", ".jpg", ".jpeg")
RASTER_EXTS = (*IMAGE_EXTS, ".webp")
VARIANT_DIR = re.compile(r"^\d+(?:\.\d+)?x$")
SCALES = (2.0, 3.0)
BIG_BYTES = 1 << 20
BIG_WAV_BYTES = 1 << 20
BIG_SIDE = mobile.BUDGETS["sprite"].max_size
WEBP_QUALITY = 90
MAX_WORKERS = 6
PACKED_EXTS = (".png", ".jpg", ".jpeg", ".webp")  # already compressed: deflate costs ~10 s per 200 MB for nothing
EST_MIN_PIXELS = 2_000_000
EST_TILE = 192
EST_TILES = 48
EST_LOSSY_BIAS = 0.92  # tiles carry per-tile headers and no cross-tile context; measured ~+9% on real images
EST_RECHECK = 0.8  # estimated after/before above this is re-encoded exactly before deciding "not lighter"
IGNORED = {".ds_store", "thumbs.db", "desktop.ini"}
CODE_DIRS = ("lib", "test", "integration_test", "bin", "tool", "example")
FONT_EXTS = (".ttf", ".otf", ".ttc")
DARK_EXTS = (".png", ".webp", ".svg")
DARK_CODE = re.compile(r"Brightness\.dark|darkTheme")
DARK_SUFFIX = re.compile(r"^(?P<stem>.+?)(?P<suf>[_-]dark)$", re.I)
DARK_GROUP_MAX = 5
TOKEN = re.compile(r"[\w.@%+-]+(?:/[\w.@%+-]+)*")
REPORT_TYPE = au.REPORT_TYPE
ORDER = {t: i for i, t in enumerate(FIX_TYPES)}


def flutter_root(folder: Path) -> Path | None:
    for d in (folder, *folder.parents):
        f = d / "pubspec.yaml"
        if not f.is_file():
            continue
        try:
            doc = yaml.safe_load(f.read_text(encoding="utf-8", errors="replace"))
        except (OSError, yaml.YAMLError):
            continue
        if isinstance(doc, dict) and ("flutter" in doc or "flutter" in (doc.get("dependencies") or {})):
            return d
    return None


def _scale(name: str) -> float | None:
    return float(name[:-1]) if VARIANT_DIR.match(name) else None


def is_variant(rel: str) -> bool:
    return _scale(PurePosixPath(rel).parent.name) is not None


def _rel_dir(rel: str) -> str:
    parent = PurePosixPath(rel).parent.as_posix()
    return "" if parent == "." else parent


def _fmt_scale(s: float) -> str:
    return f"{s:.1f}x"


class _Disk:
    """Exact-case listing (Windows would otherwise accept `Assets/Logo.png` for `assets/logo.png`, Flutter on Linux
    / macOS CI would not)."""

    def __init__(self, proj: Path) -> None:
        self.proj = proj
        self._names: dict[str, set[str]] = {}

    def names(self, rel_dir: str) -> set[str]:
        if rel_dir not in self._names:
            try:
                self._names[rel_dir] = set(os.listdir(self.proj.joinpath(*PurePosixPath(rel_dir).parts)))
            except OSError:
                self._names[rel_dir] = set()
        return self._names[rel_dir]

    def kind(self, rel: str) -> str | None:
        pp = PurePosixPath(rel)
        parent = _rel_dir(rel)
        if not pp.parts or ".." in pp.parts or (parent and self.kind(parent) != "dir"):
            return None
        if pp.name not in self.names(parent):
            return None
        return "dir" if self.proj.joinpath(*pp.parts).is_dir() else "file"


def _entries(doc: dict[str, Any]) -> tuple[list[str], set[str]]:
    """(`flutter: assets:` entries, other declared asset files: fonts and shaders)."""
    fl = doc.get("flutter") if isinstance(doc.get("flutter"), dict) else {}
    entries: list[str] = []
    for e in fl.get("assets") or []:
        path = e.get("path") if isinstance(e, dict) else e
        if isinstance(path, str) and path.strip() and not path.startswith("packages/"):
            entries.append(path.strip())
    extra: set[str] = set()
    extra.update(_font_assets(doc))
    for s in fl.get("shaders") or []:
        if isinstance(s, str):
            extra.add(s)
    return entries, extra


def _font_assets(doc: dict[str, Any]) -> list[str]:
    """`asset:` paths of `flutter: fonts:`; empty / malformed (`fonts:` null, `fonts: []`, family without fonts) -> none.
    `packages/...` fonts live in another package, so they cannot be checked here."""
    fl = doc.get("flutter") if isinstance(doc.get("flutter"), dict) else {}
    out: list[str] = []
    fams = fl.get("fonts")
    for fam in fams if isinstance(fams, list) else []:
        items = fam.get("fonts") if isinstance(fam, dict) else None
        for f in items if isinstance(items, list) else []:
            a = f.get("asset") if isinstance(f, dict) else None
            if isinstance(a, str) and a.strip() and not a.startswith("packages/"):
                out.append(a.strip())
    return out


def _load_pubspec(proj: Path) -> tuple[str, dict[str, Any]]:
    text = (proj / "pubspec.yaml").read_text(encoding="utf-8")
    try:
        doc = yaml.safe_load(text)
    except yaml.YAMLError as e:
        raise au.AuditError(f"pubspec.yaml không đọc được: {e}") from e
    return text, doc if isinstance(doc, dict) else {}


def _walk_assets(proj: Path, top: str = "assets", only: tuple[str, ...] | None = None) -> list[str]:
    out: list[str] = []
    root = proj / top
    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        d = Path(dirpath)
        dirnames[:] = sorted(n for n in dirnames if not n.startswith(".") and not _is_link(d / n))
        for n in sorted(filenames):
            if n.startswith(".") or n.lower() in IGNORED or _is_link(d / n) or (only and not n.lower().endswith(only)):
                continue
            out.append((d / n).relative_to(proj).as_posix())
    return out


def _code_text(proj: Path) -> tuple[list[str], str]:
    """Dart files (rel paths) and the text of root *.yaml configs (launcher icons / native splash name image files)."""
    dart: list[str] = []
    for top in CODE_DIRS:
        for dirpath, dirnames, filenames in os.walk(proj / top, followlinks=False):
            dirnames[:] = [n for n in dirnames if not n.startswith(".") and n not in ("build", "node_modules")]
            dart += [(Path(dirpath) / n).relative_to(proj).as_posix() for n in filenames if n.endswith(".dart")]
    dart += [n for n in os.listdir(proj) if n.endswith(".dart") and (proj / n).is_file()]
    yamls = [n for n in os.listdir(proj) if n.endswith((".yaml", ".yml")) and n != "pubspec.lock"]
    return sorted(dart), "\n".join(_text(proj / n) for n in yamls if n != "pubspec.yaml")


def _text(p: Path) -> str:
    try:
        if p.stat().st_size > au.MAX_REF_BYTES:
            return ""
        return p.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""


def _tail_names(text: str) -> set[str]:
    return {t.rsplit("/", 1)[-1] for t in TOKEN.findall(text)}


def _bare_unique(names: dict[str, int], name: str) -> bool:
    return names.get(name, 0) == 1


def _finding(code: str, severity: str, rel: str, msg: str, fix: dict[str, Any] | None = None, **extra: Any
             ) -> dict[str, Any]:
    out: dict[str, Any] = {"code": code, "severity": severity, "rel": rel, "msg": msg, **extra}
    if fix:
        out["fix"] = fix
    return out


def _probe(p: Path) -> tuple[int, int]:
    with Image.open(p) as im:
        return im.size


def scan(folder: Path, proj: Path, progress: Any = None) -> dict[str, Any]:
    t0 = time.time()
    tick: Callable[..., Any] = progress or (lambda *_: None)
    text, doc = _load_pubspec(proj)
    entries, extra_declared = _entries(doc)
    disk = _Disk(proj)
    folder_rel = "" if folder == proj else folder.relative_to(proj).as_posix()

    def inside(rel: str) -> bool:
        return not folder_rel or rel == folder_rel or rel.startswith(folder_rel + "/")

    findings: list[dict[str, Any]] = []
    declared: set[str] = {e for e in extra_declared if disk.kind(e) == "file"}
    seen_entries: set[str] = set()
    for e in entries:
        key = e.rstrip("/")
        if key in seen_entries:
            continue
        seen_entries.add(key)
        kind = disk.kind(key)
        if kind == "dir":
            declared.update(f"{key}/{n}" for n in sorted(disk.names(key)) if disk.kind(f"{key}/{n}") == "file")
        elif kind == "file" and not e.endswith("/"):
            declared.add(key)
        elif inside(key):
            hint = " (dùng dấu / thay cho \\)" if "\\" in e else ""
            what = "Thư mục" if e.endswith("/") else "File"
            findings.append(_finding("asset_missing", "error", e,
                                     f"{what} khai báo trong pubspec nhưng không có trên đĩa{hint}; flutter build sẽ lỗi."))

    font_declared: set[str] = set()
    for e in dict.fromkeys(_font_assets(doc)):
        if disk.kind(e) == "file":
            font_declared.add(e)
        elif inside(e):
            findings.append(_finding("font_missing", "error", e,
                                     "Font khai báo trong pubspec nhưng không có trên đĩa; flutter build sẽ lỗi."))

    walked = _walk_assets(proj)
    font_files = sorted({*(r for r in walked if r.lower().endswith(FONT_EXTS)),
                         *_walk_assets(proj, "fonts", FONT_EXTS)})
    for rel in font_files:
        if rel not in font_declared and inside(rel) and disk.kind(rel) == "file":
            fam, weight, style = font_face(rel)
            tag = ", ".join(x for x in (f"weight {weight}" if weight else "", style if style != "normal" else "") if x)
            findings.append(_finding("font_undeclared", "warn", rel,
                                     f"Font chưa khai báo ở flutter: fonts: nên TextStyle không dùng được; "
                                     f"thêm family {fam}{f' ({tag})' if tag else ''}.",
                                     {"type": "flutter_font", "rel": rel}))
    bases = sorted({r for r in (*declared, *walked) if not is_variant(r) and PurePosixPath(r).name.lower() not in IGNORED
                    and not r.lower().endswith(FONT_EXTS)})
    name_count: dict[str, int] = {}
    for r in bases:
        name_count[PurePosixPath(r).name] = name_count.get(PurePosixPath(r).name, 0) + 1

    images = 0
    image_bytes = 0
    big_bytes = 0
    total = len(bases)
    for n, base in enumerate(bases):
        tick(n, total, "files")
        if base.lower().endswith(".wav") and inside(base) and disk.kind(base) == "file":
            size = (proj / base).stat().st_size
            if size > BIG_WAV_BYTES:
                findings.append(_finding("audio_big", "warn", base,
                                         f"WAV {_mb(size)} (không nén); nên dùng .ogg hoặc .m4a. Chỉ báo, không tự đổi "
                                         "vì code phải trỏ lại file.", bytes=size))
        if base not in declared and inside(base):
            findings.append(_finding("asset_undeclared", "warn", base,
                                     "Có trong assets/ nhưng pubspec chưa khai báo nên không vào bản build; "
                                     "thêm một dòng vào flutter: assets:.",
                                     {"type": "flutter_declare", "rel": base}))
        if not base.lower().endswith(RASTER_EXTS) or disk.kind(base) != "file":
            continue
        members = _group(proj, disk, base)
        if inside(base):
            images += len(members)
            image_bytes += sum(m["bytes"] for m in members.values())
            findings += _group_findings(proj, base, members, disk)
            big = _big(members)
            if big:
                big_bytes += sum(m["bytes"] for m in members.values())
    tick(total, total, "analyze")

    dart, yaml_text = _code_text(proj)
    corpus = set()
    dark_code = False
    for rel in dart:
        code = _text(proj / rel)
        dark_code = dark_code or bool(DARK_CODE.search(code))
        corpus |= _tail_names(code)
    corpus |= _tail_names(yaml_text)
    corpus |= _tail_names(_pubspec_without_assets(text))
    unreferenced = []
    for rel in sorted(declared):
        name = PurePosixPath(rel).name
        if is_variant(rel) or not inside(rel) or rel in extra_declared or rel.lower().endswith(FONT_EXTS):
            continue
        if name not in corpus:
            unreferenced.append({"rel": rel, "kind": au._ref_kind(name) or "other",
                                 "bytes": (proj / rel).stat().st_size})
    unreferenced.sort(key=lambda r: -r["bytes"])

    findings += _dark_findings(sorted({*declared, *walked}), sorted(declared), dark_code, inside)

    counts: dict[str, int] = {}
    for f in findings:
        counts[f["code"]] = counts.get(f["code"], 0) + 1
    if unreferenced:
        counts["asset_unused"] = len(unreferenced)
    notes = ["Asset nạp bằng đường dẫn ghép chuỗi trong code (vd 'assets/img_$i.png') không dò được; "
             "xem lại trước khi xoá mục “Không ai dùng”."]
    if not dart:
        notes.append("Không thấy file .dart nào trong lib/, nên mọi asset đều bị tính là không ai dùng.")
    return {
        "type": REPORT_TYPE, "version": 1, "root": str(folder), "project": str(proj), "engine": "flutter",
        "at": time.time(), "seconds": round(time.time() - t0, 2), "tri_budget": au.DEFAULT_TRI_BUDGET,
        "summary": {
            "textures": images, "texture_bytes": image_bytes, "gpu_before": 0, "gpu_after": 0,
            "fixable": sum(1 for f in findings if f.get("fix")), "duplicate_groups": 0, "duplicate_bytes": 0,
            "duplicate_method": "off", "unreferenced": len(unreferenced),
            "unreferenced_bytes": sum(u["bytes"] for u in unreferenced), "meshes": 0, "meshes_over": 0, "audio": 0,
            "issues": counts,
            "flutter": {"assets": len(bases), "declared": len(declared), "big_bytes": big_bytes,
                        "errors": sum(1 for f in findings if f["severity"] == "error")},
        },
        "pubspec_hash": file_hash(proj / "pubspec.yaml"), "name_count": name_count,
        "findings": findings, "textures": [], "duplicates": [], "unreferenced": unreferenced, "meshes": [],
        "audio": [], "notes": notes,
    }


def _pubspec_without_assets(text: str) -> str:
    lines = text.replace("\r\n", "\n").split("\n")
    block = _assets_block(lines)
    return "\n".join(lines[:block[0]] + lines[block[1]:]) if block else text


def _group(proj: Path, disk: _Disk, base: str) -> dict[float, dict[str, Any]]:
    """scale -> {rel, bytes, w, h} for the main file (1.0) and the sibling `2.0x/`, `3.0x/` ... copies."""
    d, name = _rel_dir(base), PurePosixPath(base).name
    found: dict[float, str] = {1.0: base}
    for sub in sorted(disk.names(d)):
        s = _scale(sub)
        sub_rel = f"{d}/{sub}" if d else sub
        if s is not None and disk.kind(sub_rel) == "dir" and name in disk.names(sub_rel):
            found[s] = f"{sub_rel}/{name}"
    out: dict[float, dict[str, Any]] = {}
    for s, rel in found.items():
        p = proj.joinpath(*PurePosixPath(rel).parts)
        try:
            w, h = _probe(p)
        except (OSError, ValueError, Image.DecompressionBombError):
            continue
        out[s] = {"rel": rel, "bytes": p.stat().st_size, "w": w, "h": h}
    return out


def _big(members: dict[float, dict[str, Any]]) -> bool:
    return any(m["bytes"] > BIG_BYTES or max(m["w"], m["h"]) > BIG_SIDE for m in members.values())


def _group_findings(proj: Path, base: str, members: dict[float, dict[str, Any]], disk: _Disk
                    ) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    if 1.0 not in members:
        return out
    present = {s for s in SCALES if s in members}
    top = max(members)
    for s in SCALES:
        if s in members or not present:
            continue
        miss = _fmt_scale(s)
        have = ", ".join(_fmt_scale(x) for x in sorted(present))
        if s < top:
            src = members[top]
            out.append(_finding("variant_missing", "warn", base,
                                f"Có {have} nhưng thiếu {miss}; Flutter sẽ lấy bản nhỏ hơn rồi phóng to trên màn "
                                f"mật độ cao. Sinh từ {_fmt_scale(top)} (thu nhỏ Lanczos).",
                                {"type": "flutter_variant", "rel": base, "kind": miss},
                                src=src["rel"], src_scale=top, src_hash=file_hash(proj / src["rel"]),
                                bytes=src["bytes"]))
        else:
            out.append(_finding("variant_missing", "warn", base,
                                f"Có {have} nhưng thiếu {miss}; bản lớn nhất hiện có chỉ là {_fmt_scale(top)} nên "
                                "không tự sinh (không phóng to ảnh) — xuất lại từ file thiết kế."))
    if _big(members) and base.lower().endswith(IMAGE_EXTS):
        total = sum(m["bytes"] for m in members.values())
        side = max(max(m["w"], m["h"]) for m in members.values())
        stem = PurePosixPath(base).stem
        clash = any(f"{stem}.webp" in disk.names(_rel_dir(m["rel"])) for m in members.values())
        msg = f"{_mb(total)}, cạnh dài nhất {side}px (ngân sách {_mb(BIG_BYTES)} / {BIG_SIDE}px); nên chuyển WebP."
        fix = None if clash else {"type": "flutter_webp", "rel": base}
        out.append(_finding("image_big", "warn", base, msg if not clash else f"{msg} Đã có {stem}.webp cùng thư mục.",
                            fix, bytes=total,
                            members=[{"rel": m["rel"], "hash": file_hash(proj / m["rel"])} for m in members.values()]))
    return out


def _dark_parts(rel: str) -> tuple[str, ...]:
    return tuple(p for p in PurePosixPath(rel).parts if _scale(p) is None)


def _dark_findings(files: list[str], declared: list[str], dark_code: bool, inside: Callable[[str], bool]
                   ) -> list[dict[str, Any]]:
    ui = [r for r in files if r.lower().endswith(DARK_EXTS)]
    stems: set[tuple[tuple[str, ...], str]] = set()
    suffixes: set[str] = set()
    dirs: set[str] = set()
    for r in ui:
        parts = _dark_parts(r)
        stem = PurePosixPath(parts[-1]).stem
        stems.add((parts[:-1], stem.lower()))
        m = DARK_SUFFIX.match(stem)
        if m:
            suffixes.add(m.group("suf"))
        dirs.update(p for p in parts[:-1] if p.lower() == "dark")
    if not (suffixes or dirs or dark_code):
        return []
    if not (suffixes or dirs):
        suffixes = {"_dark"}
    missing: dict[str, list[str]] = {}
    for r in declared:
        if not r.lower().endswith(DARK_EXTS) or is_variant(r) or not inside(r):
            continue
        parts = _dark_parts(r)
        stem = PurePosixPath(parts[-1]).stem
        if DARK_SUFFIX.match(stem) or any(p.lower() == "dark" for p in parts[:-1]):
            continue
        folder = parts[:-1]
        has = any((folder, (stem + s).lower()) in stems for s in suffixes) or any(
            (folder[:k] + (d, *folder[k:]), stem.lower()) in stems for d in dirs for k in range(len(folder) + 1))
        if not has:
            missing.setdefault("/".join(folder), []).append(r)
    hint = " hoặc ".join([*(f"*{s}" for s in sorted(suffixes)),
                          *(f"thư mục {d}/" for d in sorted(dirs))])
    out: list[dict[str, Any]] = []
    for folder, rels in sorted(missing.items()):
        if len(rels) > DARK_GROUP_MAX:
            where = f"{folder}/" if folder else "thư mục gốc"
            out.append(_finding("dark_missing", "info", folder or ".",
                                f"{len(rels)} ảnh trong {where} chưa có bản dark (quy ước của project: "
                                f"{hint}). Chỉ báo, không tự sinh.", count=len(rels), files=rels))
        else:
            out += [_finding("dark_missing", "info", r,
                             f"Project có dark theme nhưng ảnh này chưa có bản dark (quy ước của project: {hint}). "
                             "Chỉ báo, không tự sinh.") for r in rels]
    return out


def _mb(n: float) -> str:
    return f"{n / 1048576:.2f} MB"


# --- pubspec text edits -------------------------------------------------------------------------------------------

def _indent(line: str) -> int:
    return len(line) - len(line.lstrip(" "))


def _skippable(line: str) -> bool:
    s = line.strip()
    return not s or s.startswith("#")


def _flutter_block(lines: list[str]) -> tuple[int, int, int] | None:
    start = next((i for i, ln in enumerate(lines) if re.match(r"^flutter:\s*(#.*)?$", ln)), None)
    if start is None:
        return None
    end = next((i for i in range(start + 1, len(lines)) if not _skippable(lines[i]) and _indent(lines[i]) == 0),
               len(lines))
    child = next((_indent(lines[i]) for i in range(start + 1, end) if not _skippable(lines[i])), 2)
    return start, end, child


def _assets_block(lines: list[str], key: str = "assets") -> tuple[int, int, int] | None:
    """(`assets:` / `fonts:` line, line after its last item, key indent) inside the top-level flutter: block."""
    fb = _flutter_block(lines)
    if fb is None:
        return None
    start, end, child = fb
    for i in range(start + 1, end):
        m = re.match(rf"^(\s*){key}:\s*(#.*)?$", lines[i])
        if m and len(m.group(1)) == child:
            last = i
            for j in range(i + 1, end):
                if _skippable(lines[j]):
                    continue
                if _indent(lines[j]) > child or (_indent(lines[j]) == child and lines[j].strip().startswith("- ")):
                    last = j
                else:
                    break
            return i, last + 1, child
    return None


def _quote(entry: str) -> str:
    return '"' + entry.replace("\\", "\\\\").replace('"', '\\"') + '"' if re.search(r"[\s#:'\"\[\]{},&*!|>%@`]", entry) \
        else entry


def declare_entry(text: str, entry: str) -> str:
    body, crlf = au._lf(text)
    lines = body.split("\n")
    block = _assets_block(lines)
    if block is None:
        fb = _flutter_block(lines)
        if fb is None:
            raise au.AuditError("pubspec.yaml chưa có mục flutter:")
        doc = yaml.safe_load(body) or {}
        if isinstance(doc.get("flutter"), dict) and doc["flutter"].get("assets") is not None:
            raise au.AuditError("assets: viết một dòng ([...]); sửa tay trong pubspec.yaml")
        pad = " " * fb[2]
        lines[fb[0] + 1:fb[0] + 1] = [f"{pad}assets:", f"{pad}  - {_quote(entry)}"]
    else:
        start, end, child = block
        item = next((_indent(ln) for ln in lines[start + 1:end] if ln.lstrip().startswith("- ")), child + 2)
        lines.insert(end, f"{' ' * item}- {_quote(entry)}")
    out = "\n".join(lines)
    return out.replace("\n", "\r\n") if crlf else out


_WEIGHTS = {"thin": 100, "extralight": 200, "ultralight": 200, "light": 300, "regular": 0, "normal": 0, "book": 0,
            "medium": 500, "semibold": 600, "demibold": 600, "bold": 700, "extrabold": 800, "ultrabold": 800,
            "black": 900, "heavy": 900}
_TAGS = "|".join(sorted([*_WEIGHTS, "italic", "oblique"], key=len, reverse=True))
_FACE = re.compile(r"^(?P<fam>.+?)[-_ ]?(?P<tags>(?:(?:" + _TAGS + r")[-_ ]?)+)$", re.I)


def font_face(rel: str) -> tuple[str, int, str]:
    """(family, weight or 0, style) guessed from a name like Roboto-BoldItalic.ttf; no clear suffix -> whole stem."""
    raw = PurePosixPath(rel).stem
    stem = re.sub(r"\[.*?\]", "", raw).strip(" -_") or raw
    m = _FACE.match(stem)
    if not m:
        return stem, 0, "normal"
    weight, style = 0, "normal"
    for tag in re.findall(_TAGS, m.group("tags"), re.I):
        t = tag.lower()
        if t in ("italic", "oblique"):
            style = "italic"
        else:
            weight = _WEIGHTS[t] or weight
    return m.group("fam").strip(" -_"), weight, style


def _font_lines(rel: str, item_pad: int) -> list[str]:
    _, weight, style = font_face(rel)
    pad = " " * item_pad
    out = [f"{pad}- asset: {_quote(rel)}"]
    if weight:
        out.append(f"{pad}  weight: {weight}")
    if style != "normal":
        out.append(f"{pad}  style: {style}")
    return out


def declare_font(text: str, rel: str) -> str:
    body, crlf = au._lf(text)
    lines = body.split("\n")
    fb = _flutter_block(lines)
    if fb is None:
        raise au.AuditError("pubspec.yaml chưa có mục flutter:")
    family = font_face(rel)[0]
    fam_line = f"- family: {_quote(family)}"
    block = _assets_block(lines, "fonts")
    if block is None:
        doc = yaml.safe_load(body) or {}
        fonts = (doc.get("flutter") or {}).get("fonts") if isinstance(doc.get("flutter"), dict) else None
        if fonts is not None and fonts != []:
            raise au.AuditError("fonts: viết một dòng ([...]); sửa tay trong pubspec.yaml")
        pad = " " * fb[2]
        new = [f"{pad}fonts:", f"{pad}  {fam_line}", f"{pad}    fonts:", *_font_lines(rel, fb[2] + 6)]
        if fonts == []:
            idx = next((i for i in range(fb[0] + 1, fb[1]) if re.match(rf"^{pad}fonts:\s*\[\s*\]\s*(#.*)?$", lines[i])),
                       None)
            if idx is None:
                raise au.AuditError("fonts: viết một dòng ([...]); sửa tay trong pubspec.yaml")
            lines[idx:idx + 1] = new
        else:
            lines[fb[0] + 1:fb[0] + 1] = new
    else:
        start, end, child = block
        dash = next((_indent(ln) for ln in lines[start + 1:end] if ln.lstrip().startswith("- ")), child + 2)
        pat = re.compile(r"^\s*-\s+family:\s*([\"']?)" + re.escape(family) + r"\1\s*(#.*)?$")
        fam_at = next((i for i in range(start + 1, end) if _indent(lines[i]) == dash and pat.match(lines[i])), None)
        if fam_at is None:
            lines[end:end] = [f"{' ' * dash}{fam_line}", f"{' ' * dash}  fonts:", *_font_lines(rel, dash + 4)]
        else:
            fam_end = next((i for i in range(fam_at + 1, end)
                            if not _skippable(lines[i]) and _indent(lines[i]) <= dash), end)
            sub = next((i for i in range(fam_at + 1, fam_end) if re.match(r"^\s*fonts:\s*(#.*)?$", lines[i])), None)
            if sub is None:
                raise au.AuditError("family chưa có fonts:; sửa tay trong pubspec.yaml")
            last = sub
            for j in range(sub + 1, fam_end):
                if not _skippable(lines[j]):
                    last = j
            item = next((_indent(ln) for ln in lines[sub + 1:fam_end] if ln.lstrip().startswith("- ")),
                        _indent(lines[sub]) + 2)
            lines[last + 1:last + 1] = _font_lines(rel, item)
    out = "\n".join(lines)
    return out.replace("\n", "\r\n") if crlf else out


def rename_entry(text: str, old: str, new: str) -> str:
    body, crlf = au._lf(text)
    lines = body.split("\n")
    block = _assets_block(lines)
    if block is None:
        return text
    pat = re.compile(r"^(\s*(?:-\s+)?(?:path:\s*)?)([\"']?)" + re.escape(old) + r"\2(\s*(?:#.*)?)$")
    for i in range(block[0] + 1, block[1]):
        m = pat.match(lines[i])
        if m:
            lines[i] = f"{m.group(1)}{m.group(2)}{new}{m.group(2)}{m.group(3)}"
    out = "\n".join(lines)
    return out.replace("\n", "\r\n") if crlf else out


def rewrite_refs(text: str, old: str, new: str, bare: bool) -> str:
    """Dart string literals naming `old` (full path; the bare file name too when no other asset shares it)."""
    out = re.sub(r"(?<![\w/.-])" + re.escape(old) + r"(?![\w])", new, text)
    if bare:
        o, n = PurePosixPath(old).name, PurePosixPath(new).name
        out = re.sub(r"(?<=[/'\"])" + re.escape(o) + r"(?=['\"])", n, out)
    return out


# --- image work ---------------------------------------------------------------------------------------------------

def _webp_bytes(img: Image.Image, lossless: bool | None = None) -> bytes:
    """Hard (really used) alpha stays lossless; opaque pixels go lossy at WEBP_QUALITY."""
    buf = io.BytesIO()
    if lossless is None:
        lossless = "A" in img.getbands() and img.getchannel("A").getextrema()[0] < 255
    if lossless:
        img.save(buf, "WEBP", lossless=True, quality=75, method=4)
    else:
        img.convert("RGB").save(buf, "WEBP", quality=WEBP_QUALITY, method=4)
    return buf.getvalue()


def _loaded(p: Path) -> tuple[Image.Image, bool]:
    with Image.open(p) as im:
        if getattr(im, "n_frames", 1) > 1:
            raise au.AuditError("ảnh động (APNG), không chuyển WebP")
        im.load()
        has_alpha = "A" in im.getbands() or "transparency" in im.info
        return im.convert("RGBA" if has_alpha else "RGB"), has_alpha


def encode_webp(p: Path) -> bytes:
    return _webp_bytes(_loaded(p)[0])


def estimate_webp(p: Path) -> tuple[int, bool]:
    """(bytes, estimated). Images over EST_MIN_PIXELS encode ~EST_TILES full-resolution tiles spread over the image
    and scale by area: a downscaled copy would be denser per pixel and overshoot."""
    img, has_alpha = _loaded(p)
    w, h = img.size
    if w * h <= EST_MIN_PIXELS:
        return len(_webp_bytes(img)), False
    lossless = has_alpha and img.getchannel("A").getextrema()[0] < 255
    t = EST_TILE
    cols = max(1, round((EST_TILES * w / h) ** 0.5))
    rows = max(1, EST_TILES // cols)
    total = 0
    for i in range(cols * rows):
        x = min(max(0, int((i % cols * 2 + 1) / (cols * 2) * w - t / 2)), w - t)
        y = min(max(0, int((i // cols * 2 + 1) / (rows * 2) * h - t / 2)), h - t)
        total += len(_webp_bytes(img.crop((x, y, x + t, y + t)), lossless))
    scale = w * h / (t * t * cols * rows)
    return int(total * scale * (1.0 if lossless else EST_LOSSY_BIAS)), True


def make_variant(src: Path, src_scale: float, target: float, ext: str) -> bytes:
    with Image.open(src) as im:
        im.load()
        img = im.convert("RGBA") if im.mode in ("P", "PA") else im
        k = target / src_scale
        out = img.resize((max(1, round(img.width * k)), max(1, round(img.height * k))), Image.Resampling.LANCZOS)
    if ext == ".webp":
        return _webp_bytes(out if out.mode in ("RGB", "RGBA") else out.convert("RGBA"))
    buf = io.BytesIO()
    if ext == ".png":
        out.save(buf, "PNG", optimize=True)
    else:
        out.convert("RGB").save(buf, "JPEG", quality=92, subsampling=0)
    return buf.getvalue()


# --- fixing -------------------------------------------------------------------------------------------------------

def _safe(proj: Path, rel: str) -> Path:
    pp = PurePosixPath(rel.replace("\\", "/"))
    if pp.is_absolute() or not pp.parts or any(part in ("", ".", "..") for part in pp.parts) or ":" in rel:
        raise au.AuditError(f"path escapes the project: {rel}")
    root = proj.resolve()
    cur = root
    for part in pp.parts:
        cur = cur / part
        if _is_link(cur):
            raise au.AuditError(f"link in path: {rel}")
    if not cur.resolve().is_relative_to(root):
        raise au.AuditError(f"path escapes the project: {rel}")
    return root.joinpath(*pp.parts)


class _Tx:
    """File changes of one fix: undone in reverse if a later step fails."""

    def __init__(self, proj: Path) -> None:
        self.proj = proj.resolve()
        self.log: list[Callable[[], None]] = []

    def write(self, rel: str, data: bytes) -> None:
        p = _safe(self.proj, rel)
        old = p.read_bytes() if p.is_file() else None
        made = [d for d in reversed(p.parents) if d.is_relative_to(self.proj) and not d.exists()]
        p.parent.mkdir(parents=True, exist_ok=True)
        au._atomic_write(p, data)

        def back() -> None:
            if old is None:
                p.unlink(missing_ok=True)
                for d in reversed(made):
                    try:
                        d.rmdir()
                    except OSError:
                        break
            else:
                au._atomic_write(p, old)
        self.log.append(back)

    def delete(self, rel: str) -> None:
        p = _safe(self.proj, rel)
        old = p.read_bytes()
        p.unlink()
        pruned = p.parent if _scale(p.parent.name) is not None and not any(p.parent.iterdir()) else None
        if pruned:
            pruned.rmdir()

        def back() -> None:
            p.parent.mkdir(parents=True, exist_ok=True)
            au._atomic_write(p, old)
        self.log.append(back)

    def rollback(self) -> None:
        for undo in reversed(self.log):
            try:
                undo()
            except OSError:
                pass
        self.log.clear()


def _read_text(proj: Path, rel: str) -> str:
    return _safe(proj, rel).read_bytes().decode("utf-8")


def _find(report: dict[str, Any], a: dict[str, Any]) -> dict[str, Any] | None:
    for f in report.get("findings") or []:
        fx = f.get("fix") or {}
        if fx.get("type") == a["type"] and fx.get("rel") == a.get("rel") and fx.get("kind") == a.get("kind"):
            return f
    return None


def _hash_of(proj: Path, rel: str) -> str | None:
    p = _safe(proj, rel)
    return file_hash(p) if p.is_file() else None


def plan_fixes(report: dict[str, Any], actions: list[dict[str, Any]], progress: Any = None) -> list[dict[str, Any]]:
    proj = Path(report["project"])
    pub_ok = _hash_of(proj, "pubspec.yaml") == report.get("pubspec_hash")
    pub_text = _read_text(proj, "pubspec.yaml")
    dart = _code_text(proj)[0]
    names = report.get("name_count") or {}
    seen: set[tuple[str, str, str]] = set()
    units: list[dict[str, Any]] = []
    for a in actions:
        key = (str(a.get("type")), str(a.get("rel")), str(a.get("kind") or ""))
        if key in seen:
            continue
        seen.add(key)
        units.append({"rel": str(a.get("rel") or ""), "type": str(a.get("type")), "kind": a.get("kind"),
                      "action": "write", "fixes": [str(a.get("type"))], "_a": a})
    units.sort(key=lambda u: ORDER.get(u["type"], 9))
    pool = ThreadPoolExecutor(_workers())
    ahead: dict[int, Future[None]] = {}
    try:
        for i, u in enumerate(units):
            if progress is not None:
                progress(i, len(units), "plan")
            _plan_unit(proj, report, u, i, units, ahead, pool, pub_ok, pub_text, dart, names)
    finally:
        pool.shutdown(wait=True, cancel_futures=True)
    return units


def _workers() -> int:
    return max(1, min(MAX_WORKERS, (os.cpu_count() or 2) - 1))


def _plan_unit(proj: Path, report: dict[str, Any], u: dict[str, Any], i: int, units: list[dict[str, Any]],
               ahead: dict[int, Future[None]], pool: ThreadPoolExecutor, pub_ok: bool, pub_text: str,
               dart: list[str], names: dict[str, int]) -> None:
    for j in range(i, min(len(units), i + 2 * _workers())):
        if j not in ahead and units[j]["type"] == "flutter_webp":
            ahead[j] = pool.submit(_plan_webp_unit, proj, report, units[j], pub_ok, dart, names)
    try:
        if i in ahead:
            ahead.pop(i).result()
            return
        f = _find(report, u["_a"]) if u["type"] in FIX_TYPES else None
        if f is None:
            raise au.AuditError("không có trong lần quét gần nhất")
        if u["type"] in ("flutter_declare", "flutter_font"):
            if not pub_ok:
                raise au.AuditError("pubspec.yaml đã đổi sau lần quét; quét lại")
            if _hash_of(proj, u["rel"]) is None:
                raise au.AuditError("file không còn trên đĩa")
            declare = declare_font if u["type"] == "flutter_font" else declare_entry
            if declare(pub_text, u["rel"]) == pub_text:
                raise au.AuditError("đã khai báo")
            u["touch"] = ["pubspec.yaml"]
        elif u["type"] == "flutter_variant":
            if _hash_of(proj, f["src"]) != f["src_hash"]:
                raise au.AuditError("ảnh nguồn đã đổi sau lần quét; quét lại")
            u["target"] = _variant_path(u["rel"], u["kind"])
            if _hash_of(proj, u["target"]) is not None:
                raise au.AuditError("biến thể đã có")
            u["src"], u["src_scale"] = f["src"], f["src_scale"]
            u["touch"] = [u["target"]]
        else:
            raise au.AuditError("không có trong lần quét gần nhất")
    except (au.AuditError, OSError, UnicodeDecodeError, ValueError) as e:
        u.update(action="skip", why=str(e))


def _plan_webp_unit(proj: Path, report: dict[str, Any], u: dict[str, Any], pub_ok: bool, dart: list[str],
                    names: dict[str, int]) -> None:
    f = _find(report, u["_a"])
    if f is None:
        raise au.AuditError("không có trong lần quét gần nhất")
    if not pub_ok:
        raise au.AuditError("pubspec.yaml đã đổi sau lần quét; quét lại")
    _plan_webp(proj, u, f, dart, names)


def _variant_path(base: str, kind: str) -> str:
    d, name = _rel_dir(base), PurePosixPath(base).name
    if not VARIANT_DIR.match(str(kind)):
        raise au.AuditError(f"bad variant {kind}")
    return f"{d}/{kind}/{name}" if d else f"{kind}/{name}"


def _plan_webp(proj: Path, u: dict[str, Any], f: dict[str, Any], dart: list[str], names: dict[str, int]) -> None:
    members = f["members"]
    for m in members:
        if _hash_of(proj, m["rel"]) != m["hash"]:
            raise au.AuditError("ảnh đã đổi sau lần quét; quét lại")
    new_of = {m["rel"]: str(PurePosixPath(m["rel"]).with_suffix(".webp")) for m in members}
    if any(_hash_of(proj, n) is not None for n in new_of.values()):
        raise au.AuditError("đã có file .webp cùng tên")
    before = sum(_safe(proj, m["rel"]).stat().st_size for m in members)
    sized = [estimate_webp(_safe(proj, m["rel"])) for m in members]
    after, estimated = sum(n for n, _ in sized), any(e for _, e in sized)
    if estimated and after >= before * EST_RECHECK:
        after, estimated = sum(len(encode_webp(_safe(proj, m["rel"]))) for m in members), False
    if after >= before:
        raise au.AuditError("WebP không nhẹ hơn bản gốc")
    base = u["rel"]
    bare = _bare_unique(names, PurePosixPath(base).name)
    edits = [r for r in dart if rewrite_refs(_read_text(proj, r), base, new_of[base], bare) != _read_text(proj, r)]
    u.update(members=[m["rel"] for m in members], new_of=new_of, dart=edits, bare=bare, bytes_before=before,
             bytes_after=after, estimated=estimated,
             touch=["pubspec.yaml", *edits, *new_of.keys(), *new_of.values()])


def _encode_members(proj: Path, u: dict[str, Any]) -> dict[str, bytes]:
    return {m: encode_webp(_safe(proj, m)) for m in u["members"]}


def _run_unit(proj: Path, u: dict[str, Any], expected: dict[str, str | None],
              blobs: dict[str, bytes] | None = None) -> None:
    for rel in u.get("touch", []):
        if expected.get(rel, _hash_of(proj, rel)) != _hash_of(proj, rel):
            raise au.AuditError(f"{rel} đã đổi trong lúc sửa")
    tx = _Tx(proj)
    try:
        if u["type"] in ("flutter_declare", "flutter_font"):
            declare = declare_font if u["type"] == "flutter_font" else declare_entry
            tx.write("pubspec.yaml", declare(_read_text(proj, "pubspec.yaml"), u["rel"]).encode("utf-8"))
        elif u["type"] == "flutter_variant":
            ext = PurePosixPath(u["rel"]).suffix.lower()
            tx.write(u["target"], make_variant(_safe(proj, u["src"]), u["src_scale"], _scale(u["kind"]) or 1.0, ext))
        else:
            new_of = u["new_of"]
            data = blobs if blobs is not None else _encode_members(proj, u)
            real = sum(len(b) for b in data.values())
            if real >= sum(_safe(proj, m).stat().st_size for m in u["members"]):
                raise au.AuditError("WebP không nhẹ hơn bản gốc")
            u.update(bytes_after=real, estimated=False)
            for m, blob in data.items():
                tx.write(new_of[m], blob)
            for rel in u["dart"]:
                tx.write(rel, rewrite_refs(_read_text(proj, rel), u["rel"], new_of[u["rel"]], u["bare"]).encode("utf-8"))
            tx.write("pubspec.yaml", rename_entry(_read_text(proj, "pubspec.yaml"), u["rel"], new_of[u["rel"]])
                     .encode("utf-8"))
            for m in u["members"]:
                tx.delete(m)
    except BaseException:
        tx.rollback()
        raise


def apply(report: dict[str, Any], actions: list[dict[str, Any]], backups: Path, dry_run: bool,
          source: dict[str, Any] | None, progress: Any, units: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    proj = Path(report["project"])
    progress = progress or (lambda *_: None)
    doc: dict[str, Any] = {"type": au.FIX_TYPE, "version": 1, "dry_run": dry_run, "project": str(proj),
                           "engine": "flutter", "at": time.time(), "source": source or {}, "files": [],
                           "written": 0, "skipped": 0, "gpu_before": 0, "gpu_after": 0}
    try:
        if units is None:
            units = plan_fixes(report, actions, progress)
    except ScanCancelled:
        doc.update(cancelled=True)
        return doc
    todo = [u for u in units if u["action"] == "write"]
    keep = ("rel", "action", "why", "fixes", "bytes_before", "bytes_after", "estimated")
    doc["files"] = [{k: u[k] for k in keep if k in u} for u in units]
    doc.update(skipped=len(units) - len(todo), bytes_before=sum(u.get("bytes_before", 0) for u in todo),
               bytes_after=sum(u.get("bytes_after", 0) for u in todo))
    if dry_run:
        doc["estimated"] = any(u.get("estimated") for u in todo)
    if dry_run or not todo:
        return doc
    touched = sorted({r for u in todo for r in u["touch"]})
    orig = {r: _hash_of(proj, r) for r in touched}
    backups.mkdir(parents=True, exist_ok=True)
    bid = time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:6]
    zpath = backups / f"{bid}.zip"
    saved = [r for r in touched if orig[r] is not None]
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
        for r in saved:
            z.write(_safe(proj, r), r, ZIP_STORED if r.lower().endswith(PACKED_EXTS) else ZIP_DEFLATED)
    with zipfile.ZipFile(zpath) as z:
        if z.testzip() is not None or len(z.namelist()) != len(saved):
            raise au.AuditError("backup zip failed verification; nothing written")
    doc.update(backup_id=bid, backup=str(zpath))
    expected = dict(orig)
    written = 0
    done: list[dict[str, Any]] = []
    files = [f for f in doc["files"] if f["action"] == "write"]
    pool = ThreadPoolExecutor(_workers())
    ahead: dict[int, Future[dict[str, bytes]]] = {}
    try:
        for i, (u, f) in enumerate(zip(todo, files)):
            try:
                progress(i, len(todo), "files")
            except ScanCancelled:
                doc["cancelled"] = True
                for left in files[i:]:
                    left.update(action="skip", why="cancelled")
                break
            for j in range(i, min(len(todo), i + _workers())):
                if j not in ahead and todo[j]["type"] == "flutter_webp":
                    ahead[j] = pool.submit(_encode_members, proj, todo[j])
            try:
                _run_unit(proj, u, expected, ahead.pop(i).result() if i in ahead else None)
            except (au.AuditError, OSError, UnicodeDecodeError, ValueError) as e:
                f.update(action="skip", why=str(e))
                continue
            f.pop("estimated", None)
            f["bytes_after"] = u.get("bytes_after", f.get("bytes_after"))
            for r in u["touch"]:
                expected[r] = _hash_of(proj, r)
            done.append(u)
            written += 1
    finally:
        pool.shutdown(wait=True, cancel_futures=True)
        doc["written"] = written
        doc["skipped"] = len(doc["files"]) - written
        doc["bytes_before"] = sum(u.get("bytes_before", 0) for u in done)
        doc["bytes_after"] = sum(u.get("bytes_after", 0) for u in done)
        changed = sorted({r for u in done for r in u["touch"]})
        doc["touched"] = [{"rel": r, "old": orig[r], "new": _hash_of(proj, r)} for r in changed
                          if orig[r] != _hash_of(proj, r)]
        if not written:
            zpath.unlink(missing_ok=True)
            doc.pop("backup_id", None)
            doc.pop("backup", None)
        else:
            (backups / f"{bid}.json").write_text(json.dumps(doc, indent=1, ensure_ascii=False), encoding="utf-8")
    return doc


def undo(backups: Path, doc: dict[str, Any], bid: str, force: bool) -> dict[str, Any]:
    """All or nothing: a Dart file edited by hand after the fix would otherwise be left pointing at a restored PNG."""
    proj = Path(doc["project"])
    touched = doc.get("touched") or []
    conflicts = [{"rel": t["rel"], "why": "changed after the fix"} for t in touched
                 if _hash_of(proj, t["rel"]) != t["new"]]
    if conflicts and not force:
        return {"backup_id": bid, "restored": [], "conflicts": conflicts}
    tx = _Tx(proj)
    restored: list[str] = []
    try:
        with zipfile.ZipFile(backups / f"{bid}.zip") as z:
            names = set(z.namelist())
            for t in touched:
                if t["old"] is not None and t["rel"] in names:
                    tx.write(t["rel"], z.read(t["rel"]))
                    restored.append(t["rel"])
        for t in touched:
            if t["old"] is None and _hash_of(proj, t["rel"]) is not None:
                tx.delete(t["rel"])
                restored.append(t["rel"])
    except BaseException:
        tx.rollback()
        raise
    doc.update(undone_at=time.time(), restored=restored, conflicts=conflicts)
    (backups / f"{bid}.json").write_text(json.dumps(doc, indent=1, ensure_ascii=False), encoding="utf-8")
    return {"backup_id": bid, "restored": restored, "conflicts": conflicts}
