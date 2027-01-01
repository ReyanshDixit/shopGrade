"""ShopGrade frontend-only GitHub preview, standard-library Python 3."""
import hashlib
import http.server
import json
import mimetypes
import os
import re
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
import zipfile
from pathlib import Path

REPO = "ReyanshDixit/shopGrade"
INTERVAL = 10
PORT = 8765
MAX_DOWNLOAD = 280 * 1024 * 1024
MAX_UNPACKED = 1000 * 1024 * 1024
MAX_ENTRY = 32 * 1024 * 1024
REFS = f"https://github.com/{REPO}.git/info/refs?service=git-upload-pack"
RELEASE = f"https://github.com/{REPO}/releases/download/frontend-preview"
CACHE = None
LOCK = threading.RLock()
ACTIVE = None
STATUS = "Waiting for GitHub preview"
STOP = threading.Event()

REFRESH = """<script>(function(){
 const state = document.documentElement.dataset.shopgradePreview;
 async function check(){try{const r=await fetch('/__preview/version',{cache:'no-store'});const v=await r.json();if(v.commit&&v.commit!==state)location.reload()}catch(e){}}
 setInterval(check,10000);
 document.addEventListener('click',function(e){const a=e.target.closest&&e.target.closest('a[href]');if(!a||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||a.target==='_blank'||e.button!==0)return;const u=new URL(a.href,location.href);if(u.origin!==location.origin||u.pathname===location.pathname&&u.search===location.search&&u.hash)return;e.preventDefault();e.stopImmediatePropagation();location.assign(u.href)},true);
})();</script>"""


def normalize(path):
    p = urllib.parse.urlsplit(path)
    q = [(k, v) for k, v in urllib.parse.parse_qsl(p.query) if k != "_rsc" and not (k == "page" and v == "1")]
    return p.path + ("?" + urllib.parse.urlencode(sorted(q)) if q else "")


def writable_cache():
    candidates = []
    if os.environ.get("TMPDIR"):
        candidates.append(Path(os.environ["TMPDIR"]))
    try:
        candidates.append(Path(tempfile.gettempdir()))
    except (OSError, FileNotFoundError):
        pass
    candidates.append(Path.cwd())
    if "__file__" in globals():
        candidates.append(Path(__file__).resolve().parent)
    for base in candidates:
        try:
            if base.resolve() == Path("/"):
                continue
            selected = base / "shopgrade-frontend-cache"
            selected.mkdir(mode=0o700, parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(dir=selected):
                pass
            return selected
        except OSError:
            continue
    raise RuntimeError("Python IDE has no writable cache folder. Save this file in your app Documents folder.")


def parse_main_ref(data):
    i = 0
    while i < len(data):
        if i + 4 > len(data):
            raise ValueError("Truncated Git response.")
        length = int(data[i:i+4], 16)
        if length in (0, 1, 2):
            i += 4
            continue
        if length < 4 or i + length > len(data):
            raise ValueError("Invalid Git response.")
        record = data[i+4:i+length].rstrip(b"\n")
        match = re.fullmatch(rb"([0-9a-f]{40}) refs/heads/main(?:\x00.*)?", record)
        if match:
            return match.group(1).decode("ascii")
        i += length
    raise RuntimeError("Cannot locate the public main branch.")


def main_ref(etag=None):
    headers = {"Accept": "application/x-git-upload-pack-advertisement",
               "User-Agent": "ShopGrade-iOS-Frontend"}
    if etag:
        headers["If-None-Match"] = etag
    request = urllib.request.Request(REFS, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=25) as response:
            data = response.read(2 * 1024 * 1024 + 1)
            if len(data) > 2 * 1024 * 1024:
                raise RuntimeError("Public refs response is too large.")
            return parse_main_ref(data), response.headers.get("ETag")
    except urllib.error.HTTPError as error:
        if error.code == 304:
            return None, etag
        raise RuntimeError(f"Public Git ref HTTP {error.code}.") from None


def latest_release():
    request = urllib.request.Request(RELEASE + "/preview.json", headers={
        "User-Agent": "ShopGrade-iOS-Frontend", "Cache-Control": "no-cache"})
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            data = response.read(65537)
            if len(data) > 65536:
                raise ValueError("Release metadata too large.")
            meta = json.loads(data)
    except urllib.error.HTTPError as error:
        if error.code == 404:
            return None
        raise RuntimeError(f"Public preview HTTP {error.code}.") from None
    if not re.fullmatch("[0-9a-f]{40}", meta.get("commit", "")) or not re.fullmatch("[0-9a-f]{64}", meta.get("sha256", "")) or meta.get("filename") != "frontend-preview.zip":
        raise ValueError("Invalid release metadata.")
    if not isinstance(meta.get("bytes"), int) or not 0 < meta["bytes"] <= MAX_DOWNLOAD:
        raise ValueError("Invalid preview release size.")
    return meta


def download_public(meta, target):
    request = urllib.request.Request(RELEASE + "/frontend-preview.zip", headers={
        "User-Agent": "ShopGrade-iOS-Frontend", "Cache-Control": "no-cache"})
    digest = hashlib.sha256()
    total = 0
    with urllib.request.urlopen(request, timeout=60) as response, target.open("wb") as dest:
        if urllib.parse.urlsplit(response.geturl()).scheme != "https":
            raise RuntimeError("Unsafe preview redirect.")
        while True:
            chunk = response.read(1024 * 1024)
            if not chunk:
                break
            total += len(chunk)
            if total > MAX_DOWNLOAD:
                raise RuntimeError("Preview download exceeds mobile limit.")
            digest.update(chunk)
            dest.write(chunk)
    if total != meta["bytes"] or digest.hexdigest() != meta["sha256"]:
        raise RuntimeError("Preview changed while downloading; waiting for updated release.")


def inspect_bundle(path, expected=None):
    bundle = zipfile.ZipFile(path)
    try:
        files = bundle.infolist()
        if len(files) > 20000 or sum(i.file_size for i in files) > MAX_UNPACKED:
            raise ValueError("Preview archive is too large.")
        names = set()
        for entry in files:
            p = Path(entry.filename)
            if p.is_absolute() or ".." in p.parts or "\\" in entry.filename or entry.filename in names or entry.file_size > MAX_ENTRY:
                raise ValueError("Invalid preview archive entry.")
            names.add(entry.filename)
        manifest = json.loads(bundle.read("manifest.json"))
        commit = manifest["commit"]
        if manifest["schema"] != 1 or not re.fullmatch("[0-9a-f]{40}", commit) or (expected and commit != expected):
            raise ValueError("Preview does not match the requested main commit.")
        if "/" not in manifest["routes"] or len(manifest["routes"]) > 3500:
            raise ValueError("Preview route manifest is invalid.")
        for filename in manifest["routes"].values():
            if filename not in names or not re.fullmatch(r"pages/[0-9a-f]{64}\.html", filename):
                raise ValueError("Missing or invalid preview page.")
        for item in manifest.get("api", {}).values():
            if item["file"] not in names or item["status"] not in (200, 401, 403):
                raise ValueError("Invalid preview fixture.")
        return bundle, manifest
    except Exception:
        bundle.close()
        raise


def install_public(temporary, expected):
    global ACTIVE
    bundle, manifest = inspect_bundle(temporary, expected)
    bundle.close()
    final = CACHE / (expected + ".zip")
    os.replace(temporary, final)
    new_bundle, manifest = inspect_bundle(final, expected)
    with LOCK:
        old = ACTIVE
        ACTIVE = (new_bundle, manifest)
        if old:
            old[0].close()
        (CACHE / "active.txt").write_text(expected)
    for old_file in CACHE.glob("*.zip"):
        if old_file != final and re.fullmatch(r"[0-9a-f]{40}\.zip", old_file.name):
            old_file.unlink(missing_ok=True)


def poll():
    global STATUS
    etag = None
    desired = None
    backoff = INTERVAL
    while not STOP.is_set():
        try:
            result, etag = main_ref(etag)
            if result:
                desired = result
            with LOCK:
                current = ACTIVE[1]["commit"] if ACTIVE else None
            if desired and desired != current:
                STATUS = "Checking public preview for main " + desired[:8]
                meta = latest_release()
                if meta and meta["commit"] != current:
                    STATUS = "Downloading frontend " + meta["commit"][:8]
                    with tempfile.TemporaryDirectory(dir=CACHE) as tmp:
                        dest = Path(tmp) / "frontend-preview.zip"
                        download_public(meta, dest)
                        install_public(dest, meta["commit"])
                    current = meta["commit"]
                    print("Frontend loaded:", current[:8], flush=True)
                if current != desired:
                    STATUS = "Latest main is building; showing last available preview." if current else "Waiting for the first public frontend build."
                else:
                    STATUS = "Frontend ready: " + current[:8]
            elif current:
                STATUS = "Frontend ready: " + current[:8]
            backoff = INTERVAL
        except Exception as error:
            STATUS = str(error)
            print(STATUS, flush=True)
            backoff = min(300, max(30, backoff * 2))
        STOP.wait(backoff)


def info_page(message, refresh=True):
    import html
    return ("<!doctype html><meta name='viewport' content='width=device-width, initial-scale=1'>"
            "<title>ShopGrade Preview</title><style>body{font:16px system-ui;margin:10vw;color:#17251d}"
            "a{color:#216942}</style><h2>ShopGrade preview</h2><p>" + html.escape(message) +
            "</p><a href='/'>Home</a>" + ("<script>setTimeout(()=>location.reload(),10000)</script>" if refresh else "")).encode()


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def send_bytes(self, status, data, mime="text/html; charset=utf-8"):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def do_POST(self):
        self.send_bytes(503, b'{"ok":false,"error":{"code":"PREVIEW_ONLY","message":"Frontend preview only: no backend actions."}}', "application/json")

    do_PUT = do_PATCH = do_DELETE = do_POST

    def do_GET(self):
        origin = urllib.parse.urlsplit(self.path)
        if origin.path == "/__preview/version":
            with LOCK:
                commit = ACTIVE[1]["commit"] if ACTIVE else None
            self.send_bytes(200, json.dumps({"commit": commit, "status": STATUS}).encode(), "application/json")
            return
        with LOCK:
            if ACTIVE is None:
                self.send_bytes(200, info_page(STATUS))
                return
            bundle, manifest = ACTIVE
            path = normalize(self.path)
            if "_rsc" in urllib.parse.parse_qs(origin.query):
                self.send_bytes(404, b"", "text/plain")
                return
            if origin.path.startswith("/api/"):
                fixture = manifest.get("api", {}).get(path)
                if fixture:
                    self.send_bytes(fixture["status"], bundle.read(fixture["file"]), "application/json")
                else:
                    self.do_POST()
                return
            filename = manifest["routes"].get(path)
            if filename:
                html = bundle.read(filename).decode("utf-8")
                html = re.sub(r"<html(?=\s|>)", '<html data-shopgrade-preview="' + manifest["commit"] + '"', html, count=1)
                html = html.replace("</head>", REFRESH + "</head>", 1)
                self.send_bytes(200, html.encode())
                return
            name = urllib.parse.unquote(origin.path).lstrip("/")
            if ".." not in Path(name).parts and "\\" not in name:
                for candidate in (name if name.startswith("_next/static/") else "", "public/" + name):
                    if candidate and candidate in bundle.namelist():
                        data = bundle.read(candidate)
                        self.send_bytes(200, data, mimetypes.guess_type(candidate)[0] or "application/octet-stream")
                        return
        self.send_bytes(404, info_page("This route requires backend data or was not included in the static preview.", False))

    do_HEAD = do_GET


def main():
    global ACTIVE, CACHE
    CACHE = writable_cache()
    saved = CACHE / "active.txt"
    if saved.is_file():
        commit = saved.read_text().strip()
        if re.fullmatch("[0-9a-f]{40}", commit):
            try:
                ACTIVE = inspect_bundle(CACHE / (commit + ".zip"), commit)
            except Exception:
                pass
    thread = threading.Thread(target=poll, daemon=True)
    thread.start()
    server = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    url = f"http://127.0.0.1:{PORT}/"
    print("Open", url, "in your browser. Keep Python running.")
    def open_browser():
        try:
            webbrowser.open(url)
        except Exception:
            print("Open the printed localhost URL manually.")
    try:
        threading.Timer(0.5, open_browser).start()
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        STOP.set()
        server.server_close()


if __name__ == "__main__":
    main()
