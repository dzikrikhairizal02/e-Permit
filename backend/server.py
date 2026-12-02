import asyncio
import base64
from contextlib import suppress
from fastapi import FastAPI, APIRouter, Query, HTTPException, Depends, Header, UploadFile, File, Form
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from starlette.concurrency import run_in_threadpool
from starlette.responses import FileResponse
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import ASCENDING, DESCENDING, IndexModel
from pymongo.errors import DuplicateKeyError, PyMongoError
from document_store import DocumentStorageError, create_document_store
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field, ConfigDict
from typing import Any, List
import uuid
import hashlib
import hmac
import json
import secrets
import re
import struct
from urllib.parse import quote
from datetime import datetime, timezone, timedelta
from cryptography.hazmat.primitives.ciphers.aead import AESGCM


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url, serverSelectionTimeoutMS=5000)
db = client[os.environ['DB_NAME']]
document_store = create_document_store()
JWT_SECRET = os.environ.get("JWT_SECRET", "")
if len(JWT_SECRET.encode()) < 32 or JWT_SECRET == "replace-with-a-long-random-secret":
    raise RuntimeError("JWT_SECRET must be at least 32 bytes and must not use the example placeholder.")
MFA_ENCRYPTION_SECRET = os.environ.get("MFA_ENCRYPTION_KEY", "")
if MFA_ENCRYPTION_SECRET and len(MFA_ENCRYPTION_SECRET.encode()) < 32:
    raise RuntimeError("MFA_ENCRYPTION_KEY must be at least 32 bytes when configured.")

# One entry per collection: every field a route filters, sorts or dedupes on. Add the index in the same edit as the query.
INDEXES: dict[str, list[IndexModel]] = {
    "status_checks": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("timestamp", DESCENDING)], name="timestamp_desc"),
    ],
    "ptw_audit_events": [
        IndexModel([("occurredAt", DESCENDING)], name="occurred_at_desc"),
        IndexModel([("requestId", ASCENDING)], name="request_id"),
        IndexModel([("actorId", ASCENDING), ("occurredAt", DESCENDING)], name="actor_time"),
        IndexModel([("siteId", ASCENDING), ("occurredAt", DESCENDING)], name="site_time"),
    ],
    "ptw_sessions": [
        IndexModel([("sessionId", ASCENDING)], name="session_id", unique=True),
        IndexModel([("userId", ASCENDING), ("expiresAt", DESCENDING)], name="user_expiry"),
        IndexModel([("expiresAt", ASCENDING)], name="expires_at_ttl", expireAfterSeconds=0),
    ],
    "ptw_mfa_credentials": [
        IndexModel([("userId", ASCENDING)], name="user_id", unique=True),
    ],
    "ptw_mfa_challenges": [
        IndexModel([("challengeId", ASCENDING)], name="challenge_id", unique=True),
        IndexModel([("expiresAt", ASCENDING)], name="expires_at_ttl", expireAfterSeconds=0),
    ],
    "ptw_mfa_failures": [
        IndexModel([("userId", ASCENDING), ("attemptedAt", DESCENDING)], name="user_attempts"),
        IndexModel([("attemptedAt", ASCENDING)], name="attempted_at_ttl", expireAfterSeconds=86400),
    ],
    "ptw_documents": [
        IndexModel(
            [("resourceType", ASCENDING), ("resourceId", ASCENDING), ("category", ASCENDING), ("version", ASCENDING)],
            name="resource_category_version",
            unique=True,
        ),
        IndexModel([("siteId", ASCENDING), ("uploadedAt", DESCENDING)], name="site_uploaded"),
        IndexModel([("vendorId", ASCENDING), ("uploadedAt", DESCENDING)], name="vendor_uploaded"),
    ],
}


async def ensure_indexes() -> None:
    for collection, models in INDEXES.items():
        for model in models:  # one at a time so a bad spec skips only itself
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:  # never block boot on an index; the log line names what to fix
                logging.getLogger(__name__).error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)

# Create the main app without a prefix
app = FastAPI()

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")


# Define Models
class StatusCheck(BaseModel):
    model_config = ConfigDict(extra="ignore")  # Ignore MongoDB's _id field
    
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    client_name: str
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class StatusCheckCreate(BaseModel):
    client_name: str


class LoginRequest(BaseModel):
    username: str
    password: str


class MfaCodeRequest(BaseModel):
    code: str


class StateUpdate(BaseModel):
    state: dict[str, Any]
    revision: int


STATE_KEYS = {
    "ptw_sites": "sites",
    "ptw_users": "users",
    "ptw_vendors": "vendors",
    "ptw_workers": "workers",
    "ptw_permits": "permits",
    "ptw_gatelogs": "gatelogs",
    "ptw_settings": "settings",
}
DEMO_PASSWORDS = {
    "admin.hse": "hse123",
    "supervisor.area": "spv123",
    "admin.vendor": "vendor123",
    "security.gate": "gate123",
}


def _b64(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).decode().rstrip("=")


def _password_hash(password: str, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(16)
    derived = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 310_000)
    return f"pbkdf2_sha256${_b64(salt)}${_b64(derived)}"


def _verify_password(password: str, encoded: str) -> bool:
    try:
        algorithm, salt, expected = encoded.split("$")
        if algorithm != "pbkdf2_sha256":
            return False
        actual = _b64(hashlib.pbkdf2_hmac("sha256", password.encode(), base64.urlsafe_b64decode(salt + "==="), 310_000))
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False


def _mfa_encryption_key() -> bytes:
    if MFA_ENCRYPTION_SECRET:
        return hashlib.sha256(MFA_ENCRYPTION_SECRET.encode()).digest()
    return hmac.new(JWT_SECRET.encode(), b"epermit-mfa-encryption-v1", hashlib.sha256).digest()


def _encrypt_mfa_secret(secret: str) -> str:
    nonce = secrets.token_bytes(12)
    encrypted = AESGCM(_mfa_encryption_key()).encrypt(nonce, secret.encode(), b"epermit-mfa-v1")
    return _b64(nonce + encrypted)


def _decrypt_mfa_secret(encrypted: str) -> str:
    raw = base64.urlsafe_b64decode(encrypted + "===")
    return AESGCM(_mfa_encryption_key()).decrypt(raw[:12], raw[12:], b"epermit-mfa-v1").decode()


def _new_totp_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode().rstrip("=")


def _totp_code(secret: str, timestamp: float | None = None) -> str:
    counter = int((timestamp if timestamp is not None else datetime.now(timezone.utc).timestamp()) // 30)
    key = base64.b32decode(secret + "=" * (-len(secret) % 8))
    digest = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    value = struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF
    return f"{value % 1_000_000:06d}"


def _matching_totp_counter(secret: str, code: str, timestamp: float | None = None) -> int | None:
    if not re.fullmatch(r"\d{6}", code or ""):
        return None
    now = timestamp if timestamp is not None else datetime.now(timezone.utc).timestamp()
    counter = int(now // 30)
    matches = [
        candidate
        for candidate in (counter - 1, counter, counter + 1)
        if hmac.compare_digest(_totp_code(secret, candidate * 30), code)
    ]
    return max(matches) if matches else None


def _verify_totp(secret: str, code: str, timestamp: float | None = None) -> bool:
    return _matching_totp_counter(secret, code, timestamp) is not None


def _recovery_code_hash(code: str) -> str:
    return hashlib.sha256(code.strip().upper().encode()).hexdigest()


def _create_token(user: dict[str, Any], session_id: str | None = None) -> str:
    now = datetime.now(timezone.utc)
    header = _b64(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
    payload = _b64(json.dumps({
        "sub": user["id"],
        "sid": session_id or str(uuid.uuid4()),
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(hours=12)).timestamp()),
    }, separators=(",", ":")).encode())
    signing_input = f"{header}.{payload}".encode()
    signature = _b64(hmac.new(JWT_SECRET.encode(), signing_input, hashlib.sha256).digest())
    return f"{header}.{payload}.{signature}"


def _decode_token(token: str) -> dict[str, Any]:
    try:
        header, payload, signature = token.split(".")
        signing_input = f"{header}.{payload}".encode()
        expected = _b64(hmac.new(JWT_SECRET.encode(), signing_input, hashlib.sha256).digest())
        if not hmac.compare_digest(signature, expected):
            raise ValueError("Invalid token signature")
        claims = json.loads(base64.urlsafe_b64decode(payload + "==="))
        if claims["exp"] <= datetime.now(timezone.utc).timestamp():
            raise ValueError("Expired token")
        return claims
    except (ValueError, KeyError, json.JSONDecodeError):
        raise HTTPException(status_code=401, detail="Sesi tidak valid atau kedaluwarsa.")


def _safe_user(user: dict[str, Any]) -> dict[str, Any]:
    sensitive = {"password", "mfaSecretEncrypted", "recoveryCodeHashes"}
    return {key: value for key, value in user.items() if key not in sensitive and not key.startswith("_")}


def _seed_state() -> dict[str, Any]:
    today = datetime.now().date()
    date = lambda offset: (today + timedelta(days=offset)).isoformat()
    users = [
        {"id": "u1", "username": "admin.hse", "password": _password_hash(DEMO_PASSWORDS["admin.hse"]), "name": "Ir. Siti Rahma, S.K3", "role": "hse_admin", "jabatan": "Admin HSE (K3)", "siteIds": ["site-cilegon"]},
        {"id": "u2", "username": "supervisor.area", "password": _password_hash(DEMO_PASSWORDS["supervisor.area"]), "name": "Bambang Setiawan", "role": "supervisor", "jabatan": "Supervisor Area Produksi", "siteIds": ["site-cilegon"]},
        {"id": "u3", "username": "admin.vendor", "password": _password_hash(DEMO_PASSWORDS["admin.vendor"]), "name": "Dewi Lestari", "role": "vendor_admin", "jabatan": "Admin Vendor", "vendorId": "v1", "siteIds": ["site-cilegon"]},
        {"id": "u4", "username": "security.gate", "password": _password_hash(DEMO_PASSWORDS["security.gate"]), "name": "Joko Prabowo", "role": "security", "jabatan": "Petugas Sekuriti Gerbang", "siteIds": ["site-cilegon"]},
    ]
    vendors = [
        {"id": "v1", "siteId": "site-cilegon", "name": "PT Cipta Baja Konstruksi", "bidang": "Konstruksi Baja & Fabrikasi", "npwp": "01.234.567.8-123.000", "picName": "Rudi Hartono", "picPhone": "0812-3456-7801", "bpjsNumber": "BPJS-TK-10029384", "bpjsExpiry": date(180), "k3CertNumber": "K3-SMK3-2024-0112", "k3CertExpiry": date(180), "status": "Terverifikasi"},
        {"id": "v2", "siteId": "site-cilegon", "name": "PT Mitra Las Utama", "bidang": "Jasa Pengelasan & Perpipaan", "npwp": "02.345.678.9-123.000", "picName": "Yusuf Arifin", "picPhone": "0812-3456-7802", "bpjsNumber": "BPJS-TK-10029412", "bpjsExpiry": date(-10), "k3CertNumber": "K3-SMK3-2023-0088", "k3CertExpiry": date(200), "status": "Ditangguhkan"},
        {"id": "v3", "siteId": "site-cilegon", "name": "CV Listrik Jaya Teknik", "bidang": "Instalasi & Pemeliharaan Listrik Industri", "npwp": "03.456.789.0-123.000", "picName": "Agus Setiadi", "picPhone": "0812-3456-7803", "bpjsNumber": "BPJS-TK-10029477", "bpjsExpiry": date(90), "k3CertNumber": "K3-SMK3-2024-0203", "k3CertExpiry": date(300), "status": "Terverifikasi"},
        {"id": "v4", "siteId": "site-cilegon", "name": "PT Scaffolding Nusantara", "bidang": "Jasa Ketinggian & Perancah", "npwp": "04.567.890.1-123.000", "picName": "Teguh Iman", "picPhone": "0812-3456-7804", "bpjsNumber": "BPJS-TK-10029501", "bpjsExpiry": date(5), "k3CertNumber": "K3-SMK3-2022-0045", "k3CertExpiry": date(-30), "status": "Ditangguhkan"},
    ]
    workers = [
        {"id": "w1", "siteId": "site-cilegon", "vendorId": "v1", "name": "Ahmad Fauzi", "nik": "3201010101990001", "posisi": "Juru Las Kelas 2", "sioNumber": "SIO-LAS-2021-0456", "sioExpiry": date(180)},
        {"id": "w2", "siteId": "site-cilegon", "vendorId": "v1", "name": "Budi Santoso", "nik": "3201010203990002", "posisi": "Rigger", "sioNumber": "SIO-RIG-2022-0789", "sioExpiry": date(180)},
        {"id": "w3", "siteId": "site-cilegon", "vendorId": "v2", "name": "Dedi Kurniawan", "nik": "3201010304990003", "posisi": "Juru Las Kelas 1", "sioNumber": "SIO-LAS-2020-0234", "sioExpiry": date(200)},
        {"id": "w4", "siteId": "site-cilegon", "vendorId": "v2", "name": "Eko Prasetyo", "nik": "3201010405990004", "posisi": "Welder", "sioNumber": "SIO-LAS-2019-0177", "sioExpiry": date(-5)},
        {"id": "w5", "siteId": "site-cilegon", "vendorId": "v3", "name": "Fajar Nugroho", "nik": "3201010506990005", "posisi": "Teknisi Listrik Industri", "sioNumber": "SIO-LIS-2023-0321", "sioExpiry": date(300)},
        {"id": "w6", "siteId": "site-cilegon", "vendorId": "v3", "name": "Gilang Ramadhan", "nik": "3201010607990006", "posisi": "AK3 Umum Listrik", "sioNumber": "SIO-LIS-2023-0345", "sioExpiry": date(250)},
        {"id": "w7", "siteId": "site-cilegon", "vendorId": "v4", "name": "Hendra Wijaya", "nik": "3201010708990007", "posisi": "Teknisi Ketinggian (TKBT 1)", "sioNumber": "SIO-TKBT-2021-0567", "sioExpiry": date(-10)},
        {"id": "w8", "siteId": "site-cilegon", "vendorId": "v4", "name": "Irfan Maulana", "nik": "3201010809990008", "posisi": "Scaffolder", "sioNumber": "SIO-SCF-2022-0678", "sioExpiry": date(60)},
    ]
    competency_for_worker = {
        "w1": "hot_work",
        "w2": "confined_space",
        "w3": "hot_work",
        "w4": "hot_work",
        "w5": "electrical",
        "w6": "electrical",
        "w7": "height",
        "w8": "height",
    }
    for worker in workers:
        worker["inductionExpiry"] = date(180)
        worker["medicalClearanceExpiry"] = date(180)
        category = competency_for_worker.get(worker["id"])
        worker["competencies"] = {
            category: {"number": f"K3-{category.upper()}-{worker['id'].upper()}", "expiry": date(180)}
        } if category else {}
    base = {"helm_safety": True, "sepatu_safety": True, "rompi": True, "kacamata": True}
    now = datetime.now(timezone.utc).isoformat()
    ym = today.strftime("%Y/%m")

    def permit(pid: str, category: str, vendor: str, worker: str, status: str, work_offset: int, apd: dict[str, bool], reg: str | None = None, gate: str | None = None, supervisor: dict[str, Any] | None = None, hse: dict[str, Any] | None = None) -> dict[str, Any]:
        return {
            "id": pid, "siteId": "site-cilegon", "regNumber": reg, "category": category, "vendorId": vendor, "workerIds": [worker],
            "location": "Workshop Fabrikasi Blok B", "description": "Pekerjaan pemeliharaan fasilitas industri sesuai prosedur K3.",
            "workDate": date(work_offset), "startTime": "08:00", "endTime": "17:00", "apd": {**base, **apd},
            "submittedBy": "Dewi Lestari", "submittedByRole": "vendor_admin", "submittedAt": now, "status": status,
            "supervisorApproval": supervisor, "hseApproval": hse, "gatePassId": gate,
        }

    approved_apd = {"apar": True, "fire_watch": True, "tirai_las": True, "sarung_tangan_las": True}
    permits = [
        permit("p1", "hot_work", "v1", "w1", "approved", 0, approved_apd, f"PTW/{ym}/0001", "GP-0001", {"by": "Bambang Setiawan", "at": now, "status": "approved", "note": ""}, {"by": "Ir. Siti Rahma, S.K3", "at": now, "status": "approved", "note": ""}),
        permit("p2", "height", "v4", "w8", "pending_supervisor", 1, {"body_harness": True, "barikade": True, "lifeline": True, "inspeksi_tangga": True}),
        permit("p3", "confined_space", "v1", "w2", "pending_hse", 2, {"gas_test": True, "standby_rescue": True, "ventilasi": True, "izin_masuk": True}, supervisor={"by": "Bambang Setiawan", "at": now, "status": "approved", "note": ""}),
        permit("p4", "electrical", "v3", "w6", "rejected_supervisor", 1, {"loto": True, "sarung_tangan_isolasi": False, "voltage_tester": True, "isolasi_sumber": True}, supervisor={"by": "Bambang Setiawan", "at": now, "status": "rejected", "note": "Sarung tangan isolasi belum tersedia."}),
        permit("p5", "general", "v2", "w3", "approved", 0, {}, f"PTW/{ym}/0002", "GP-0002", {"by": "Bambang Setiawan", "at": now, "status": "approved", "note": ""}, {"by": "Ir. Siti Rahma, S.K3", "at": now, "status": "approved", "note": ""}),
        permit("p6", "hot_work", "v2", "w4", "rejected_hse", -1, approved_apd, supervisor={"by": "Bambang Setiawan", "at": now, "status": "approved", "note": ""}, hse={"by": "Ir. Siti Rahma, S.K3", "at": now, "status": "rejected", "note": "Sertifikat SIO pekerja telah kedaluwarsa."}),
    ]
    gate_logs = [
        {"id": "gl1", "siteId": "site-cilegon", "permitId": "p1", "workerId": "w1", "checkInAt": datetime.now().replace(hour=7, minute=42).astimezone().isoformat(), "checkOutAt": None, "officerIn": "Joko Prabowo", "officerOut": None},
        {"id": "gl2", "siteId": "site-cilegon", "permitId": "p5", "workerId": "w3", "checkInAt": datetime.now().replace(hour=8, minute=15).astimezone().isoformat(), "checkOutAt": None, "officerIn": "Joko Prabowo", "officerOut": None},
    ]
    return {
        "sites": [{"id": "site-cilegon", "code": "CLG", "name": "Pabrik Cilegon", "timezone": "Asia/Jakarta", "status": "active"}],
        "users": users, "vendors": vendors, "workers": workers, "permits": permits, "gatelogs": gate_logs,
        "settings": {"companyName": "PT Krakatau Industri Perkasa", "companyAddress": "Kawasan Industri Krakatau, Jl. Industri Raya No. 1, Cilegon, Banten 42435", "companyPhone": "(0254) 123-456", "letterheadSubtitle": "Sistem Manajemen K3 - e-Permit to Work & Gate Pass"},
    }


async def _get_state() -> dict[str, Any]:
    record = await db.ptw_state.find_one({"_id": "primary"}, {"_id": 0})
    if not record:
        state = _seed_state()
        await db.ptw_state.update_one(
            {"_id": "primary"}, {"$setOnInsert": {"_revision": 1, **state}}, upsert=True
        )
        record = await db.ptw_state.find_one({"_id": "primary"}, {"_id": 0})
    if not record:
        raise HTTPException(status_code=503, detail="Data sistem belum dapat dimuat.")

    changed = False
    sites = record.get("sites") or [
        {"id": "site-cilegon", "code": "CLG", "name": "Pabrik Cilegon", "timezone": "Asia/Jakarta", "status": "active"}
    ]
    site_ids = {site.get("id") for site in sites}
    default_site_id = sites[0]["id"]
    vendors = record.get("vendors", [])
    vendor_by_id = {vendor["id"]: vendor for vendor in vendors}
    permits = record.get("permits", [])
    permit_by_id = {permit["id"]: permit for permit in permits}
    migrations = {
        "vendors": lambda row: default_site_id,
        "workers": lambda row: vendor_by_id.get(row.get("vendorId"), {}).get("siteId", default_site_id),
        "permits": lambda row: vendor_by_id.get(row.get("vendorId"), {}).get("siteId", default_site_id),
        "gatelogs": lambda row: permit_by_id.get(row.get("permitId"), {}).get("siteId", default_site_id),
    }
    if not record.get("sites"):
        record["sites"] = sites
        changed = True
    for collection, resolve_site in migrations.items():
        rows = record.get(collection, [])
        normalized = []
        for item in rows:
            row = dict(item)
            if not row.get("siteId") or row["siteId"] not in site_ids:
                row["siteId"] = resolve_site(row)
                changed = True
            normalized.append(row)
        if normalized != rows:
            record[collection] = normalized
    site_ids_by_vendor = {
        vendor["id"]: vendor.get("siteId", default_site_id)
        for vendor in record.get("vendors", [])
    }
    users = []
    for item in record.get("users", []):
        row = dict(item)
        if row.get("role") == "hse_admin":
            memberships = sorted(site_ids)
        elif row.get("role") == "vendor_admin":
            vendor_site = site_ids_by_vendor.get(row.get("vendorId"), default_site_id)
            memberships = [vendor_site]
        else:
            memberships = row.get("siteIds") or [default_site_id]
            memberships = sorted(set(memberships) & site_ids) or [default_site_id]
        if row.get("siteIds") != memberships:
            row["siteIds"] = memberships
            changed = True
        users.append(row)
    if users != record.get("users", []):
        record["users"] = users
    revision = record.get("_revision")
    if revision is None:
        changed = True
    if changed:
        next_revision = (revision or 0) + 1
        fields = {key: value for key, value in record.items() if key != "_id"}
        fields["_revision"] = next_revision
        revision_query = {"_revision": revision} if revision is not None else {"_revision": {"$exists": False}}
        result = await db.ptw_state.update_one(
            {"_id": "primary", **revision_query},
            {"$set": fields},
        )
        if result.matched_count != 1:
            return await _get_state()
        record["_revision"] = next_revision
    return record


async def _current_user(authorization: str | None = Header(default=None)) -> dict[str, Any]:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Silakan masuk untuk melanjutkan.")
    claims = _decode_token(authorization[7:])
    session = await db.ptw_sessions.find_one({
        "sessionId": claims.get("sid"),
        "userId": claims["sub"],
        "revokedAt": None,
        "expiresAt": {"$gt": datetime.now(timezone.utc)},
    })
    if not session:
        raise HTTPException(status_code=401, detail="Sesi telah dicabut atau kedaluwarsa. Silakan masuk kembali.")
    state = await _get_state()
    user = next((item for item in state["users"] if item["id"] == claims["sub"]), None)
    if not user:
        raise HTTPException(status_code=401, detail="Akun tidak lagi aktif.")
    return {**user, "_sessionId": claims["sid"]}


async def _create_mfa_challenge(user: dict[str, Any], purpose: str) -> str:
    now = datetime.now(timezone.utc)
    try:
        recent_failures = await db.ptw_mfa_failures.count_documents({
            "userId": user["id"],
            "attemptedAt": {"$gt": now - timedelta(minutes=15)},
        })
    except PyMongoError as exc:
        logger.exception("Could not check MFA rate limit for user_id=%s", user["id"])
        raise HTTPException(status_code=503, detail="Batas percobaan MFA tidak dapat diperiksa.") from exc
    if recent_failures >= 5:
        raise HTTPException(status_code=429, detail="Terlalu banyak percobaan MFA gagal. Coba kembali setelah 15 menit.")
    challenge_id = str(uuid.uuid4())
    expires_at = now + timedelta(minutes=10)
    header = _b64(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
    payload = _b64(json.dumps({
        "sub": user["id"],
        "jti": challenge_id,
        "purpose": purpose,
        "iat": int(now.timestamp()),
        "exp": int(expires_at.timestamp()),
    }, separators=(",", ":")).encode())
    signing_input = f"{header}.{payload}".encode()
    signature = _b64(hmac.new(JWT_SECRET.encode(), signing_input, hashlib.sha256).digest())
    try:
        await db.ptw_mfa_challenges.insert_one({
            "challengeId": challenge_id,
            "userId": user["id"],
            "purpose": purpose,
            "attempts": 0,
            "createdAt": now,
            "expiresAt": expires_at,
        })
    except PyMongoError as exc:
        logger.exception("Could not create MFA challenge for user_id=%s", user["id"])
        raise HTTPException(status_code=503, detail="Tantangan autentikasi tidak dapat dibuat saat ini.") from exc
    return f"{header}.{payload}.{signature}"


async def _get_mfa_challenge(authorization: str | None, purpose: str) -> tuple[dict[str, Any], dict[str, Any]]:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Autentikasi dua langkah diperlukan.")
    claims = _decode_token(authorization[7:])
    if claims.get("purpose") != purpose or not claims.get("jti"):
        raise HTTPException(status_code=401, detail="Tantangan autentikasi tidak valid.")
    challenge = await db.ptw_mfa_challenges.find_one({
        "challengeId": claims["jti"],
        "userId": claims["sub"],
        "purpose": purpose,
        "attempts": {"$lt": 5},
        "expiresAt": {"$gt": datetime.now(timezone.utc)},
    })
    if not challenge:
        raise HTTPException(status_code=401, detail="Tantangan autentikasi telah kedaluwarsa atau mencapai batas percobaan.")
    state = await _get_state()
    user = next((item for item in state["users"] if item["id"] == claims["sub"]), None)
    if not user:
        raise HTTPException(status_code=401, detail="Akun tidak lagi aktif.")
    return challenge, user


async def _record_mfa_failure(challenge: dict[str, Any]) -> None:
    now = datetime.now(timezone.utc)
    try:
        await db.ptw_mfa_challenges.update_one(
            {"challengeId": challenge["challengeId"], "attempts": {"$lt": 5}},
            {"$inc": {"attempts": 1}},
        )
        await db.ptw_mfa_failures.insert_one({
            "userId": challenge["userId"],
            "attemptedAt": now,
        })
        recent_failures = await db.ptw_mfa_failures.count_documents({
            "userId": challenge["userId"],
            "attemptedAt": {"$gt": now - timedelta(minutes=15)},
        })
        if recent_failures >= 5:
            await db.ptw_mfa_challenges.update_many(
                {"userId": challenge["userId"]},
                {"$set": {"attempts": 5}},
            )
    except PyMongoError as exc:
        logger.exception("Could not record MFA failure for user_id=%s", challenge["userId"])
        raise HTTPException(status_code=503, detail="Percobaan MFA tidak dapat dicatat. Silakan coba kembali.") from exc
    if recent_failures >= 5:
        raise HTTPException(status_code=429, detail="Terlalu banyak percobaan MFA gagal. Coba kembali setelah 15 menit.")
    raise HTTPException(status_code=401, detail="Kode autentikasi tidak valid.")


async def _consume_mfa_challenge(challenge: dict[str, Any]) -> None:
    result = await db.ptw_mfa_challenges.delete_one({
        "challengeId": challenge["challengeId"],
        "attempts": {"$lt": 5},
        "expiresAt": {"$gt": datetime.now(timezone.utc)},
    })
    if result.deleted_count != 1:
        raise HTTPException(status_code=401, detail="Tantangan autentikasi sudah digunakan atau kedaluwarsa.")


async def _create_authenticated_session(user: dict[str, Any]) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    session_id = str(uuid.uuid4())
    expires_at = now + timedelta(hours=12)
    try:
        await db.ptw_sessions.insert_one({
            "sessionId": session_id,
            "userId": user["id"],
            "createdAt": now,
            "expiresAt": expires_at,
            "revokedAt": None,
        })
    except PyMongoError as exc:
        logger.exception("Could not create authenticated session for user_id=%s", user["id"])
        raise HTTPException(status_code=503, detail="Sesi tidak dapat dibuat saat ini. Silakan coba kembali.") from exc
    return {
        "access_token": _create_token(user, session_id),
        "token_type": "bearer",
        "expires_at": expires_at.isoformat(),
        "user": _safe_user(user),
    }


def _visible_state(state: dict[str, Any], user: dict[str, Any]) -> dict[str, Any]:
    visible = {key: value for key, value in state.items()}
    if user["role"] == "hse_admin":
        accessible_site_ids = {site["id"] for site in state["sites"]}
    else:
        accessible_site_ids = set(user.get("siteIds", []))
    visible["sites"] = [
        item for item in state["sites"] if item.get("id") in accessible_site_ids
    ]
    for resource in ("vendors", "workers", "permits", "gatelogs"):
        visible[resource] = [
            item for item in state[resource] if item.get("siteId") in accessible_site_ids
        ]
    if user["role"] == "vendor_admin":
        visible["vendors"] = [item for item in state["vendors"] if item["id"] == user.get("vendorId")]
        visible["workers"] = [item for item in visible["workers"] if item["vendorId"] == user.get("vendorId")]
        visible["permits"] = [item for item in visible["permits"] if item["vendorId"] == user.get("vendorId")]
        permit_ids = {item["id"] for item in visible["permits"]}
        visible["gatelogs"] = [item for item in visible["gatelogs"] if item["permitId"] in permit_ids]
    elif user["role"] == "security":
        visible["permits"] = [item for item in visible["permits"] if item["status"] == "approved"]
        permit_ids = {item["id"] for item in visible["permits"]}
        visible["gatelogs"] = [item for item in visible["gatelogs"] if item["permitId"] in permit_ids]
        worker_ids = {worker_id for item in visible["permits"] for worker_id in item["workerIds"]}
        visible["workers"] = [item for item in visible["workers"] if item["id"] in worker_ids]
        vendor_ids = {item["vendorId"] for item in visible["permits"]}
        visible["vendors"] = [item for item in visible["vendors"] if item["id"] in vendor_ids]
    if user["role"] != "hse_admin":
        visible["users"] = []
    else:
        visible["users"] = [_safe_user(item) for item in state["users"]]
    return {**{key: visible.get(value, []) for key, value in STATE_KEYS.items()}, "revision": state.get("_revision", 1)}


def _database_state(snapshot: dict[str, Any]) -> dict[str, Any]:
    return {STATE_KEYS[key]: snapshot[key] for key in STATE_KEYS}


def _merge_site_scoped_snapshot(
    current: dict[str, Any],
    incoming: dict[str, Any],
    user: dict[str, Any],
) -> dict[str, Any]:
    if user["role"] == "hse_admin":
        return incoming

    accessible_site_ids = set(user.get("siteIds", []))
    current_sites = {site["id"]: site for site in current["sites"]}
    vendors = {item["id"]: item for item in current["vendors"]}
    permits = {item["id"]: item for item in current["permits"]}
    scoped = dict(incoming)
    scoped["ptw_sites"] = current["sites"]
    scoped["ptw_users"] = current["users"]
    scoped["ptw_vendors"] = current["vendors"]
    scoped["ptw_settings"] = current["settings"]

    for state_key, resource in (
        ("ptw_vendors", "vendors"),
        ("ptw_workers", "workers"),
        ("ptw_permits", "permits"),
        ("ptw_gatelogs", "gatelogs"),
    ):
        existing_rows = current[resource]
        existing_by_id = {item["id"]: item for item in existing_rows}
        submitted_rows = []
        seen_ids = set()
        for item in incoming[state_key]:
            if not isinstance(item, dict) or not item.get("id"):
                raise HTTPException(status_code=400, detail=f"Data {resource} tidak valid.")
            row = dict(item)
            existing = existing_by_id.get(row["id"])
            if existing:
                if existing.get("siteId") not in accessible_site_ids:
                    raise HTTPException(status_code=403, detail="Akses lintas site tidak diizinkan.")
                if row.get("siteId", existing.get("siteId")) != existing.get("siteId"):
                    raise HTTPException(status_code=403, detail="Site data yang sudah tercatat tidak dapat diubah.")
                row["siteId"] = existing["siteId"]
            else:
                related_site = None
                if resource == "workers":
                    related_site = vendors.get(row.get("vendorId"), {}).get("siteId")
                elif resource == "permits":
                    related_site = vendors.get(row.get("vendorId"), {}).get("siteId")
                elif resource == "gatelogs":
                    related_site = permits.get(row.get("permitId"), {}).get("siteId")
                site_id = row.get("siteId") or related_site
                if site_id is None and len(accessible_site_ids) == 1:
                    site_id = next(iter(accessible_site_ids))
                if site_id not in accessible_site_ids:
                    raise HTTPException(status_code=403, detail="Site tidak ditugaskan kepada akun ini.")
                row["siteId"] = site_id
                if related_site and related_site != site_id:
                    raise HTTPException(status_code=400, detail="Data terkait harus berada pada site yang sama.")
            if row["id"] in seen_ids:
                raise HTTPException(status_code=400, detail=f"ID {resource} duplikat.")
            seen_ids.add(row["id"])
            submitted_rows.append(row)

        inaccessible = [
            item for item in existing_rows
            if item.get("siteId") not in accessible_site_ids
        ]
        scoped[state_key] = inaccessible + submitted_rows
    return scoped


def _require_unique_ids(rows: list[dict[str, Any]], label: str) -> None:
    ids = [row.get("id") for row in rows if isinstance(row, dict)]
    if len(ids) != len(rows) or any(not item_id for item_id in ids) or len(ids) != len(set(ids)):
        raise HTTPException(status_code=400, detail=f"Data {label} tidak valid atau memiliki ID ganda.")


def _validate_site_relationships(state: dict[str, Any]) -> None:
    site_ids = {site.get("id") for site in state["ptw_sites"]}
    vendors = {item["id"]: item for item in state["ptw_vendors"]}
    workers = {item["id"]: item for item in state["ptw_workers"]}
    permits = {item["id"]: item for item in state["ptw_permits"]}
    for resource in ("ptw_vendors", "ptw_workers", "ptw_permits", "ptw_gatelogs"):
        if any(item.get("siteId") not in site_ids for item in state[resource]):
            raise HTTPException(status_code=400, detail="Setiap data operasional harus terkait site terdaftar.")
    for worker in state["ptw_workers"]:
        vendor = vendors.get(worker.get("vendorId"))
        if not vendor or worker["siteId"] != vendor["siteId"]:
            raise HTTPException(status_code=400, detail="Pekerja dan vendor harus berada pada site yang sama.")
    for permit in state["ptw_permits"]:
        vendor = vendors.get(permit.get("vendorId"))
        if not vendor or permit["siteId"] != vendor["siteId"]:
            raise HTTPException(status_code=400, detail="Izin dan vendor harus berada pada site yang sama.")
        if any(
            worker_id not in workers or workers[worker_id]["siteId"] != permit["siteId"]
            for worker_id in permit.get("workerIds", [])
        ):
            raise HTTPException(status_code=400, detail="Pekerja pada izin harus terdaftar di site izin.")
    for log in state["ptw_gatelogs"]:
        permit = permits.get(log.get("permitId"))
        if not permit or log["siteId"] != permit["siteId"] or log.get("workerId") not in workers:
            raise HTTPException(status_code=400, detail="Catatan gerbang harus terkait izin dan pekerja pada site yang sama.")


def _build_audit_events(
    current: dict[str, Any],
    updated: dict[str, Any],
    user: dict[str, Any],
    request_id: str,
) -> list[dict[str, Any]]:
    events = []
    resource_keys = {
        "sites": "ptw_sites",
        "users": "ptw_users",
        "vendors": "ptw_vendors",
        "workers": "ptw_workers",
        "permits": "ptw_permits",
        "gatelogs": "ptw_gatelogs",
        "settings": "ptw_settings",
    }
    occurred_at = datetime.now(timezone.utc).isoformat()
    for resource, key in resource_keys.items():
        old_value = current[resource]
        new_value = updated[key]
        if resource == "settings":
            changed_fields = sorted(
                field for field in set(old_value) | set(new_value)
                if old_value.get(field) != new_value.get(field)
            )
            changes = [("company_settings", "updated", changed_fields)] if changed_fields else []
        else:
            old_by_id = {row["id"]: row for row in old_value}
            new_by_id = {row["id"]: row for row in new_value}
            changes = []
            for record_id in sorted(old_by_id.keys() | new_by_id.keys()):
                before = old_by_id.get(record_id)
                after = new_by_id.get(record_id)
                if before == after:
                    continue
                if before is None:
                    action = "created"
                    changed_fields = sorted(after.keys())
                elif after is None:
                    action = "deleted"
                    changed_fields = sorted(before.keys())
                else:
                    action = "updated"
                    changed_fields = sorted(
                        field for field in before.keys() | after.keys()
                        if before.get(field) != after.get(field)
                    )
                changes.append((record_id, action, changed_fields))
        for record_id, action, changed_fields in changes:
            record = next(
                (row for row in new_value if row.get("id") == record_id),
                next((row for row in old_value if row.get("id") == record_id), {}),
            ) if resource != "settings" else {}
            events.append({
                "id": str(uuid.uuid4()),
                "requestId": request_id,
                "occurredAt": occurred_at,
                "actorId": user["id"],
                "actorName": user["name"],
                "actorRole": user["role"],
                "siteId": record.get("siteId", record_id if resource == "sites" else None),
                "resource": resource,
                "resourceId": record_id,
                "action": action,
                "changedFields": [field for field in changed_fields if field != "password"],
                "outcome": "committed",
            })
    return events


def _ensure_gate_logs(logs: list[dict[str, Any]], permits: list[dict[str, Any]]) -> list[dict[str, Any]]:
    result = list(logs)
    existing = {(item["permitId"], item["workerId"]) for item in logs}
    for permit in permits:
        if permit.get("status") != "approved":
            continue
        for worker_id in permit.get("workerIds", []):
            if (permit["id"], worker_id) not in existing:
                result.append({
                    "id": f"gl_{uuid.uuid4().hex}",
                    "siteId": permit.get("siteId"),
                    "permitId": permit["id"],
                    "workerId": worker_id,
                    "checkInAt": None,
                    "checkOutAt": None,
                    "officerIn": None,
                    "officerOut": None,
                })
                existing.add((permit["id"], worker_id))
    return result


def _same_except(old: dict[str, Any], new: dict[str, Any], allowed: set[str]) -> bool:
    return all(old.get(key) == new.get(key) for key in old.keys() | new.keys() if key not in allowed)


def _validate_state_update(current: dict[str, Any], incoming: dict[str, Any], user: dict[str, Any]) -> dict[str, Any]:
    if set(STATE_KEYS).difference(incoming):
        raise HTTPException(status_code=400, detail="Snapshot data belum lengkap.")
    incoming = _merge_site_scoped_snapshot(current, incoming, user)
    updated = {key: incoming[key] for key in STATE_KEYS}
    if (
        any(not isinstance(updated[key], list) for key in STATE_KEYS if key != "ptw_settings")
        or not isinstance(updated["ptw_settings"], dict)
    ):
        raise HTTPException(status_code=400, detail="Format data snapshot tidak valid.")
    role = user["role"]
    if role == "hse_admin":
        _require_unique_ids(updated["ptw_sites"], "site")
        known_site_ids = {site["id"] for site in updated["ptw_sites"]}
        old_site_ids = {site["id"] for site in current["sites"]}
        if not old_site_ids.issubset(known_site_ids):
            raise HTTPException(status_code=400, detail="Site yang sudah digunakan tidak dapat dihapus.")
        if any(
            not str(site.get("code", "")).strip()
            or not str(site.get("name", "")).strip()
            or site.get("status") not in {"active", "inactive"}
            for site in updated["ptw_sites"]
        ):
            raise HTTPException(status_code=400, detail="Identitas atau status site tidak valid.")
        site_codes = [site["code"].strip().casefold() for site in updated["ptw_sites"]]
        if len(site_codes) != len(set(site_codes)):
            raise HTTPException(status_code=400, detail="Kode site harus unik.")
        for resource in ("ptw_vendors", "ptw_workers", "ptw_permits", "ptw_gatelogs"):
            resource_rows = updated[resource]
            old_ids = {item["id"] for item in current[STATE_KEYS[resource]]}
            vendors_by_id = {item["id"]: item for item in updated["ptw_vendors"]}
            permits_by_id = {item["id"]: item for item in updated["ptw_permits"]}
            active_site_ids = [site["id"] for site in updated["ptw_sites"] if site["status"] == "active"]
            for item in resource_rows:
                if item["id"] in old_ids or item.get("siteId"):
                    continue
                if resource == "ptw_workers":
                    item["siteId"] = vendors_by_id.get(item.get("vendorId"), {}).get("siteId")
                elif resource == "ptw_permits":
                    item["siteId"] = vendors_by_id.get(item.get("vendorId"), {}).get("siteId")
                elif resource == "ptw_gatelogs":
                    item["siteId"] = permits_by_id.get(item.get("permitId"), {}).get("siteId")
                elif len(active_site_ids) == 1:
                    item["siteId"] = active_site_ids[0]
            old_by_id = {item["id"]: item for item in current[STATE_KEYS[resource]]}
            for item in updated[resource]:
                existing = old_by_id.get(item["id"])
                if existing and item.get("siteId") != existing.get("siteId"):
                    raise HTTPException(status_code=400, detail="Site data yang sudah tercatat tidak dapat diubah.")
                if item.get("siteId") not in known_site_ids:
                    raise HTTPException(status_code=400, detail="Data operasional harus terkait site aktif yang terdaftar.")
                if not existing and item.get("siteId") not in active_site_ids:
                    raise HTTPException(status_code=400, detail="Data baru hanya dapat dibuat pada site aktif.")
        users = updated["ptw_users"]
        if not all(isinstance(item, dict) for item in users) or not any(item.get("role") == "hse_admin" for item in users):
            raise HTTPException(status_code=400, detail="Sistem harus memiliki minimal satu akun Admin HSE.")
        usernames = [str(item.get("username", "")).strip().casefold() for item in users]
        user_ids = [item.get("id") for item in users]
        if (
            any(not username for username in usernames) or len(usernames) != len(set(usernames))
            or any(not item_id for item_id in user_ids) or len(user_ids) != len(set(user_ids))
        ):
            raise HTTPException(status_code=400, detail="Username wajib diisi dan harus unik.")
        stored_by_id = {item["id"]: item for item in current["users"]}
        if user["id"] not in user_ids:
            raise HTTPException(status_code=400, detail="Akun yang sedang digunakan tidak dapat dihapus.")
        normalized = []
        for item in users:
            row = dict(item)
            existing = stored_by_id.get(row.get("id"), {})
            if row.get("role") not in {"hse_admin", "supervisor", "vendor_admin", "security"}:
                raise HTTPException(status_code=400, detail="Peran akun tidak valid.")
            if existing and row.get("role") != existing.get("role"):
                raise HTTPException(status_code=400, detail="Peran akun yang sudah ada tidak dapat diubah.")
            if row["id"] == user["id"] and (row.get("role") != user["role"] or row.get("username") != user["username"]):
                raise HTTPException(status_code=400, detail="Peran dan username akun aktif tidak dapat diubah.")
            supplied_password = row.get("password")
            if supplied_password and not supplied_password.startswith("pbkdf2_sha256$"):
                if len(supplied_password) < 6:
                    raise HTTPException(status_code=400, detail="Password pengguna minimal 6 karakter.")
                row["password"] = _password_hash(supplied_password)
            elif existing.get("password"):
                row["password"] = existing["password"]
            else:
                raise HTTPException(status_code=400, detail="Password wajib untuk akun baru.")
            if row.get("role") == "vendor_admin" and not row.get("vendorId"):
                raise HTTPException(status_code=400, detail="Admin Vendor harus ditautkan ke perusahaan.")
            if row.get("role") == "hse_admin":
                row["siteIds"] = sorted(known_site_ids)
            memberships = row.get("siteIds", [])
            if (
                not isinstance(memberships, list)
                or not memberships
                or len(memberships) != len(set(memberships))
                or any(site_id not in known_site_ids for site_id in memberships)
            ):
                raise HTTPException(status_code=400, detail="Setiap akun harus memiliki penugasan site yang valid.")
            if row.get("role") == "vendor_admin":
                vendor = next((item for item in updated["ptw_vendors"] if item["id"] == row.get("vendorId")), None)
                if not vendor or set(memberships) != {vendor["siteId"]}:
                    raise HTTPException(status_code=400, detail="Admin Vendor hanya dapat ditempatkan pada site vendornya.")
            normalized.append(row)
        updated["ptw_users"] = normalized
        _require_unique_ids(updated["ptw_vendors"], "vendor")
        _require_unique_ids(updated["ptw_workers"], "pekerja")
        _require_unique_ids(updated["ptw_permits"], "izin")
        old_vendor_ids = {item["id"] for item in current["vendors"]}
        old_worker_ids = {item["id"] for item in current["workers"]}
        if not old_vendor_ids.issubset({item["id"] for item in updated["ptw_vendors"]}):
            raise HTTPException(status_code=400, detail="Vendor yang sudah terdaftar tidak dapat dihapus.")
        if not old_worker_ids.issubset({item["id"] for item in updated["ptw_workers"]}):
            raise HTTPException(status_code=400, detail="Pekerja yang sudah terdaftar tidak dapat dihapus.")
        vendor_ids = {item["id"] for item in updated["ptw_vendors"]}
        if any(item.get("vendorId") not in vendor_ids for item in updated["ptw_workers"]):
            raise HTTPException(status_code=400, detail="Pekerja harus terhubung ke vendor yang terdaftar.")
        updated["ptw_permits"] = _validate_approval_changes(
            current["permits"], updated["ptw_permits"], role, updated["ptw_vendors"],
            updated["ptw_workers"], user["name"]
        )
        updated["ptw_gatelogs"] = _ensure_gate_logs(current["gatelogs"], updated["ptw_permits"])
        _validate_site_relationships(updated)
        return updated

    updated["ptw_gatelogs"] = current["gatelogs"]
    for key in ("ptw_users", "ptw_vendors", "ptw_settings"):
        updated[key] = current[STATE_KEYS[key]]
    if role == "vendor_admin":
        vendor_id = user.get("vendorId")
        updated["ptw_vendors"] = current["vendors"]
        updated["ptw_settings"] = current["settings"]
        updated["ptw_gatelogs"] = current["gatelogs"]
        new_workers = {item["id"]: item for item in updated["ptw_workers"]}
        old_vendor_workers = [item for item in current["workers"] if item.get("vendorId") == vendor_id]
        old_worker_ids = {item["id"] for item in current["workers"]}
        if any(item["id"] not in new_workers for item in old_vendor_workers):
            raise HTTPException(status_code=403, detail="Admin Vendor tidak dapat menghapus pekerja.")
        if any(item.get("vendorId") != vendor_id for item in updated["ptw_workers"]):
            raise HTTPException(status_code=403, detail="Tidak dapat mengubah pekerja vendor lain.")
        current_workers_by_id = {item["id"]: item for item in current["workers"]}
        if any(
            item["id"] in current_workers_by_id and current_workers_by_id[item["id"]].get("vendorId") != vendor_id
            for item in updated["ptw_workers"]
        ):
            raise HTTPException(status_code=403, detail="Tidak dapat mengambil alih data pekerja vendor lain.")
        incoming_workers = updated["ptw_workers"]
        updated["ptw_workers"] = [
            new_workers.get(item["id"], item) for item in current["workers"]
        ] + [item for item in incoming_workers if item["id"] not in old_worker_ids]
        old_permits = current["permits"]
        old_vendor_permits = [item for item in old_permits if item.get("vendorId") == vendor_id]
        supplied_permits = updated["ptw_permits"]
        old_permit_ids = {item["id"] for item in old_permits}
        if any(item not in supplied_permits for item in old_vendor_permits):
            raise HTTPException(status_code=403, detail="Admin Vendor tidak dapat mengubah izin yang sudah diajukan.")
        additions = [item for item in supplied_permits if item not in old_vendor_permits]
        if any(item["id"] in old_permit_ids for item in additions):
            raise HTTPException(status_code=400, detail="ID izin sudah digunakan.")
        if any(
            item.get("vendorId") != vendor_id or item.get("status") != "pending_supervisor"
            or item.get("submittedByRole") != "vendor_admin" or item.get("submittedBy") != user["name"]
            for item in additions
        ):
            raise HTTPException(status_code=403, detail="Admin Vendor hanya dapat mengajukan izin untuk perusahaannya.")
        workers_by_id = {item["id"]: item for item in updated["ptw_workers"]}
        vendors_by_id = {item["id"]: item for item in current["vendors"]}
        if any(_permit_eligibility(item, vendors_by_id, workers_by_id) for item in additions):
            raise HTTPException(status_code=400, detail="Pengajuan tidak memenuhi persyaratan K3 atau jadwal kerja.")
        supplied_by_id = {item["id"]: item for item in supplied_permits}
        updated["ptw_permits"] = [
            supplied_by_id.get(item["id"], item) for item in old_permits
        ] + additions
        updated["ptw_gatelogs"] = current["gatelogs"]
    elif role in ("supervisor", "hse_admin"):
        updated["ptw_workers"] = current["workers"]
        updated["ptw_gatelogs"] = current["gatelogs"]
        updated["ptw_permits"] = _validate_approval_changes(
            current["permits"], updated["ptw_permits"], role, current["vendors"], current["workers"], user["name"]
        )
    elif role == "security":
        for key in ("ptw_vendors", "ptw_workers", "ptw_permits", "ptw_settings"):
            updated[key] = current[STATE_KEYS[key]]
    else:
        raise HTTPException(status_code=403, detail="Peran tidak memiliki izin menyimpan perubahan.")
    _validate_site_relationships(updated)
    return updated


def _validate_approval_changes(
    old_permits: list[dict[str, Any]], new_permits: list[dict[str, Any]], role: str,
    vendors: list[dict[str, Any]], workers: list[dict[str, Any]], approver_name: str,
) -> list[dict[str, Any]]:
    old_by_id = {item["id"]: item for item in old_permits}
    new_by_id = {item["id"]: item for item in new_permits}
    if old_by_id.keys() != new_by_id.keys():
        raise HTTPException(status_code=403, detail="Persetujuan tidak dapat menambah atau menghapus izin.")
    for permit_id, old in old_by_id.items():
        new = new_by_id[permit_id]
        if old == new:
            continue
        stage = "supervisor" if role == "supervisor" else "hse"
        expected_status = "pending_supervisor" if stage == "supervisor" else "pending_hse"
        approval_key = "supervisorApproval" if stage == "supervisor" else "hseApproval"
        allowed_status = {"pending_hse", "rejected_supervisor"} if stage == "supervisor" else {"approved", "rejected_hse"}
        if old.get("status") != expected_status or new.get("status") not in allowed_status or new.get(approval_key, {}).get("status") not in ("approved", "rejected"):
            raise HTTPException(status_code=403, detail="Izin tidak berada pada tahap persetujuan yang sesuai.")
        approval = new.get(approval_key)
        if not isinstance(approval, dict) or approval.get("by") != approver_name or (
            approval.get("status") == "rejected" and not str(approval.get("note", "")).strip()
        ):
            raise HTTPException(status_code=400, detail="Identitas pemberi persetujuan atau catatan penolakan tidak valid.")
        approval["at"] = datetime.now(timezone.utc).isoformat()
        if not _same_except(old, new, {"status", approval_key, "regNumber", "gatePassId"}):
            raise HTTPException(status_code=403, detail="Data izin selain hasil persetujuan tidak boleh diubah.")
        if stage == "supervisor" and (new.get("regNumber") != old.get("regNumber") or new.get("gatePassId") != old.get("gatePassId")):
            raise HTTPException(status_code=403, detail="Supervisor tidak dapat menerbitkan Gate Pass.")
        if new["status"] in ("pending_hse", "approved") and _permit_eligibility(
            new, {item["id"]: item for item in vendors}, {item["id"]: item for item in workers}
        ):
            raise HTTPException(status_code=400, detail="Persetujuan diblokir karena persyaratan K3 tidak terpenuhi.")
    return new_permits


def _permit_eligibility(
    permit: dict[str, Any], vendors: dict[str, dict[str, Any]], workers: dict[str, dict[str, Any]],
) -> list[str]:
    vendor = vendors.get(permit.get("vendorId"))
    if not vendor or vendor.get("status") != "Terverifikasi":
        return ["Vendor tidak terverifikasi."]
    if not str(vendor.get("bpjsNumber", "")).strip():
        return ["Nomor BPJS Ketenagakerjaan vendor belum dicatat."]
    if not str(vendor.get("k3CertNumber", "")).strip():
        return ["Nomor sertifikat K3 vendor belum dicatat."]
    work_date = permit.get("workDate", "")
    try:
        datetime.strptime(work_date, "%Y-%m-%d")
        datetime.strptime(permit.get("startTime", ""), "%H:%M")
        datetime.strptime(permit.get("endTime", ""), "%H:%M")
    except (TypeError, ValueError):
        return ["Tanggal atau jam kerja tidak valid."]
    if permit["startTime"] >= permit["endTime"] or work_date < datetime.now().date().isoformat():
        return ["Jadwal kerja tidak valid."]
    for field in ("bpjsExpiry", "k3CertExpiry"):
        try:
            if datetime.strptime(vendor.get(field, ""), "%Y-%m-%d").date().isoformat() < work_date:
                return ["Dokumen vendor tidak berlaku hingga tanggal kerja."]
        except (TypeError, ValueError):
            return ["Tanggal dokumen vendor tidak valid."]
    required_apd = {
        "general": [],
        "hot_work": ["apar", "fire_watch", "tirai_las", "sarung_tangan_las"],
        "height": ["body_harness", "barikade", "lifeline", "inspeksi_tangga"],
        "confined_space": ["gas_test", "standby_rescue", "ventilasi", "izin_masuk"],
        "electrical": ["loto", "sarung_tangan_isolasi", "voltage_tester", "isolasi_sumber"],
    }
    if permit.get("category") not in required_apd:
        return ["Kategori pekerjaan tidak valid."]
    for key in ["helm_safety", "sepatu_safety", "rompi", "kacamata", *required_apd[permit["category"]]]:
        apd = permit.get("apd")
        if not isinstance(apd, dict) or apd.get(key) is not True:
            return [f"Checklist {key} belum dipenuhi."]
    worker_ids = permit.get("workerIds", [])
    if (
        not isinstance(worker_ids, list) or not worker_ids
        or not all(isinstance(item, str) for item in worker_ids)
        or len(worker_ids) != len(set(worker_ids))
    ):
        return ["Daftar pekerja tidak valid."]
    for worker_id in worker_ids:
        worker = workers.get(worker_id)
        if not worker or worker.get("vendorId") != vendor["id"]:
            return ["Pekerja tidak terdaftar pada vendor."]
        if worker.get("siteId") != permit.get("siteId"):
            return ["Pekerja tidak memenuhi penugasan site izin."]
        if not str(worker.get("sioNumber", "")).strip():
            return [f"Nomor sertifikat/SIO {worker.get('name', 'pekerja')} belum dicatat."]
        try:
            if datetime.strptime(worker.get("sioExpiry", ""), "%Y-%m-%d").date().isoformat() < work_date:
                return [f"Sertifikat {worker.get('name', 'pekerja')} tidak berlaku hingga tanggal kerja."]
        except (TypeError, ValueError):
            return ["Tanggal sertifikat pekerja tidak valid."]
        for field, label in (
            ("inductionExpiry", "Induksi K3"),
            ("medicalClearanceExpiry", "Surat keterangan sehat"),
        ):
            try:
                expiry = datetime.strptime(worker.get(field, ""), "%Y-%m-%d").date().isoformat()
                if expiry < work_date:
                    return [f"{label} {worker.get('name', 'pekerja')} tidak berlaku hingga tanggal kerja."]
            except (TypeError, ValueError):
                return [f"Tanggal {label.lower()} pekerja tidak valid."]
        if permit["category"] != "general":
            competency = worker.get("competencies", {}).get(permit["category"], {})
            try:
                competency_expiry = datetime.strptime(competency.get("expiry", ""), "%Y-%m-%d").date().isoformat()
                if not str(competency.get("number", "")).strip() or competency_expiry < work_date:
                    raise ValueError("competency is incomplete or expired")
            except (AttributeError, TypeError, ValueError):
                labels = {
                    "hot_work": "pekerjaan panas",
                    "height": "bekerja di ketinggian",
                    "confined_space": "ruang terbatas",
                    "electrical": "keselamatan kelistrikan/LOTO",
                }
                return [f"Kompetensi {labels[permit['category']]} {worker.get('name', 'pekerja')} belum valid hingga tanggal kerja."]
    return []


def _validate_gate_changes(
    old_logs: list[dict[str, Any]], new_logs: list[dict[str, Any]],
    state: dict[str, Any], officer_name: str,
) -> list[dict[str, Any]]:
    old_by_id = {item["id"]: item for item in old_logs}
    new_by_id = {item["id"]: item for item in new_logs}
    if old_by_id.keys() != new_by_id.keys():
        raise HTTPException(status_code=403, detail="Petugas sekuriti tidak dapat menambah atau menghapus log.")
    for log_id, old in old_by_id.items():
        new = new_by_id[log_id]
        if old == new:
            continue
        allowed = {"checkInAt", "officerIn"} if not old.get("checkInAt") else {"checkOutAt", "officerOut"}
        if not _same_except(old, new, allowed) or any(new.get(key) == old.get(key) for key in allowed):
            raise HTTPException(status_code=403, detail="Perubahan log gerbang tidak valid.")
        permit = next((item for item in state["permits"] if item["id"] == old["permitId"]), None)
        if not permit or permit.get("status") != "approved" or old.get("workerId") not in permit.get("workerIds", []):
            raise HTTPException(status_code=403, detail="Gate Pass tidak sah.")
        if not old.get("checkInAt"):
            now = datetime.now()
            if permit.get("workDate") != now.date().isoformat() or not (permit["startTime"] <= now.strftime("%H:%M") <= permit["endTime"]):
                raise HTTPException(status_code=400, detail="Di luar tanggal atau jam kerja pada izin.")
            timestamp_key, officer_key = "checkInAt", "officerIn"
        else:
            timestamp_key, officer_key = "checkOutAt", "officerOut"
        try:
            event_time = datetime.fromisoformat(new[timestamp_key].replace("Z", "+00:00"))
            if abs((datetime.now(timezone.utc) - event_time.astimezone(timezone.utc)).total_seconds()) > 300:
                raise ValueError("Gate event timestamp is stale")
        except (AttributeError, KeyError, TypeError, ValueError):
            raise HTTPException(status_code=400, detail="Waktu pencatatan gerbang tidak valid.")
        if new.get(officer_key) != officer_name:
            raise HTTPException(status_code=403, detail="Nama petugas tidak sesuai dengan sesi login.")
    return new_logs

# Add your routes to the router instead of directly to app
@api_router.get("/")
async def root():
    return {"message": "Hello World"}


@api_router.get("/health")
async def backend_health():
    try:
        await db.command("ping")
    except PyMongoError as exc:
        logger.error("MongoDB health check failed: %s", exc)
        raise HTTPException(status_code=503, detail="MongoDB tidak dapat dijangkau.")
    return {"status": "ok", "database": "connected"}


@api_router.post("/status", response_model=StatusCheck)
async def create_status_check(input: StatusCheckCreate):
    status_dict = input.model_dump()
    status_obj = StatusCheck(**status_dict)
    
    # Convert to dict and serialize datetime to ISO string for MongoDB
    doc = status_obj.model_dump()
    doc['timestamp'] = doc['timestamp'].isoformat()
    
    _ = await db.status_checks.insert_one(doc)
    return status_obj

@api_router.get("/status", response_model=List[StatusCheck])
async def get_status_checks(limit: int = Query(20, ge=1, le=100)):
    # Exclude MongoDB's _id field from the query results
    status_checks = await db.status_checks.find({}, {"_id": 0}).sort("timestamp", -1).limit(limit).to_list(limit)
    
    # Convert ISO string timestamps back to datetime objects
    for check in status_checks:
        if isinstance(check['timestamp'], str):
            check['timestamp'] = datetime.fromisoformat(check['timestamp'])
    
    return status_checks


@api_router.post("/auth/login")
async def login(input: LoginRequest):
    state = await _get_state()
    username = input.username.strip().casefold()
    user = next((item for item in state["users"] if item["username"].casefold() == username), None)
    if not user or not _verify_password(input.password, user.get("password", "")):
        raise HTTPException(status_code=401, detail="Username atau password salah.")
    try:
        credential = await db.ptw_mfa_credentials.find_one({"userId": user["id"]})
    except PyMongoError as exc:
        logger.exception("Could not load MFA credentials for user_id=%s", user["id"])
        raise HTTPException(status_code=503, detail="Status autentikasi dua langkah tidak dapat diperiksa.") from exc
    purpose = "mfa_verify" if credential else "mfa_setup"
    challenge_token = await _create_mfa_challenge(user, purpose)
    return {
        "step": purpose,
        "challenge_token": challenge_token,
        "user": _safe_user(user),
    }


@api_router.post("/auth/mfa/setup")
async def setup_mfa(authorization: str | None = Header(default=None)):
    challenge, user = await _get_mfa_challenge(authorization, "mfa_setup")
    encrypted_secret = challenge.get("pendingSecret")
    if not encrypted_secret:
        secret = _new_totp_secret()
        encrypted_secret = _encrypt_mfa_secret(secret)
        try:
            result = await db.ptw_mfa_challenges.update_one(
                {"challengeId": challenge["challengeId"], "pendingSecret": {"$exists": False}},
                {"$set": {"pendingSecret": encrypted_secret}},
            )
        except PyMongoError as exc:
            logger.exception("Could not prepare MFA enrollment for user_id=%s", user["id"])
            raise HTTPException(status_code=503, detail="Penyiapan MFA tidak dapat dimulai saat ini.") from exc
        if result.matched_count != 1:
            challenge = await db.ptw_mfa_challenges.find_one({"challengeId": challenge["challengeId"]}) or {}
            encrypted_secret = challenge.get("pendingSecret")
    if not encrypted_secret:
        raise HTTPException(status_code=503, detail="Kunci autentikasi tidak dapat disiapkan. Silakan ulangi login.")
    secret = _decrypt_mfa_secret(encrypted_secret)
    issuer = "e-Permit"
    label = quote(f"{issuer}:{user['username']}", safe="")
    otpauth_uri = (
        f"otpauth://totp/{label}?secret={secret}&issuer={quote(issuer)}"
        "&algorithm=SHA1&digits=6&period=30"
    )
    return {"secret": secret, "otpauth_uri": otpauth_uri}


@api_router.post("/auth/mfa/setup/confirm")
async def confirm_mfa_setup(
    payload: MfaCodeRequest,
    authorization: str | None = Header(default=None),
):
    challenge, user = await _get_mfa_challenge(authorization, "mfa_setup")
    encrypted_secret = challenge.get("pendingSecret")
    if not encrypted_secret:
        raise HTTPException(status_code=400, detail="Mulai penyiapan MFA sebelum memverifikasi kode.")
    secret = _decrypt_mfa_secret(encrypted_secret)
    totp_counter = _matching_totp_counter(secret, payload.code)
    if totp_counter is None:
        await _record_mfa_failure(challenge)
    await _consume_mfa_challenge(challenge)
    recovery_codes = [secrets.token_hex(5).upper() for _ in range(10)]
    credential = {
        "userId": user["id"],
        "secretEncrypted": encrypted_secret,
        "recoveryCodeHashes": [_recovery_code_hash(code) for code in recovery_codes],
        "lastTotpCounter": totp_counter,
        "createdAt": datetime.now(timezone.utc),
        "updatedAt": datetime.now(timezone.utc),
    }
    try:
        await db.ptw_mfa_credentials.insert_one(credential)
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="MFA sudah terdaftar untuk akun ini. Silakan masuk kembali.") from exc
    except PyMongoError as exc:
        logger.exception("Could not save MFA credentials for user_id=%s", user["id"])
        raise HTTPException(status_code=503, detail="MFA belum tersimpan. Silakan masuk kembali dan ulangi penyiapan.") from exc
    session = await _create_authenticated_session(user)
    return {**session, "recovery_codes": recovery_codes}


@api_router.post("/auth/mfa/verify")
async def verify_mfa(
    payload: MfaCodeRequest,
    authorization: str | None = Header(default=None),
):
    challenge, user = await _get_mfa_challenge(authorization, "mfa_verify")
    try:
        credential = await db.ptw_mfa_credentials.find_one({"userId": user["id"]})
    except PyMongoError as exc:
        logger.exception("Could not load MFA credentials for user_id=%s", user["id"])
        raise HTTPException(status_code=503, detail="Kredensial MFA tidak dapat diperiksa saat ini.") from exc
    if not credential:
        raise HTTPException(status_code=401, detail="MFA belum terdaftar untuk akun ini. Silakan masuk kembali.")
    code = payload.code.strip()
    secret = _decrypt_mfa_secret(credential["secretEncrypted"])
    totp_counter = _matching_totp_counter(secret, code)
    valid = False
    if totp_counter is not None:
        try:
            consumed_totp = await db.ptw_mfa_credentials.update_one(
                {
                    "userId": user["id"],
                    "$or": [
                        {"lastTotpCounter": {"$lt": totp_counter}},
                        {"lastTotpCounter": {"$exists": False}},
                    ],
                },
                {"$set": {"lastTotpCounter": totp_counter, "updatedAt": datetime.now(timezone.utc)}},
            )
        except PyMongoError as exc:
            logger.exception("Could not verify TOTP counter for user_id=%s", user["id"])
            raise HTTPException(status_code=503, detail="Kode autentikasi tidak dapat diverifikasi saat ini.") from exc
        valid = consumed_totp.matched_count == 1
    if not valid:
        recovery_hash = _recovery_code_hash(code)
        try:
            consumed = await db.ptw_mfa_credentials.update_one(
                {"userId": user["id"], "recoveryCodeHashes": recovery_hash},
                {"$pull": {"recoveryCodeHashes": recovery_hash}, "$set": {"updatedAt": datetime.now(timezone.utc)}},
            )
        except PyMongoError as exc:
            logger.exception("Could not verify MFA recovery code for user_id=%s", user["id"])
            raise HTTPException(status_code=503, detail="Kode pemulihan tidak dapat diperiksa saat ini.") from exc
        valid = consumed.matched_count == 1
    if not valid:
        await _record_mfa_failure(challenge)
    await _consume_mfa_challenge(challenge)
    return await _create_authenticated_session(user)


@api_router.post("/auth/logout")
async def logout(user: dict[str, Any] = Depends(_current_user)):
    result = await db.ptw_sessions.update_one(
        {"sessionId": user["_sessionId"], "userId": user["id"], "revokedAt": None},
        {"$set": {"revokedAt": datetime.now(timezone.utc)}},
    )
    if result.matched_count != 1:
        raise HTTPException(status_code=401, detail="Sesi sudah tidak aktif.")
    return {"ok": True}


@api_router.get("/auth/me")
async def get_session(user: dict[str, Any] = Depends(_current_user)):
    return {"user": _safe_user(user)}


@api_router.get("/state")
async def get_app_state(user: dict[str, Any] = Depends(_current_user)):
    state = await _get_state()
    return _visible_state(state, user)


@api_router.get("/audit")
async def get_audit_events(
    limit: int = Query(100, ge=1, le=200),
    user: dict[str, Any] = Depends(_current_user),
):
    if user["role"] != "hse_admin":
        raise HTTPException(status_code=403, detail="Audit trail hanya dapat diakses Admin HSE.")
    events = await db.ptw_audit_events.find({}, {"_id": 0}).sort("occurredAt", DESCENDING).limit(limit).to_list(limit)
    return {"events": events}


def _document_target(
    state: dict[str, Any],
    user: dict[str, Any],
    resource_type: str,
    resource_id: str,
) -> tuple[dict[str, Any], str]:
    if resource_type == "vendor":
        target = next((item for item in state["vendors"] if item["id"] == resource_id), None)
    elif resource_type == "worker":
        target = next((item for item in state["workers"] if item["id"] == resource_id), None)
    else:
        raise HTTPException(status_code=400, detail="Jenis objek dokumen tidak valid.")
    if not target:
        raise HTTPException(status_code=404, detail="Objek dokumen tidak ditemukan.")
    if target.get("siteId") not in user.get("siteIds", []):
        raise HTTPException(status_code=403, detail="Dokumen berada di luar site yang ditugaskan.")
    if user["role"] == "vendor_admin":
        vendor_id = target["id"] if resource_type == "vendor" else target.get("vendorId")
        if vendor_id != user.get("vendorId"):
            raise HTTPException(status_code=403, detail="Admin Vendor hanya dapat mengelola dokumen vendornya.")
    elif user["role"] not in {"hse_admin", "supervisor"}:
        raise HTTPException(status_code=403, detail="Peran tidak dapat mengakses dokumen vendor atau pekerja.")
    vendor_id = target["id"] if resource_type == "vendor" else target.get("vendorId")
    return target, vendor_id


def _document_access_query(user: dict[str, Any]) -> dict[str, Any]:
    if user["role"] == "security":
        raise HTTPException(status_code=403, detail="Petugas sekuriti tidak dapat mengakses dokumen kepatuhan.")
    site_ids = user.get("siteIds", [])
    if user["role"] == "vendor_admin":
        return {"siteId": {"$in": site_ids}, "vendorId": user.get("vendorId")}
    if user["role"] not in {"hse_admin", "supervisor"}:
        raise HTTPException(status_code=403, detail="Peran tidak dapat mengakses dokumen kepatuhan.")
    return {"siteId": {"$in": site_ids}}


@api_router.get("/documents")
async def list_documents(
    resource_type: str | None = Query(default=None, alias="resourceType"),
    resource_id: str | None = Query(default=None, alias="resourceId"),
    user: dict[str, Any] = Depends(_current_user),
):
    query = _document_access_query(user)
    if resource_type is not None:
        if resource_type not in {"vendor", "worker"}:
            raise HTTPException(status_code=400, detail="Jenis objek dokumen tidak valid.")
        query["resourceType"] = resource_type
    if resource_id is not None:
        if resource_type is None:
            raise HTTPException(status_code=400, detail="Jenis objek diperlukan saat memfilter ID.")
        state = await _get_state()
        _document_target(state, user, resource_type, resource_id)
        query["resourceId"] = resource_id
    documents = await db.ptw_documents.find(query, {"_id": 0, "storageKey": 0}).sort(
        [("resourceType", ASCENDING), ("resourceId", ASCENDING), ("category", ASCENDING), ("version", DESCENDING)]
    ).limit(500).to_list(500)
    return {"documents": documents}


@api_router.post("/documents")
async def upload_document(
    resource_type: str = Form(alias="resourceType"),
    resource_id: str = Form(alias="resourceId"),
    category: str = Form(),
    file: UploadFile = File(),
    user: dict[str, Any] = Depends(_current_user),
):
    state = await _get_state()
    target, vendor_id = _document_target(state, user, resource_type, resource_id)
    allowed_categories = {
        "vendor": {"bpjs", "k3_cert"},
        "worker": {"sio", "induction", "medical", "competency_hot_work", "competency_height",
                   "competency_confined_space", "competency_electrical"},
    }
    if category not in allowed_categories[resource_type]:
        raise HTTPException(status_code=400, detail="Jenis dokumen tidak sesuai dengan objek.")
    if user["role"] != "hse_admin" and target.get("status") == "Ditangguhkan":
        raise HTTPException(status_code=403, detail="Dokumen vendor yang ditangguhkan hanya dapat dikelola Admin HSE.")

    media_types = {
        "application/pdf": (".pdf", lambda data: data.startswith(b"%PDF-")),
        "image/jpeg": (".jpg", lambda data: data.startswith(b"\xff\xd8\xff")),
        "image/png": (".png", lambda data: data.startswith(b"\x89PNG\r\n\x1a\n")),
    }
    content_type = (file.content_type or "").casefold()
    expected = media_types.get(content_type)
    if not expected:
        raise HTTPException(status_code=415, detail="Format dokumen harus PDF, JPEG, atau PNG.")
    content = await file.read(10 * 1024 * 1024 + 1)
    if not content:
        raise HTTPException(status_code=400, detail="File dokumen kosong.")
    if len(content) > 10 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Ukuran dokumen maksimal 10 MB.")
    extension, signature_check = expected
    if not signature_check(content):
        raise HTTPException(status_code=415, detail="Isi file tidak sesuai dengan format dokumen yang dipilih.")
    original_name = Path(file.filename or "dokumen").name
    safe_name = re.sub(r"[^A-Za-z0-9._-]+", "_", original_name).strip("._")[:120] or "dokumen"
    if Path(safe_name).suffix.casefold() != extension:
        safe_name = f"{Path(safe_name).stem or 'dokumen'}{extension}"

    try:
        version = await db.ptw_documents.count_documents({
            "resourceType": resource_type,
            "resourceId": resource_id,
            "category": category,
        }) + 1
    except PyMongoError as exc:
        logger.exception("Could not allocate document version for resource=%s id=%s", resource_type, resource_id)
        raise HTTPException(status_code=503, detail="Versi dokumen tidak dapat disiapkan.") from exc

    document_id = str(uuid.uuid4())
    storage_key = f"{uuid.uuid4().hex}{extension}"
    try:
        await run_in_threadpool(document_store.save, storage_key, content, content_type)
    except (OSError, DocumentStorageError) as exc:
        logger.exception("Document upload failed for document_id=%s", document_id)
        raise HTTPException(status_code=503, detail="Dokumen gagal disimpan.") from exc

    uploaded_at = datetime.now(timezone.utc)
    document = {
        "id": document_id,
        "siteId": target["siteId"],
        "resourceType": resource_type,
        "resourceId": resource_id,
        "vendorId": vendor_id,
        "category": category,
        "version": version,
        "fileName": safe_name,
        "contentType": content_type,
        "sizeBytes": len(content),
        "storageKey": storage_key,
        "uploadedBy": user["id"],
        "uploadedAt": uploaded_at,
    }
    audit_event = {
        "id": str(uuid.uuid4()),
        "requestId": str(uuid.uuid4()),
        "occurredAt": uploaded_at.isoformat(),
        "actorId": user["id"],
        "actorName": user["name"],
        "actorRole": user["role"],
        "siteId": target["siteId"],
        "resource": "documents",
        "resourceId": document_id,
        "action": "uploaded",
        "changedFields": ["category", "fileName", "version"],
        "outcome": "committed",
    }

    async def commit_document_and_audit(session):
        await db.ptw_documents.insert_one(document, session=session)
        await db.ptw_audit_events.insert_one(audit_event, session=session)

    try:
        async with await client.start_session() as session:
            await session.with_transaction(commit_document_and_audit)
    except DuplicateKeyError as exc:
        try:
            await run_in_threadpool(document_store.delete, storage_key)
        except (OSError, DocumentStorageError):
            logger.exception("Orphan document cleanup failed after version conflict for document_id=%s", document_id)
        raise HTTPException(status_code=409, detail="Dokumen lain sedang diunggah. Silakan coba kembali.") from exc
    except PyMongoError as exc:
        try:
            await run_in_threadpool(document_store.delete, storage_key)
        except (OSError, DocumentStorageError):
            logger.exception("Orphan document cleanup failed for document_id=%s", document_id)
        logger.exception("Document metadata transaction failed for document_id=%s", document_id)
        raise HTTPException(status_code=503, detail="Dokumen belum dapat dicatat. Silakan coba kembali.") from exc
    return {key: value for key, value in document.items() if key != "storageKey"}


@api_router.get("/documents/{document_id}/download")
async def download_document(
    document_id: str,
    user: dict[str, Any] = Depends(_current_user),
):
    query = {**_document_access_query(user), "id": document_id}
    document = await db.ptw_documents.find_one(query, {"_id": 0})
    if not document:
        raise HTTPException(status_code=404, detail="Dokumen tidak ditemukan.")
    url = await run_in_threadpool(
        document_store.signed_download_url,
        document["storageKey"],
        document["fileName"],
        document["contentType"],
    )
    if url:
        return {"downloadUrl": url}
    path = document_store.local_path(document["storageKey"])
    if not path or not path.is_file():
        raise HTTPException(status_code=404, detail="File dokumen tidak ditemukan.")
    return FileResponse(path, media_type=document["contentType"], filename=document["fileName"])


@api_router.put("/state")
async def update_app_state(
    payload: StateUpdate,
    user: dict[str, Any] = Depends(_current_user),
):
    current = await _get_state()
    if payload.revision != current.get("_revision", 1):
        raise HTTPException(status_code=409, detail="Data berubah di sesi lain. Muat ulang aplikasi sebelum mencoba lagi.")
    updated = _validate_state_update(current, payload.state, user)
    if user["role"] == "security":
        updated["ptw_gatelogs"] = _validate_gate_changes(
            current["gatelogs"], updated["ptw_gatelogs"], current, user["name"]
        )
    audit_request_id = str(uuid.uuid4())
    audit_events = _build_audit_events(current, updated, user, audit_request_id)
    next_revision = payload.revision + 1

    async def commit_state_and_audit(session):
        result = await db.ptw_state.replace_one(
            {"_id": "primary", "_revision": payload.revision},
            {"_id": "primary", "_revision": next_revision, **_database_state(updated)},
            session=session,
        )
        if result.matched_count != 1:
            raise HTTPException(
                status_code=409,
                detail="Data berubah di sesi lain. Muat ulang aplikasi sebelum mencoba lagi.",
            )
        if audit_events:
            await db.ptw_audit_events.insert_many(audit_events, ordered=True, session=session)

    try:
        async with await client.start_session() as session:
            await session.with_transaction(commit_state_and_audit)
    except HTTPException:
        raise
    except PyMongoError as exc:
        logger.exception("Atomic state/audit transaction failed (request_id=%s)", audit_request_id)
        raise HTTPException(
            status_code=503,
            detail="Perubahan belum dapat dikonfirmasi. Muat ulang data sebelum mencoba kembali.",
        ) from exc
    return {"ok": True, "revision": next_revision}

# Include the router in the main app
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=False,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

@app.on_event("startup")
async def start_index_build():
    try:
        await db.command("ping")
    except PyMongoError as exc:
        logger.error("MongoDB connection failed during startup: %s", exc)
        raise RuntimeError("Tidak dapat terhubung ke MongoDB. Periksa MONGO_URL dan status server MongoDB.") from exc
    app.state.index_task = asyncio.create_task(ensure_indexes())  # background: a big index build must not block boot

@app.on_event("shutdown")
async def shutdown_db_client():
    app.state.index_task.cancel()  # stop a build still running before its client closes
    with suppress(asyncio.CancelledError):
        await app.state.index_task
    client.close()