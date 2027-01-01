import importlib.util
from pathlib import Path
import tempfile
import unittest

from PIL import Image

SPEC = importlib.util.spec_from_file_location("media_audit", Path(__file__).with_name("audit-catalog-images.py"))
AUDIT = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(AUDIT)


def product(**changes):
    return dict({
        "id": "sgc123456abcdef",
        "source": "abo",
        "sourceId": "B000TEST01",
        "imageUrl": "https://m.media-amazon.com/images/I/71abc%2BdefL._AC_UL640_QL65_.jpg",
    }, **changes)


class AuditTests(unittest.TestCase):
    def test_documented_remote_hosts(self):
        self.assertEqual(AUDIT.product_record(product())["imageId"], "71abc+defL")
        self.assertEqual(AUDIT.product_record(product(
            source="dummyjson", sourceId="1",
            imageUrl="https://cdn.dummyjson.com/product-images/mobile-accessories/monopod/1.webp"
        ))["source"], "dummyjson")
        self.assertEqual(AUDIT.product_record(product(
            imageUrl="https://amazon-berkeley-objects.s3.amazonaws.com/images/small/7f/7f415c5a.jpg"
        ))["source"], "abo")

    def test_rejects_untrusted_remote_targets(self):
        urls = [
            "http://m.media-amazon.com/images/I/1.jpg",
            "https://localhost/images/I/1.jpg",
            "https://m.media-amazon.com.evil.example/images/I/1.jpg",
            "https://evil@m.media-amazon.com/images/I/1.jpg",
            "https://m.media-amazon.com:443/images/I/1.jpg",
            "https://m.media-amazon.com/images/I/%2e%2e/1.jpg",
            "https://m.media-amazon.com/images/I/1.jpg?secret=value",
            "https://cdn.dummyjson.com/product-images/a/b/1.webp",
            "https://amazon-berkeley-objects.s3.amazonaws.com/not-an-image",
        ]
        for url in urls:
            with self.subTest(url=url), self.assertRaises(ValueError):
                AUDIT.product_record(product(imageUrl=url))

    def test_rejects_path_like_id(self):
        with self.assertRaises(ValueError):
            AUDIT.product_record(product(id="../../bad"))

    def test_exact_pixels_even_if_file_bytes_differ(self):
        with tempfile.TemporaryDirectory() as folder:
            a, b = [Path(folder) / p for p in ("a.png", "b.png")]
            image = Image.new("RGB", (64, 64), "blue")
            image.save(a, compress_level=0)
            image.save(b, compress_level=9)
            x, y = AUDIT.image_evidence(a), AUDIT.image_evidence(b)
            self.assertNotEqual(x["sha256"], y["sha256"])
            self.assertEqual(x["pixelSha256"], y["pixelSha256"])

    def test_corrupt_and_tiny_images_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            p = Path(folder) / "image.png"
            p.write_bytes(b"<html>not an image</html>")
            with self.assertRaises(OSError):
                AUDIT.image_evidence(p)
            Image.new("RGB", (16, 16), "blue").save(p)
            with self.assertRaises(ValueError):
                AUDIT.image_evidence(p)

    def test_summary_does_not_count_unattempted(self):
        rows = [
            {"id": "1", "attempted": True, "result": "decoded", "sha256": "a", "pixelSha256": "p", "dHash": "d"},
            {"id": "2", "attempted": True, "result": "decoded", "sha256": "b", "pixelSha256": "p", "dHash": "d"},
            {"id": "3", "attempted": True, "result": "forbidden"},
            {"id": "4", "attempted": False, "result": "host_access_denied"},
        ]
        summary = AUDIT.summarize(rows)
        self.assertEqual(summary["products"], 4)
        self.assertEqual(summary["attempted"], 3)
        self.assertEqual(summary["decoded"], 2)
        self.assertFalse(summary["fileDuplicateGroups"])
        self.assertEqual(summary["pixelDuplicateGroups"], [["1", "2"]])

    def test_manifest_identity_changes_on_url_change_not_price(self):
        row = AUDIT.product_record(product())
        self.assertEqual(AUDIT.image_manifest_sha([row]), AUDIT.image_manifest_sha([dict(row, price=1000)]))
        self.assertNotEqual(AUDIT.image_manifest_sha([row]), AUDIT.image_manifest_sha([dict(row, url="https://new")]))


if __name__ == "__main__":
    unittest.main()
