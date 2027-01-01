import importlib.util
import json
import os
from unittest.mock import patch
import tempfile
import threading
import urllib.error
import urllib.request
import unittest
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent

def load(name):
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), HERE / (name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

mobile = load("shopgrade_ios_preview")
export = load("export-frontend-preview")

class PreviewTests(unittest.TestCase):
    def test_routes(self):
        catalog = {"products": [
            {"slug": "shirt-" + str(i), "categoryPath": "fashion/men/tops"}
            for i in range(25)]}
        routes = export.routes(catalog)
        self.assertIn("/products/shirt-24", routes)
        self.assertIn("/products?category=men-tops&page=3", routes)
        self.assertIn("/products?category=fashion", routes)
        self.assertIn("/products?category=men", routes)

    def test_zip_and_http(self):
        with tempfile.TemporaryDirectory() as d:
            file = Path(d) / "bundle.zip"
            sha = "a" * 40
            page = "pages/" + "b" * 64 + ".html"
            with zipfile.ZipFile(file, "w") as z:
                z.writestr("manifest.json", json.dumps({"schema":1,"commit":sha,"routes":{"/":page},"api":{}}))
                z.writestr(page,"<!doctype html><html><head></head><body>Real UI fixture</body></html>")
            mobile.ACTIVE = mobile.inspect_bundle(file, sha)
            server = mobile.http.server.ThreadingHTTPServer(("127.0.0.1", 0), mobile.Handler)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            base = "http://127.0.0.1:" + str(server.server_address[1])
            try:
                page_html = urllib.request.urlopen(base).read().decode()
                self.assertIn("Real UI fixture", page_html)
                self.assertIn("data-shopgrade-preview", page_html)
                self.assertIn("setInterval(check,10000)", page_html)
                self.assertEqual(json.loads(urllib.request.urlopen(base + "/__preview/version").read())["commit"], sha)
                with self.assertRaises(urllib.error.HTTPError) as e:
                    urllib.request.urlopen(urllib.request.Request(base+"/api/checkout", data=b"{}"))
                self.assertEqual(e.exception.code, 503)
                with self.assertRaises(urllib.error.HTTPError):
                    urllib.request.urlopen(base+"/products/not-captured")
            finally:
                server.shutdown()
                server.server_close()
                mobile.ACTIVE[0].close()
                mobile.ACTIVE = None

    def test_public_git_ref_and_ios_cache(self):
        def pkt(value):
            return f"{len(value)+4:04x}".encode()+value
        sha = b"c"*40
        data = pkt(b"# service=git-upload-pack\n")+b"0000"+pkt(sha+b" refs/heads/main\n")+b"0000"
        self.assertEqual(mobile.parse_main_ref(data), sha.decode())
        with tempfile.TemporaryDirectory() as directory:
            with patch.dict(os.environ, {"HOME": "/", "TMPDIR": directory}):
                cache = mobile.writable_cache()
                self.assertEqual(cache.parent, Path(directory))
                self.assertTrue(cache.is_dir())

    def test_wrong_commit_and_traversal(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "bad.zip"
            with zipfile.ZipFile(path,"w") as z:
                z.writestr("../outside","bad")
            with self.assertRaises(ValueError):
                mobile.inspect_bundle(path)

if __name__ == "__main__":
    unittest.main()
