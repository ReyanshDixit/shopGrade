import concurrent.futures
import hashlib
import json
import os
import re
import shutil
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from collections import Counter
from pathlib import Path

ROOT = Path.cwd()
ORIGIN = "http://127.0.0.1:3000"
MAX_PAGE = 4 * 1024 * 1024
PAGE_SIZE = 12
URL_LIMIT = 3500


def canonical(path):
    parts = urllib.parse.urlsplit(path)
    return parts.path + (("?" + urllib.parse.urlencode(sorted(urllib.parse.parse_qsl(parts.query)))) if parts.query else "")


def capture(path, expect_json=False):
    request = urllib.request.Request(ORIGIN + path, headers={
        "Accept": "application/json" if expect_json else "text/html",
        "User-Agent": "ShopGrade CI frontend-preview",
    })
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            data = response.read(MAX_PAGE + 1)
            final = urllib.parse.urlsplit(response.geturl())
            if final.hostname not in ("127.0.0.1", "localhost") or len(data) > MAX_PAGE:
                raise RuntimeError("Unexpected response or oversized preview route: " + path)
            if not expect_json and (response.status != 200 or "text/html" not in response.headers.get("Content-Type", "")):
                raise RuntimeError("Non-HTML route: " + path)
            return data, response.status
    except urllib.error.HTTPError as exc:
        if expect_json and exc.code in (401, 403):
            return exc.read(MAX_PAGE), exc.code
        raise


def routes(catalog):
    all_routes = {"/", "/products", "/cart", "/checkout", "/assistant", "/login",
                  "/register", "/forgot-password", "/reset-password", "/verify-email",
                  "/policies", "/privacy", "/terms", "/checkout/confirmation",
                  "/products?category=home", "/products?tag=deal"}
    all_routes.update("/policies/" + f.stem for f in (ROOT / "content/policies").glob("*.md"))
    cnt = Counter()
    for p in catalog["products"]:
        all_routes.add("/products/" + urllib.parse.quote(p["slug"], safe="-"))
        cat = p["categoryPath"].split("/")
        cnt[cat[0]] += 1
        if len(cat) == 3:
            cnt[cat[1]] += 1
            cnt[cat[1] + "-" + cat[2]] += 1
    for category, count in [(None, len(catalog["products"]))] + sorted(cnt.items()):
        for page in range(1, (count + PAGE_SIZE - 1) // PAGE_SIZE + 1):
            query = {}
            if category:
                query["category"] = category
            if page != 1:
                query["page"] = str(page)
            all_routes.add("/products" + ("?" + urllib.parse.urlencode(query) if query else ""))
        for sort in ("price_asc", "price_desc", "rating", "newest"):
            query = {"sort": sort}
            if category:
                query["category"] = category
            all_routes.add("/products?" + urllib.parse.urlencode(query))
    return sorted({canonical(p) for p in all_routes})


def main():
    catalog = json.loads((ROOT / "data/catalog/shopgrade-demo-catalog.json").read_text())
    planned = routes(catalog)
    if len(catalog["products"]) != 2000 or len(planned) > URL_LIMIT:
        raise RuntimeError("Unexpected catalog or route count.")
    out = ROOT / "frontend-preview.zip"
    sha = os.environ["GITHUB_SHA"]
    if not re.fullmatch("[0-9a-f]{40}", sha):
        raise RuntimeError("Missing exact build commit.")
    manifest = {"schema": 1, "commit": sha, "routes": {}, "api": {}, "products": len(catalog["products"])}
    with tempfile.TemporaryDirectory() as tmp:
        base = Path(tmp)
        (base / "pages").mkdir()
        def get(path):
            data, _ = capture(path)
            filename = "pages/" + hashlib.sha256(path.encode()).hexdigest() + ".html"
            (base / filename).write_bytes(data)
            return path, filename
        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
            for i, (path, filename) in enumerate(pool.map(get, planned), 1):
                manifest["routes"][path] = filename
                if i % 200 == 0:
                    print("Captured", i, "/", len(planned), flush=True)
        for endpoint in ("/api/cart", "/api/auth/me"):
            data, status = capture(endpoint, True)
            name = "fixture-" + hashlib.sha256(endpoint.encode()).hexdigest() + ".json"
            json.loads(data)
            (base / name).write_bytes(data)
            manifest["api"][endpoint] = {"file": name, "status": status}
        static = ROOT / ".next/static"
        if not static.is_dir():
            raise RuntimeError("Compiled static assets missing.")
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
            z.writestr("manifest.json", json.dumps(manifest, separators=(",", ":")))
            for f in sorted(base.rglob("*")):
                if f.is_file():
                    z.write(f, f.relative_to(base).as_posix())
            for f in sorted(static.rglob("*")):
                if f.is_file():
                    z.write(f, "_next/static/" + f.relative_to(static).as_posix())
            public = ROOT / "public"
            if public.is_dir():
                for f in sorted(public.rglob("*")):
                    if f.is_file():
                        z.write(f, "public/" + f.relative_to(public).as_posix())
    with zipfile.ZipFile(out) as check:
        if check.testzip() or len(manifest["routes"]) != len(planned):
            raise RuntimeError("Preview integrity failure.")
    if out.stat().st_size > 250 * 1024 * 1024:
        raise RuntimeError("Preview exceeds mobile download budget.")
    print(f"Verified {len(planned)} routes, {out.stat().st_size} compressed bytes.")


if __name__ == "__main__":
    main()
