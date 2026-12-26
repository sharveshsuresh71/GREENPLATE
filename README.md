# GreenPlate

Upload a grocery receipt. An AI agent scores the basket for health (sugar, sodium, ultra-processed food) and carbon footprint, then suggests same-or-cheaper swaps.

## Layout

- `api/`: FastAPI service (deploys to Render via `render.yaml`)
- `web/`: Next.js frontend (deploys to Vercel)

## Local run

```bash
cd api
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn main:app --reload --port 8000
```

Check: `curl localhost:8000/health`

## Deploy (Render)

1. Push this repo to GitHub.
2. Render dashboard → New → Blueprint → select the repo. It reads `render.yaml` and creates the web service and Postgres.
3. Set `GROQ_API_KEY`, `GEMINI_API_KEY` and `CORS_ORIGIN` (your Vercel URL) in the service's environment.
4. Hit `https://<service>.onrender.com/health` to confirm.
