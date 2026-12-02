import tempfile
import unittest
from pathlib import Path

from document_store import LocalDocumentStore


class LocalDocumentStoreTests(unittest.TestCase):
    def test_saves_and_resolves_generated_file_key(self):
        with tempfile.TemporaryDirectory() as root:
            store = LocalDocumentStore(root)
            key = "a" * 32 + ".pdf"
            store.save(key, b"%PDF-1.7", "application/pdf")

            path = store.local_path(key)

            self.assertEqual(path.parent, Path(root).resolve())
            self.assertEqual(path.read_bytes(), b"%PDF-1.7")
            store.delete(key)
            self.assertFalse(path.exists())

    def test_rejects_untrusted_paths(self):
        with tempfile.TemporaryDirectory() as root:
            store = LocalDocumentStore(root)

            with self.assertRaises(ValueError):
                store.local_path("../outside.pdf")


if __name__ == "__main__":
    unittest.main()
