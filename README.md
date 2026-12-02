# e-Permit

e-Permit is a work-permit and gate-access management application. The frontend
can run in two modes; start or build it with one mode at a time:

- **Local mode** stores data in the browser's `localStorage` and does not
  require the API or MongoDB.
- **Backend mode** uses a React frontend, FastAPI API, and MongoDB for shared
  data, authentication, authorization, audit records, and documents.

The application includes dashboards, vendor and worker records, work-permit
submission and approval, printable permits, gate checks, site-based access
control, user settings, an Admin HSE-only audit trail, and a versioned document
register.

For the full development walkthrough, see the
[build guide (Indonesian)](./PANDUAN_PEMBANGUNAN.md). If login reports
"Failed to fetch", see [TROUBLESHOOTING.md](./TROUBLESHOOTING.md).

## Prerequisites

- Git
- Node.js and Yarn Classic (`1.22.22`, as declared by the project)
- Python compatible with the packages in `backend/requirements.txt`
- Docker Engine and Docker Compose for the backend + MongoDB setup

Install the frontend dependencies from the repository root:

```bash
cd frontend
yarn install --frozen-lockfile
cd ..
```

For backend mode, create and activate a virtual environment, then install the
Python dependencies:

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements.txt
cd ..
```

On Windows PowerShell, activate the environment with
`backend\.venv\Scripts\Activate.ps1`.
Unless otherwise noted, command examples assume a shell opened at the repository
root. Keep each development server running in its own terminal.

## Local version

Local mode runs without the API or MongoDB. Data is stored in the browser's
`localStorage` and is separate from backend data.

```bash
cd frontend
REACT_APP_STORAGE_MODE=local yarn start
```

To create a separate production build:

```bash
cd frontend
REACT_APP_STORAGE_MODE=local BUILD_PATH=build-local yarn build
cd ..
```

## Backend + MongoDB version

The FastAPI backend stores application data in MongoDB. Configure the backend
environment first:

```bash
docker compose up -d mongodb
docker compose ps

cd backend
test -f .env || cp .env.example .env
python -c "import secrets; print(secrets.token_hex(32))"
# Put the generated value in .env as JWT_SECRET.
# Generate a separate value for MFA_ENCRYPTION_KEY for deployments.
uvicorn server:app --reload --host 0.0.0.0 --port 8000
```

The commands above assume the backend virtual environment and dependencies
were prepared in the previous section. Keep the API running in its terminal.
`JWT_SECRET` must be a unique random value of at least 32 bytes; never use the
example placeholder. A separate random `MFA_ENCRYPTION_KEY` of at least 32
bytes is recommended for deployments.

The Compose MongoDB service is for local development only. It binds to
`127.0.0.1:27017`, runs as a single-node replica set for atomic state-and-audit
transactions, and stores data in a persistent Docker volume. Verify the API and
database connection at `http://localhost:8000/api/health`. Stop MongoDB with
`docker compose stop mongodb`; avoid `docker compose down -v` if you want to
keep its data. Production MongoDB must support transactions (for example, a
replica set or sharded cluster).

In another terminal, start the frontend in backend mode:

```bash
cd frontend
REACT_APP_STORAGE_MODE=backend yarn start
```

The development server proxies `/api` requests to `http://localhost:8000`.
Leave `REACT_APP_API_URL` unset for this local proxy setup, especially when
using Codespaces or another remote workspace.

Create a separate backend-mode production build with the URL of the deployed
API:

```bash
cd frontend
REACT_APP_STORAGE_MODE=backend REACT_APP_API_URL=https://api.example.com \
  BUILD_PATH=build-backend yarn build
cd ..
```

The first backend login initializes the MongoDB database with the demo accounts
and sample operational data. Every backend account must enroll an authenticator
app during its first sign-in. MFA secrets are encrypted before storage; configure
a separate random `MFA_ENCRYPTION_KEY` of at least 32 bytes for deployments.
When omitted, the encryption key is derived from `JWT_SECRET`, so rotating that
secret will require users to enroll MFA again. Ten one-time recovery codes are
shown after enrollment; store them securely. Five failed MFA attempts within
15 minutes temporarily block new challenges. Demo credentials:

| Role | Username | Password |
| --- | --- | --- |
| Admin HSE (K3) | `admin.hse` | `hse123` |
| Supervisor Area | `supervisor.area` | `spv123` |
| Admin Vendor | `admin.vendor` | `vendor123` |
| Petugas Sekuriti | `security.gate` | `gate123` |

Backend passwords are stored as PBKDF2 hashes. API sessions use signed bearer
tokens backed by MongoDB session records. Each session expires after 12 hours;
logout revokes the active server-side session, and expired records are removed
by MongoDB's TTL index. Deployments should expect users to sign in again after
upgrading to this session lifecycle. Set a unique, random `JWT_SECRET` and
restrict MongoDB/network access before deployment. The local version is
intentionally independent: its browser data and accounts are separate from the
backend database.

The backend's **Audit Trail** is available to Admin HSE only. It records actor,
resource, action, timestamp, and changed field names, not field values. State
changes and their audit records are committed in the same MongoDB transaction;
if transactions are unavailable, the write fails rather than silently saving
an unaudited change.

Backend **Lokasi / Plant** and user settings are managed by Admin HSE. Assign
supervisors and security personnel one or more sites; vendor administrators are
restricted to the site assigned to their vendor. Vendor, worker, permit, and
gate records are site-bound, and the API rejects cross-site access or changes.
Existing snapshot records are assigned to the first configured site during
their first read after this update. Site deletion and moving existing records
between sites are intentionally blocked to preserve operational history.

The backend document register accepts PDF/JPEG/PNG files up to 10 MB, keeps
immutable versions, and only allows authorized HSE, supervisor, or vendor
accounts to retrieve evidence within their site/vendor scope. Development uses
the ignored `backend/uploads/` filesystem directory by default. To use
S3-compatible storage, set `DOCUMENT_STORAGE_BACKEND=s3`, configure `S3_BUCKET`,
`S3_ENDPOINT_URL` and `S3_REGION` as required by the provider, and supply AWS
credentials through the standard SDK environment/role configuration. Download
URLs expire after 60 seconds. Local browser-only mode does not store document
files.

## GitHub Pages

The repository includes a GitHub Actions workflow that builds and deploys the
frontend in local mode when changes are pushed to `main`. Once the workflow
completes, the site is available at
<https://dzikrikhairizal02.github.io/e-Permit/>.

GitHub Pages hosts static files only; it does not run the FastAPI backend or
MongoDB. The published demo stores its data in each visitor's browser and does
not share data with other users. Do not enter real operational or sensitive
information. To use backend mode, host the API and MongoDB separately and build
the frontend with the deployed API URL.

## Tests

Run backend tests from the `backend/` directory with its virtual environment
active:

```bash
cd backend
source .venv/bin/activate
pytest -q
cd ..
```

Run frontend tests:

```bash
cd frontend
CI=true yarn test --watchAll=false
cd ..
```

Backend tests cover authentication and MFA, session/state access, permit
validation, site/vendor boundaries, audit access, and document storage/access.
Frontend tests cover storage behavior.

## Production checklist

- Replace or disable all demo accounts and credentials.
- Configure unique random `JWT_SECRET` and `MFA_ENCRYPTION_KEY` values.
- Use a MongoDB replica set or sharded cluster that supports transactions;
  the single-node Compose service is for development only.
- Restrict API/database network access, use HTTPS, and set `CORS_ORIGINS` to
  trusted frontend origins.
- Plan backups and recovery for MongoDB and document storage.
- Do not put secrets in frontend `REACT_APP_*` variables; these values are
  included in the frontend build.
