import os
import unittest

os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "epermit_test")
os.environ.setdefault("JWT_SECRET", "test-only-secret-for-backend-unit-tests")

import server


class DocumentAccessTests(unittest.TestCase):
    def setUp(self):
        self.state = server._seed_state()
        self.users = {user["username"]: user for user in self.state["users"]}

    def test_vendor_admin_can_only_access_own_vendor_and_workers(self):
        vendor_admin = self.users["admin.vendor"]
        vendor, vendor_id = server._document_target(self.state, vendor_admin, "vendor", "v1")
        worker, worker_vendor_id = server._document_target(self.state, vendor_admin, "worker", "w1")

        self.assertEqual(vendor_id, "v1")
        self.assertEqual(worker_vendor_id, "v1")
        self.assertEqual(vendor["id"], "v1")
        self.assertEqual(worker["id"], "w1")
        with self.assertRaises(server.HTTPException) as error:
            server._document_target(self.state, vendor_admin, "vendor", "v3")
        self.assertEqual(error.exception.status_code, 403)

    def test_security_and_unassigned_sites_are_denied(self):
        with self.assertRaises(server.HTTPException) as error:
            server._document_access_query(self.users["security.gate"])
        self.assertEqual(error.exception.status_code, 403)

        supervisor = {**self.users["supervisor.area"], "siteIds": ["site-east"]}
        with self.assertRaises(server.HTTPException) as error:
            server._document_target(self.state, supervisor, "vendor", "v1")
        self.assertEqual(error.exception.status_code, 403)

    def test_invalid_or_missing_resource_is_rejected(self):
        with self.assertRaises(server.HTTPException) as error:
            server._document_target(self.state, self.users["admin.hse"], "permit", "p1")
        self.assertEqual(error.exception.status_code, 400)

        with self.assertRaises(server.HTTPException) as error:
            server._document_target(self.state, self.users["admin.hse"], "vendor", "missing")
        self.assertEqual(error.exception.status_code, 404)


if __name__ == "__main__":
    unittest.main()
