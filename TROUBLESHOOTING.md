# Troubleshooting e-Permit

## Login shows "Failed to fetch"

This message usually means the browser could not reach the API. It is different
from an invalid username or password, which should return an API error.

### 1. Check that the backend and database are running

From the repository root:

```bash
docker compose ps
curl -i http://localhost:8000/api/health
```

The health endpoint should return HTTP `200` and
`{"status":"ok","database":"connected"}`. If MongoDB is stopped, start it:

```bash
docker compose up -d mongodb
```

If the backend is stopped, open a terminal and run:

```bash
cd backend
uvicorn server:app --reload --host 0.0.0.0 --port 8000
```

### 2. Use the frontend's API proxy

In a second terminal, start the frontend in backend mode:

```bash
cd frontend
REACT_APP_STORAGE_MODE=backend yarn start
```

Then open the frontend at `http://localhost:3000` (or its forwarded port URL
in Codespaces). The frontend development server proxies `/api` requests to
`http://localhost:8000`.

Check the proxy from the repository environment:

```bash
curl -i http://localhost:3000/api/health
```

It should return the same healthy response as the backend health endpoint.
When using Codespaces or another remote workspace, this same-origin proxy is
important: `localhost` in the user's browser refers to the user's computer,
not the remote workspace.

### 3. Check the API URL setting

For local development with the frontend proxy, do **not** set
`REACT_APP_API_URL`. If it is set to `http://localhost:8000`, browser requests
may go to the wrong computer in Codespaces and fail.

If you change frontend environment variables, stop and restart the frontend
development server; these variables are read when it starts.

Use an explicit `REACT_APP_API_URL` only when the browser can directly reach
that API address and the backend allows the frontend origin in its CORS
configuration. For a deployed frontend, configure its API URL to the deployed
API address rather than `localhost`.

### 4. If it still fails

1. Reload the frontend after restarting it.
2. Open `http://localhost:3000/api/health` locally, or the forwarded frontend
   origin followed by `/api/health` in Codespaces.
3. If the response is unhealthy, check the backend terminal and MongoDB status.
4. If health works but login still fails, inspect the browser's Network tab
   for the `/api/auth/login` request and check the backend terminal for its
   response. Do not share passwords, tokens, or secret environment values when
   asking for help.

To stop the development servers, press `Ctrl+C` in their terminals. To stop
MongoDB without deleting its data, run `docker compose stop mongodb`. Avoid
`docker compose down -v` if you want to keep the database volume.
