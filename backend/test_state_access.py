import asyncio
import copy
import os
import unittest

os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "epermit_test")
os.environ.setdefault("JWT_SECRET", "test-only-secret-for-backend-unit-tests")

import server


class BackendStateAccessTests(unittest.TestCase):
    def setUp(self):
        self.state = server._seed_state()

    def user(self, username):
        return next(item for item in self.state["users"] if item["username"] == username)

    def test_seeded_passwords_are_hashed_and_verified(self):
        user = self.user("admin.hse")
        self.assertNotEqual(user["password"], "hse123")
        self.assertTrue(server._verify_password("hse123", user["password"]))
        self.assertFalse(server._verify_password("incorrect", user["password"]))

    def test_totp_verification_and_mfa_secret_encryption(self):
        secret = "JBSWY3DPEHPK3PXP"
        timestamp = 1_700_000_000
        code = server._totp_code(secret, timestamp)

        self.assertTrue(server._verify_totp(secret, code, timestamp))
        self.assertEqual(server._matching_totp_counter(secret, code, timestamp), int(timestamp // 30))
        self.assertTrue(server._verify_totp(secret, server._totp_code(secret, timestamp + 30), timestamp))
        self.assertFalse(server._verify_totp(secret, "wrong", timestamp))
        encrypted = server._encrypt_mfa_secret(secret)
        self.assertNotIn(secret, encrypted)
        self.assertEqual(server._decrypt_mfa_secret(encrypted), secret)

    def test_sessions_and_initial_state_are_valid_for_each_role(self):
        for username in ("admin.hse", "supervisor.area", "admin.vendor", "security.gate"):
            with self.subTest(role=username):
                user = self.user(username)
                claims = server._decode_token(server._create_token(user))
                self.assertEqual(claims["sub"], user["id"])
                self.assertTrue(claims["sid"])
                self.assertNotIn("_sessionId", server._safe_user({**user, "_sessionId": claims["sid"]}))
                visible = server._visible_state(self.state, user)
                self.assertTrue(visible["ptw_vendors"])
                self.assertTrue(visible["ptw_permits"])
                saved = server._database_state(server._validate_state_update(self.state, visible, user))
                self.assertEqual(
                    saved["permits"],
                    self.state["permits"],
                )
                self.assertEqual(server._visible_state(saved, user)["ptw_permits"], visible["ptw_permits"])

    def test_vendor_admin_cannot_submit_for_another_vendor(self):
        user = self.user("admin.vendor")
        incoming = server._visible_state(self.state, user)
        forged = copy.deepcopy(self.state["permits"][0])
        forged.update({"id": "p-forged", "vendorId": "v3", "status": "pending_supervisor"})
        incoming["ptw_permits"].append(forged)

        with self.assertRaises(server.HTTPException) as error:
            server._validate_state_update(self.state, incoming, user)
        self.assertEqual(error.exception.status_code, 403)

    def test_site_membership_limits_state_and_rejects_cross_site_records(self):
        state = copy.deepcopy(self.state)
        state["sites"].append({
            "id": "site-east",
            "code": "EST",
            "name": "Pabrik Timur",
            "timezone": "Asia/Jakarta",
            "status": "active",
        })
        state["vendors"][2]["siteId"] = "site-east"
        state["workers"][4]["siteId"] = "site-east"
        state["workers"][5]["siteId"] = "site-east"
        state["permits"][3]["siteId"] = "site-east"
        east_user = {**self.user("supervisor.area"), "siteIds": ["site-east"]}

        visible = server._visible_state(state, east_user)
        self.assertEqual([site["id"] for site in visible["ptw_sites"]], ["site-east"])
        self.assertEqual({vendor["id"] for vendor in visible["ptw_vendors"]}, {"v3"})
        self.assertEqual({permit["id"] for permit in visible["ptw_permits"]}, {"p4"})
        visible["ptw_vendors"].append(copy.deepcopy(state["vendors"][0]))

        with self.assertRaises(server.HTTPException) as error:
            server._validate_state_update(state, visible, east_user)
        self.assertEqual(error.exception.status_code, 403)

    def test_hse_can_provision_site_and_assign_a_supervisor(self):
        state = copy.deepcopy(self.state)
        incoming = server._visible_state(state, self.user("admin.hse"))
        incoming["ptw_sites"].append({
            "id": "site-east",
            "code": "EST",
            "name": "Pabrik Timur",
            "timezone": "Asia/Jakarta",
            "status": "active",
        })
        incoming["ptw_users"] = [
            {**item, "siteIds": ["site-east"]} if item["id"] == "u2" else item
            for item in incoming["ptw_users"]
        ]
        incoming["ptw_vendors"].append({
            **copy.deepcopy(state["vendors"][2]),
            "id": "v-east",
            "siteId": "site-east",
            "name": "PT Vendor Site Timur",
        })

        updated = server._validate_state_update(state, incoming, self.user("admin.hse"))

        self.assertIn("site-east", {site["id"] for site in updated["ptw_sites"]})
        self.assertEqual(next(item for item in updated["ptw_users"] if item["id"] == "u2")["siteIds"], ["site-east"])
        self.assertEqual(next(item for item in updated["ptw_vendors"] if item["id"] == "v-east")["siteId"], "site-east")

    def test_permit_requires_valid_induction_medical_and_task_competency(self):
        permit = copy.deepcopy(next(item for item in self.state["permits"] if item["id"] == "p3"))
        vendor_by_id = {item["id"]: item for item in self.state["vendors"]}
        worker_by_id = {item["id"]: item for item in self.state["workers"]}
        self.assertEqual(server._permit_eligibility(permit, vendor_by_id, worker_by_id), [])

        worker_by_id["w2"]["medicalClearanceExpiry"] = server.datetime.now().date().isoformat()
        issues = server._permit_eligibility(permit, vendor_by_id, worker_by_id)
        self.assertTrue(any("Surat keterangan sehat" in issue for issue in issues))

        worker_by_id["w2"]["medicalClearanceExpiry"] = permit["workDate"]
        worker_by_id["w2"]["competencies"] = {}
        issues = server._permit_eligibility(permit, vendor_by_id, worker_by_id)
        self.assertTrue(any("Kompetensi ruang terbatas" in issue for issue in issues))

    def test_supervisor_cannot_change_permit_details_during_approval(self):
        old_permit = {
            "id": "p-test", "status": "pending_supervisor", "vendorId": "v1", "workerIds": ["w2"],
            "category": "general", "workDate": server._seed_state()["permits"][0]["workDate"],
            "startTime": "08:00", "endTime": "17:00",
            "apd": {"helm_safety": True, "sepatu_safety": True, "rompi": True, "kacamata": True},
            "location": "Area A", "description": "Pekerjaan awal", "regNumber": None, "gatePassId": None,
            "supervisorApproval": None, "hseApproval": None,
        }
        old_permit["workDate"] = server.datetime.now().date().isoformat()
        new_permit = copy.deepcopy(old_permit)
        new_permit.update({
            "status": "pending_hse",
            "description": "Deskripsi diubah saat menyetujui",
            "supervisorApproval": {"by": "Bambang", "at": "now", "status": "approved", "note": ""},
        })

        with self.assertRaises(server.HTTPException) as error:
            server._validate_approval_changes(
                [old_permit], [new_permit], "supervisor", self.state["vendors"], self.state["workers"], "Bambang"
            )
        self.assertEqual(error.exception.status_code, 403)

    def test_final_hse_approval_creates_gate_logs_in_server_state(self):
        permit = copy.deepcopy(next(item for item in self.state["permits"] if item["id"] == "p3"))
        permit.update({
            "status": "approved",
            "regNumber": "PTW/2026/12/0010",
            "gatePassId": "GP-0010",
            "hseApproval": {"by": "Ir. Siti Rahma, S.K3", "at": "now", "status": "approved", "note": ""},
        })
        approved = server._validate_approval_changes(
            self.state["permits"],
            [permit if item["id"] == "p3" else item for item in self.state["permits"]],
            "hse_admin",
            self.state["vendors"],
            self.state["workers"],
            "Ir. Siti Rahma, S.K3",
        )

        logs = server._ensure_gate_logs(self.state["gatelogs"], approved)

        self.assertIn(("p3", "w2"), {(item["permitId"], item["workerId"]) for item in logs})

    def test_audit_events_record_field_names_without_sensitive_values(self):
        updated = dict(self.state)
        updated["vendors"] = [dict(item) for item in self.state["vendors"]]
        updated["vendors"][0]["npwp"] = "SENSITIVE-NPWP-VALUE"
        updated["users"] = [dict(item) for item in self.state["users"]]
        updated["users"][0]["password"] = "SENSITIVE-PASSWORD-VALUE"
        new_user = dict(updated["users"][0])
        new_user["password"] = "REPLACEMENT-PASSWORD"
        updated["users"][0] = new_user
        snapshot = {snapshot_key: updated[domain_key] for snapshot_key, domain_key in server.STATE_KEYS.items()}

        events = server._build_audit_events(self.state, snapshot, self.user("admin.hse"), "request-1")

        self.assertEqual(len(events), 2)
        self.assertTrue(all(event["outcome"] == "committed" for event in events))
        self.assertTrue(all("password" not in event["changedFields"] for event in events))
        serialized = repr(events)
        self.assertNotIn("SENSITIVE-NPWP-VALUE", serialized)
        self.assertNotIn("SENSITIVE-PASSWORD-VALUE", serialized)
        self.assertNotIn("REPLACEMENT-PASSWORD", serialized)

    def test_audit_endpoint_rejects_non_hse_users(self):
        with self.assertRaises(server.HTTPException) as error:
            asyncio.run(server.get_audit_events(user=self.user("admin.vendor")))
        self.assertEqual(error.exception.status_code, 403)


if __name__ == "__main__":
    unittest.main()
