# Sona Deployment (Cloudflare Pages + Render + GitHub CI)

Production architecture:
- **Frontend**: `frontend/` hosted on **Cloudflare Pages** → `https://sona.yechim.tech` (`suno-voice.pages.dev`)
- **Backend**: `backend/` running FastAPI + WebSocket (`uvicorn`) via root `Dockerfile` on **Render** → `https://suno-voice.onrender.com`
- **CI**: [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs backend `pytest` and frontend `tsc --noEmit` + `npm run build` on every push/PR to `main`.
- **CD**: Native Git auto-deploy on both **Cloudflare Pages** and **Render** whenever `main` is updated.

## Environment Variables

### Render (Backend)
- `GROQ_API_KEY`: Groq API key (`gsk_...`)
- `SONA_CORS_ORIGINS`: `https://sona.yechim.tech,https://suno-voice.pages.dev`

### Cloudflare Pages (Frontend)
- **Build command**: `cd frontend && npm ci && npm run build`
- **Build output directory**: `frontend/dist`
- `VITE_API_BASE_URL`: `https://suno-voice.onrender.com`
