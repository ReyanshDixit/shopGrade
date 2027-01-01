"""ShopGrade frontend-only GitHub preview, standard-library Python 3."""
import getpass
import hashlib
import http.server
import json
import mimetypes
import os
import re
import shutil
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
API = "https://api.github.com"
ARTIFACT = "shopgrade-frontend-preview"
CACHE = Path.home() / ".shopgrade-frontend-preview"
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


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def github(path, token, etag=None):
    headers = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28",
               "User-Agent": "ShopGrade-iOS-Frontend", "Authorization": "Bearer " + token}
    if etag:
        headers["If-None-Match"] = etag
    request = urllib.request.Request(API + path, headers=headers)
    try:
        with urllib.request.build_opener(NoRedirect()).open(request, timeout=30) as response:
            return json.loads(response.read(8 * 1024 * 1024)), response.headers.get("ETag")
    except urllib.error.HTTPError as error:
        if error.code == 304:
            return None, etag
        if error.code in (403, 429):
            delay = error.headers.get("Retry-After")
            reset = error.headers.get("X-RateLimit-Reset")
            if delay and delay.isdigit():
                raise RuntimeError("GitHub rate limited; retry after " + delay + " seconds.") from None
            if reset and reset.isdigit():
                raise RuntimeError("GitHub access or rate limit; retry later.") from None
        raise RuntimeError(f"GitHub API HTTP {error.code}; check token permissions.") from None


def download_artifact(artifact_id, token, target):
    url = f"{API}/repos/{REPO}/actions/artifacts/{artifact_id}/zip"
    req = urllib.request.Request(url, headers={"Authorization": "Bearer " + token,
        "Accept": "application/vnd.github+json", "User-Agent": "ShopGrade-iOS-Frontend"})
    try:
        response = urllib.request.build_opener(NoRedirect()).open(req, timeout=30)
    except urllib.error.HTTPError as error:
        if error.code not in (301, 302, 303, 307, 308):
            raise RuntimeError(f"Artifact download HTTP {error.code}.") from None
        redirect = error.headers.get("Location", "")
        parts = urllib.parse.urlsplit(redirect)
        if parts.scheme != "https" or not parts.hostname or parts.username or parts.password:
            raise RuntimeError("Unsafe artifact redirect.")
        response = urllib.request.urlopen(urllib.request.Request(redirect, headers={
            "User-Agent": "ShopGrade-iOS-Frontend"}), timeout=60)
    total = 0
    with response, open(target, "wb") as dest:
        while True:
            chunk = response.read(1024 * 1024)
            if not chunk:
                break
            total += len(chunk)
            if total > MAX_DOWNLOAD:
                raise RuntimeError("Preview download exceeds the mobile size limit.")
            dest.write(chunk)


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


def install(outer, expected):
    global ACTIVE
    with zipfile.ZipFile(outer) as wrapper:
        candidates = [i for i in wrapper.infolist() if i.filename == "frontend-preview.zip"]
        if len(candidates) != 1 or candidates[0].file_size > MAX_DOWNLOAD:
            raise RuntimeError("The CI artifact has no bounded frontend bundle.")
        temporary = CACHE / (expected + ".partial")
        with wrapper.open(candidates[0]) as src, temporary.open("wb") as dest:
            shutil.copyfileobj(src, dest, 1024 * 1024)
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


def poll(token):
    global STATUS, ACTIVE
    etag = None
    desired = None
    backoff = INTERVAL
    last_artifact_check = 0.0
    while not STOP.is_set():
        try:
            result, etag = github(f"/repos/{REPO}/commits/main", token, etag)
            if result:
                if desired != result["sha"]:
                    last_artifact_check = 0.0
                desired = result["sha"]
            with LOCK:
                current = ACTIVE[1]["commit"] if ACTIVE else None
            if desired and desired != current and time.monotonic() - last_artifact_check >= 30:
                last_artifact_check = time.monotonic()
                STATUS = "Main updated; waiting for its verified frontend build: " + desired[:8]
                query = urllib.parse.urlencode({"head_sha": desired, "status": "success", "per_page": 30})
                runs, _ = github(f"/repos/{REPO}/actions/runs?{query}", token)
                for run in runs["workflow_runs"]:
                    if run["head_sha"] != desired or run["name"] != "CI" or run.get("event") not in ("push", "workflow_dispatch") or run.get("head_branch") != "main":
                        continue
                    artifacts, _ = github(f"/repos/{REPO}/actions/runs/{run['id']}/artifacts?name={ARTIFACT}", token)
                    available = next((a for a in artifacts["artifacts"] if a["name"] == ARTIFACT and not a["expired"]), None)
                    if not available:
                        continue
                    STATUS = "Downloading frontend " + desired[:8]
                    with tempfile.TemporaryDirectory(dir=CACHE) as tmp:
                        dest = Path(tmp) / "artifact.zip"
                        download_artifact(available["id"], token, dest)
                        if available.get("digest", "").startswith("sha256:"):
                            digest = hashlib.sha256()
                            with dest.open("rb") as f:
                                for block in iter(lambda: f.read(1024 * 1024), b""):
                                    digest.update(block)
                            if "sha256:" + digest.hexdigest() != available["digest"]:
                                raise RuntimeError("Artifact checksum mismatch.")
                        install(dest, desired)
                    STATUS = "Frontend ready: " + desired[:8]
                    print(STATUS, flush=True)
                    break
            elif current and desired == current:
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
    global ACTIVE
    token = os.environ.get("SHOPGRADE_GITHUB_TOKEN")
    if not token:
        print("Enter a GitHub fine-grained read-only token for shopGrade (Contents + Actions: read).")
        token = getpass.getpass("GitHub token: ").strip()
    if not token:
        raise RuntimeError("A token is required because shopGrade is private.")
    CACHE.mkdir(mode=0o700, parents=True, exist_ok=True)
    saved = CACHE / "active.txt"
    if saved.is_file():
        commit = saved.read_text().strip()
        if re.fullmatch("[0-9a-f]{40}", commit):
            try:
                ACTIVE = inspect_bundle(CACHE / (commit + ".zip"), commit)
            except Exception:
                pass
    thread = threading.Thread(target=poll, args=(token,), daemon=True)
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
