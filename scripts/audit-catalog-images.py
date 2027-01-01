#!/usr/bin/env python3
import argparse
import collections
from datetime import datetime, timezone
import hashlib
import io
import json
from pathlib import Path
import re
import subprocess
import tempfile
import time
from urllib.parse import unquote, urlsplit

from PIL import Image, ImageOps

Image.MAX_IMAGE_PIXELS = 25_000_000
MAX_IMAGE_BYTES = 2 * 1024 * 1024
MAX_PARALLEL = 6
MAX_BATCH = 100
TERMINAL = {"decoded", "not_found", "forbidden", "rate_limited", "invalid_image"}
IMAGE_ID_PATTERN = r"[A-Za-z0-9_+\-]+"
PRODUCT_ID_PATTERN = r"sgc[0-9a-f]{12}"


def timestamp():
    return datetime.now(timezone.utc).isoformat()


def product_record(product):
    ident = product["id"]
    source = product["source"]
    source_id = product["sourceId"]
    url = product["imageUrl"]
    if not isinstance(ident, str) or not re.fullmatch(PRODUCT_ID_PATTERN, ident):
        raise ValueError("Invalid catalog ID")
    if not isinstance(source_id, str) or not isinstance(url, str) or len(url) > 500:
        raise ValueError(f"Invalid source ID or URL: {ident}")
    if any(ord(c) <= 32 or ord(c) >= 127 for c in url) or "\\" in url:
        raise ValueError(f"Invalid URL characters: {ident}")
    u = urlsplit(url)
    if u.scheme != "https" or u.query or u.fragment:
        raise ValueError(f"Unexpected URL scheme or suffix: {ident}")
    path = unquote(u.path)
    image_id = None
    if source == "abo" and u.netloc == "m.media-amazon.com":
        match = re.fullmatch(
            rf"/images/I/({IMAGE_ID_PATTERN})(?:\._[A-Za-z0-9_,]+)?\.(?:jpe?g|png|webp)",
            path, flags=re.IGNORECASE
        )
        if not match:
            raise ValueError(f"Unexpected ABO image path: {ident}")
        image_id = match.group(1)
    elif source == "abo" and u.netloc == "amazon-berkeley-objects.s3.amazonaws.com":
        if not re.fullmatch(r"/images/(?:small|original)/[0-9a-f]{2}/[0-9a-f]{8}\.jpg", path):
            raise ValueError(f"Unexpected ABO official image path: {ident}")
    elif source == "dummyjson" and u.netloc == "cdn.dummyjson.com":
        if not re.fullmatch(r"/product-images/[^/]+/[^/]+/(?:[1-9][0-9]*|thumbnail)\.webp", path):
            raise ValueError(f"Unexpected DummyJSON image path: {ident}")
    else:
        raise ValueError(f"Unexpected source or image host: {ident}")
    if any(s in (".", "..") for s in path.split("/")) or "\\" in path:
        raise ValueError(f"Unexpected path component: {ident}")
    return {
        "id": ident, "source": source, "sourceId": source_id, "url": url,
        **({"imageId": image_id} if image_id else {}),
    }


def image_manifest_sha(records):
    pairs = [[r["id"], r["url"]] for r in sorted(records, key=lambda r: r["id"])]
    return hashlib.sha256(json.dumps(
        pairs, ensure_ascii=True, separators=(",", ":")
    ).encode("ascii")).hexdigest()


def image_evidence(path):
    size = path.stat().st_size
    if not 0 < size <= MAX_IMAGE_BYTES:
        raise ValueError("invalid image byte count")
    data = path.read_bytes()
    with Image.open(io.BytesIO(data)) as im:
        if im.format not in {"JPEG", "PNG", "WEBP"}:
            raise ValueError("unexpected image format")
        if im.width > Image.MAX_IMAGE_PIXELS // im.height:
            raise ValueError("image exceeds decoded pixel limit")
        im.verify()
    with Image.open(io.BytesIO(data)) as im:
        im = ImageOps.exif_transpose(im).convert("RGBA")
        if im.width < 32 or im.height < 32:
            raise ValueError("implausibly small")
        white = Image.new("RGBA", im.size, (255, 255, 255, 255))
        white.alpha_composite(im)
        rgb = white.convert("RGB")
        sha = hashlib.sha256(str(rgb.size).encode() + rgb.tobytes()).hexdigest()
        ash = rgb.convert("L").resize((9, 8), Image.Resampling.LANCZOS)
        pixels = list(ash.get_flattened_data() if hasattr(ash, "get_flattened_data") else ash.getdata())
        dhash = 0
        for y in range(8):
            for x in range(8):
                dhash = (dhash << 1) | (pixels[y * 9 + x] > pixels[y * 9 + x + 1])
        return {
            "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest(),
            "pixelSha256": sha, "width": rgb.width, "height": rgb.height,
            "dHash": f"{dhash:016x}",
        }


def duplicate_groups(rows, key):
    groups = collections.defaultdict(list)
    for r in rows:
        digest = r.get(key)
        if r["result"] == "decoded" and digest:
            groups[digest].append(r["id"])
    return [sorted(ids) for ids in groups.values() if len(ids) > 1]


def summarize(rows):
    counts = collections.Counter(row["result"] for row in rows)
    attempted = sum(bool(r.get("attempted")) for r in rows)
    return {
        "products": len(rows), "attempted": attempted,
        "decoded": counts["decoded"], "results": dict(sorted(counts.items())),
        "fileDuplicateGroups": duplicate_groups(rows, "sha256"),
        "pixelDuplicateGroups": duplicate_groups(rows, "pixelSha256"),
        "equalDHashCandidateGroups": duplicate_groups(rows, "dHash"),
    }


def run_batch(records, directory, parallelism, budget):
    paths = {r["id"]: directory / (r["id"] + ".img") for r in records}
    cfg = directory / "curl.cfg"
    with cfg.open("w") as f:
        for r in records:
            f.write("url = " + json.dumps(r["url"]) + "\n")
            f.write("output = " + json.dumps(str(paths[r["id"]])) + "\n")
    args = [
        "curl", "--disable", "--silent", "--show-error", "--parallel",
        "--parallel-max", str(parallelism), "--connect-timeout", "12",
        "--max-time", "25", "--max-filesize", str(MAX_IMAGE_BYTES), "--proto",
        "=https", "--no-progress-meter", "--fail", "--write-out",
        "%{json}\\n", "-K", str(cfg),
    ]
    try:
        proc = subprocess.run(
            args, capture_output=True, timeout=max(0.1, budget), check=False,
        )
        stdout = proc.stdout
        deadline = False
    except subprocess.TimeoutExpired as e:
        stdout = e.stdout or b""
        deadline = True
    results = {}
    for line in stdout.splitlines():
        try:
            result = json.loads(line)
        except ValueError:
            continue
        filename = result.get("filename_effective")
        if isinstance(filename, str):
            ident = Path(filename).stem
            if ident in paths and Path(filename) == paths[ident]:
                results[ident] = result
    rows = []
    at = timestamp()
    for record in records:
        ident = record["id"]
        path = paths[ident]
        result = results.get(ident, {})
        http = result.get("response_code", 0)
        row = {
            **record, "attempted": bool(result), "checkedAt": at,
            "http": http, "curlExit": result.get("exitcode"),
        }
        if http == 200 and result.get("exitcode") == 0 and path.is_file():
            try:
                row.update(image_evidence(path))
                state = "decoded"
            except (OSError, ValueError, Image.DecompressionBombError, Image.DecompressionBombWarning):
                state = "invalid_image"
        elif not result and deadline:
            state = "deadline_unverified"
        elif http == 403:
            state = "forbidden"
        elif http == 404:
            state = "not_found"
        elif http == 429:
            state = "rate_limited"
        elif 500 <= http < 600:
            state = "server_error"
        elif 300 <= http < 400:
            state = "redirect_not_followed"
        elif http == 200:
            state = "transfer_incomplete"
        else:
            state = "transport_error"
        row["result"] = state
        path.unlink(missing_ok=True)
        rows.append(row)
    return rows


def write_result(path, obj):
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(json.dumps(obj, ensure_ascii=True, separators=(",", ":")) + "\n")
    temp.replace(path)


def main():
    parser = argparse.ArgumentParser(description="Read-only catalog storefront image audit")
    parser.add_argument("--catalog", type=Path, default=Path("data/catalog/shopgrade-demo-catalog.json"))
    parser.add_argument("--out", type=Path, required=True, help="Dedicated output directory")
    parser.add_argument("--source", choices=["all", "abo", "dummyjson"], default="all")
    parser.add_argument("--parallel", type=int, default=4)
    parser.add_argument("--batch-size", type=int, default=60)
    parser.add_argument("--budget-seconds", type=int, default=1200)
    args = parser.parse_args()
    if not 1 <= args.parallel <= MAX_PARALLEL or not 1 <= args.batch_size <= MAX_BATCH:
        parser.error("max parallel 6 and batch size 100")
    if not 1 <= args.budget_seconds <= 3600:
        parser.error("budget must be 1–3600 seconds")
    raw = args.catalog.read_bytes()
    records = [product_record(p) for p in json.loads(raw)["products"]]
    if len(records) != len({r["id"] for r in records}):
        raise SystemExit("Duplicate product IDs")
    if len(records) != len({r["url"] for r in records}):
        raise SystemExit("Duplicate primary URLs")
    args.out.mkdir(parents=True, exist_ok=True)
    out = args.out.resolve()
    journal = out / "checkpoint.jsonl"
    prior = {}
    if journal.exists():
        for line in journal.read_text().splitlines():
            row = json.loads(line)
            prior[(row["id"], row["url"])] = row
    computed = []
    start = time.monotonic()
    host_groups = collections.defaultdict(list)
    for r in records:
        host_groups[urlsplit(r["url"]).netloc].append(r)
    for host, items in host_groups.items():
        pending = []
        for r in items:
            cached = prior.get((r["id"], r["url"]))
            if cached and cached["result"] in TERMINAL:
                computed.append(cached)
            elif cached and cached["result"] not in TERMINAL and args.source in ("all", r["source"]):
                pending.append(r)
            elif args.source not in ("all", r["source"]):
                computed.append({**r, "attempted": False, "result": "source_not_selected"})
            else:
                pending.append(r)
        stop_reason = None
        if any(r.get("result") == "rate_limited" for r in computed if urlsplit(r["url"]).netloc == host):
            stop_reason = "host_rate_limited"
        if sum(r.get("result") == "forbidden" for r in computed if urlsplit(r["url"]).netloc == host) >= 6 and not any(r.get("result") == "decoded" for r in computed if urlsplit(r["url"]).netloc == host):
            stop_reason = "host_access_denied"
        n = 0
        while n < len(pending):
            remaining = args.budget_seconds - (time.monotonic() - start)
            if stop_reason or remaining <= 0:
                computed.extend({**r, "attempted": False, "result": stop_reason or "budget_exhausted"} for r in pending[n:])
                break
            first_size = min(args.parallel, args.batch_size)
            size = first_size if n == 0 else args.batch_size
            batch = pending[n:n + size]
            with tempfile.TemporaryDirectory(prefix="media-", dir=out) as temporary:
                rows = run_batch(batch, Path(temporary), args.parallel, remaining)
            n += len(batch)
            computed.extend(rows)
            with journal.open("a") as checkpoint:
                for r in rows:
                    checkpoint.write(json.dumps(r, separators=(",", ":")) + "\n")
                checkpoint.flush()
            counts = collections.Counter(r["result"] for r in rows)
            print(host, n, "/", len(pending), dict(counts), flush=True)
            if counts["rate_limited"]:
                stop_reason = "host_rate_limited"
            elif counts["forbidden"] == len(rows):
                stop_reason = "host_access_denied"
            elif counts["transport_error"] + counts["server_error"] >= max(1, len(rows) // 2):
                stop_reason = "host_unavailable"
            if n < len(pending) and stop_reason is None:
                time.sleep(min(2, max(0, args.budget_seconds - time.monotonic() + start)))
    indexed = {r["id"]: r for r in computed}
    rows = [indexed[r["id"]] for r in records]
    result = {
        "schemaVersion": 1, "catalogSha256": hashlib.sha256(raw).hexdigest(),
        "imageManifestSha256": image_manifest_sha(records), "finishedAt": timestamp(),
        "summary": summarize(rows), "records": rows,
    }
    write_result(out / "image-verification.json", result)
    print(json.dumps(result["summary"], indent=2))
    passed = result["summary"]["decoded"] == len(records) and not result["summary"]["pixelDuplicateGroups"] and not result["summary"]["fileDuplicateGroups"]
    return 0 if passed else 2


if __name__ == "__main__":
    raise SystemExit(main())
