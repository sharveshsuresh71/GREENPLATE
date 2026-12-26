# GreenPlate web

## Local run

```bash
cd web
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. The API must be running on port 8000.

## Deploy (Vercel)

1. vercel.com → Add New → Project → import the GitHub repo.
2. Set **Root Directory** to `web`. Framework preset: Next.js.
3. Environment variable: `NEXT_PUBLIC_API_URL` = your Render URL (no trailing slash).
4. Deploy. Then add the Vercel URL to Render's `CORS_ORIGIN` and redeploy the API.
