#!/usr/bin/env python3
"""Kaggle wiring for Resonance PTQ calibration harness.

- Reads Kaggle credentials from a local secrets file (never committed).
- Selects an account by name (default: tap919beats).
- Configures Kaggle API env vars for subprocess/kaggle SDK use.
- Can package calibration artifacts and optionally upload a Kaggle dataset.

Secrets file default: D:\\phone ecosystem\\docs\\opencode api.txt
Expected line formats (flexible): contains account name and KGAT_... token.

Usage:
  python tools/kaggle_calibration.py --check
  python tools/kaggle_calibration.py --package --out tools/out/kaggle_calib_bundle
  python tools/kaggle_calibration.py --upload-dataset --dataset-slug tap919/resonance-ptq-calibration --bundle tools/out/kaggle_calib_bundle
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

DEFAULT_SECRETS = Path(r"D:\phone ecosystem\docs\opencode api.txt")
DEFAULT_ACCOUNT = "tap919beats"
TOKEN_RE = re.compile(r"(KGAT_[A-Za-z0-9]+)")


def load_kaggle_token(secrets_path: Path, account: str) -> str:
    if not secrets_path.exists():
        raise SystemExit(f"Secrets file not found: {secrets_path}")
    text = secrets_path.read_text(encoding="utf-8", errors="ignore").splitlines()
    account_l = account.lower()
    # Prefer lines mentioning the account name.
    candidates = [ln for ln in text if account_l in ln.lower() and "KGAT_" in ln]
    if not candidates:
        # fallback: any KGAT line (not ideal, but explicit)
        candidates = [ln for ln in text if "KGAT_" in ln]
    for ln in candidates:
        m = TOKEN_RE.search(ln)
        if m:
            return m.group(1)
    raise SystemExit(f"No Kaggle token found for account '{account}' in {secrets_path}")


def configure_kaggle_env(token: str, username: str | None = None) -> dict[str, str]:
    env = os.environ.copy()
    # Kaggle supports KAGGLE_API_TOKEN for newer tokens; also set legacy vars if username provided.
    env["KAGGLE_API_TOKEN"] = token
    if username:
        env["KAGGLE_USERNAME"] = username
        env["KAGGLE_KEY"] = token
    return env


def check_kaggle(env: dict[str, str]) -> int:
    cmd = [sys.executable, "-m", "kaggle", "--version"]
    try:
        p = subprocess.run(cmd, env=env, capture_output=True, text=True)
    except Exception as e:
        print(f"kaggle invocation failed: {e}")
        return 1
    sys.stdout.write(p.stdout)
    sys.stderr.write(p.stderr)
    if p.returncode != 0:
        print("Kaggle CLI not available. Install with: pip install kaggle")
    return p.returncode


def copy_if_exists(src: Path, dst: Path) -> bool:
    if not src.exists():
        return False
    dst.parent.mkdir(parents=True, exist_ok=True)
    if src.is_dir():
        if dst.exists():
            shutil.rmtree(dst)
        shutil.copytree(src, dst)
    else:
        shutil.copy2(src, dst)
    return True


def package_bundle(out_dir: Path, resonance_root: Path) -> Path:
    out_dir.mkdir(parents=True, exist_ok=True)
    # Include measurement harness and tools; exclude node_modules/dist/large outputs by default.
    include = [
        resonance_root / "tools" / "render_note.ts",
        resonance_root / "tools" / "ref_compare_pianoteq.py",
        resonance_root / "tools" / "render_pianoteq_cli.py",
        resonance_root / "tools" / "kaggle_calibration.py",
        resonance_root / "tools" / "kaggle_ptq_calibration.ipynb",
        resonance_root / "src" / "audio" / "engines",
        resonance_root / "src" / "audio" / "dsp",
        resonance_root / "src" / "bridge",
        resonance_root / "src" / "tokens",
        resonance_root / "package.json",
        resonance_root / "tsconfig.json",
        resonance_root.parent / "analog" / "tools" / "measure.py",
    ]
    manifest = {"files": [], "missing": []}
    for src in include:
        if not src.exists():
            manifest["missing"].append(str(src))
            continue
        rel = src.relative_to(resonance_root.parent) if resonance_root.parent in src.parents or src == resonance_root.parent else src.name
        dst = out_dir / rel
        copy_if_exists(src, dst)
        manifest["files"].append(str(rel))
    (out_dir / "bundle_manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"wrote bundle: {out_dir}")
    if manifest["missing"]:
        print("missing:", manifest["missing"])
    return out_dir


def write_dataset_metadata(bundle: Path, slug: str, title: str) -> Path:
    owner, _, dataset = slug.partition("/")
    if not owner or not dataset:
        raise SystemExit("--dataset-slug must be owner/dataset")
    meta = {
        "title": title,
        "id": slug,
        "licenses": [{"name": "CC0-1.0"}],
    }
    p = bundle / "dataset-metadata.json"
    p.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    return p


def upload_dataset(bundle: Path, slug: str, title: str, env: dict[str, str], create: bool) -> int:
    write_dataset_metadata(bundle, slug, title)
    cmd = [sys.executable, "-m", "kaggle", "datasets", "create" if create else "version", "-p", str(bundle)]
    if not create:
        cmd += ["-m", "Update calibration bundle"]
    else:
        cmd += ["-r", "zip"]
    print("Running:", " ".join(cmd))
    p = subprocess.run(cmd, env=env)
    return p.returncode


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--secrets", default=str(DEFAULT_SECRETS))
    ap.add_argument("--account", default=DEFAULT_ACCOUNT)
    ap.add_argument("--username", default="", help="Optional Kaggle username for legacy env vars")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--package", action="store_true")
    ap.add_argument("--out", default="tools/out/kaggle_calib_bundle")
    ap.add_argument("--upload-dataset", action="store_true")
    ap.add_argument("--dataset-slug", default="")
    ap.add_argument("--dataset-title", default="Resonance PTQ Calibration Harness")
    ap.add_argument("--bundle", default="")
    ap.add_argument("--create", action="store_true", help="Create dataset (default: version)")
    args = ap.parse_args()

    token = load_kaggle_token(Path(args.secrets), args.account)
    env = configure_kaggle_env(token, args.username or None)

    if args.check:
        return check_kaggle(env)

    resonance_root = Path(__file__).resolve().parents[1]
    bundle = Path(args.bundle) if args.bundle else (resonance_root / args.out)

    if args.package:
        package_bundle(bundle, resonance_root)

    if args.upload_dataset:
        if not args.dataset_slug:
            raise SystemExit("--dataset-slug required")
        if not bundle.exists():
            raise SystemExit(f"Bundle not found: {bundle}. Run with --package first.")
        return upload_dataset(bundle, args.dataset_slug, args.dataset_title, env, args.create)

    if not args.check and not args.package and not args.upload_dataset:
        ap.print_help()
        print("\nCredential loaded for account:", args.account)
        print("KAGGLE_API_TOKEN set in child env: yes (value not printed)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
