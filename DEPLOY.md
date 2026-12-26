# Deploying GreenPlate

Backend (API + Postgres) goes to **Render**. Frontend (`web/`) goes to **Vercel**.
Deploy the backend first, because the frontend needs its URL.

## 1. Push the repo to GitHub

```bash
git add -A
git commit -m "GreenPlate upgrade"
git push origin main
```

## 2. Create the backend on Render (Blueprint)

1. Open https://dashboard.render.com → **New** → **Blueprint**.
2. Select the GitHub repo. Render reads `render.yaml` and proposes:
   - `greenplate-api`: a Python web service with `rootDir: api`.
   - `greenplate-db`: a free Postgres database. Its connection string is injected as `DATABASE_URL` automatically.
3. Click **Apply**. Render asks for the values marked `sync: false`:
   - `GEMINI_API_KEY`: from https://aistudio.google.com/apikey
   - `GROQ_API_KEY`: from https://console.groq.com/keys (optional; a template summary is used without it)
   - `CORS_ORIGIN`: leave for now, or enter `http://localhost:3000`. You will update it in step 4.
4. Wait for the build to finish, then open `https://<your-service>.onrender.com/health`.
   You should see `"status": "ok"`, `"gemini_key_set": true` and `"database_set": true`.

Notes on Render's free plan:
- The service sleeps after about 15 minutes idle. The first request afterwards takes around a minute. The UI already warns about this.
- Free Postgres expires after 30 days on the free tier. Upgrade or export before then.

## 3. Deploy the frontend on Vercel

1. https://vercel.com/new → import the same repo.
2. Set **Root Directory** to `web`. Framework preset: Next.js.
3. Add an environment variable:
   - `NEXT_PUBLIC_API_URL` = `https://<your-service>.onrender.com` (no trailing slash)
4. Deploy. Note the URL, e.g. `https://greenplate-xyz.vercel.app`.

`NEXT_PUBLIC_*` variables are baked in at build time. If you change this value later, redeploy.

## 4. Allow the frontend in CORS

In Render → `greenplate-api` → **Environment**, set:

```
CORS_ORIGIN=https://greenplate-xyz.vercel.app,http://localhost:3000
```

Save. Render restarts the service automatically.

## 5. Check end to end

1. Open the Vercel URL. The header should show **API online**.
2. Upload a receipt photo and press **Scan receipt**.
3. If the header says **API offline** or the scan fails with a CORS error, the cause is almost always step 3 (wrong `NEXT_PUBLIC_API_URL`) or step 4 (missing Vercel origin in `CORS_ORIGIN`).

## Local development

```bash
# API
cd api
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # fill in GEMINI_API_KEY
uvicorn main:app --reload --port 8000

# Web (new terminal)
cd web
cp .env.example .env.local    # NEXT_PUBLIC_API_URL=http://localhost:8000
npm install
npm run dev                   # http://localhost:3000
```

Without `DATABASE_URL`, baskets are kept in memory, which is fine for local work.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `503 Server is missing GEMINI_API_KEY` | Add the key in Render → Environment, then redeploy. |
| Browser CORS error | Add the exact Vercel origin (no trailing slash) to `CORS_ORIGIN`. |
| First scan takes ~60 s | Normal on the free plan (cold start). Upgrade the plan to avoid it. |
| `502 Could not read this receipt` | Model or network error. Check Render logs; try a sharper photo. |
| Frontend still calls localhost | `NEXT_PUBLIC_API_URL` was not set at build time. Set it and redeploy on Vercel. |
