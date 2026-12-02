# Sona Deployment Guide (Cloudflare Pages + Hugging Face Spaces + Namecheap + GitHub Actions CI/CD)

Architecture:
- **Frontend**: `frontend/` deployed to **Cloudflare Pages** with your **Namecheap** custom domain (`https://yourdomain.com`)
- **Backend**: `backend/` running FastAPI + WebSocket (`uvicorn`) on **Hugging Face Spaces (Docker SDK)** (`https://<user>-<space>.hf.space` & `wss://...`)
- **CI/CD**: GitHub Actions in `.github/workflows/`

---

## 1. Hugging Face Space (Backend — 100% Free, No Card)

1. Go to https://huggingface.co/new-space
   - **Space name**: `sona-voice`
   - **Select the Space SDK**: **Docker** → **Blank**
   - **Visibility**: Private or Public
   - Click **Create Space**
2. Inside the Space → **Settings → Variables and secrets**:
   - **New secret**: `GROQ_API_KEY` = `gsk_...`
   - **New variable**: `SONA_CORS_ORIGINS` = `https://yourdomain.com,https://www.yourdomain.com,https://sona-voice.pages.dev`
3. Create an Access Token at https://huggingface.co/settings/tokens (**Write** permission) for GitHub Secret `HF_TOKEN`.

Your backend URL will be:
`https://<your-hf-username>-sona-voice.hf.space`

---

## 2. Namecheap Domain → Cloudflare + Cloudflare Pages (Frontend)

1. In Cloudflare Dashboard → **Add a site** → enter your Namecheap domain (Free plan).
2. Cloudflare will give you 2 nameservers (e.g. `xxx.ns.cloudflare.com`).
3. In Namecheap → **Domain List → Manage → Nameservers** → select **Custom DNS** and paste those 2 Cloudflare nameservers.
4. In Cloudflare Dashboard → **Workers & Pages → Create → Pages** (project name e.g. `sona-voice`).
5. Under **Custom domains** in your Pages project, add `yourdomain.com` (Cloudflare sets DNS + HTTPS automatically).
6. Create a Cloudflare API Token (**Cloudflare Pages: Edit** permission) and copy your **Account ID**.

---

## 3. GitHub Repository Secrets & Variables

In https://github.com/azzimka/suno-voice/settings/secrets/actions:

### Repository Variables (`Vars`)
| Name | Example |
|---|---|
| `HF_SPACE_ID` | `azzimka/sona-voice` |
| `VITE_API_BASE_URL` | `https://azzimka-sona-voice.hf.space` |
| `CF_PAGES_PROJECT_NAME` | `sona-voice` |

### Repository Secrets (`Secrets`)
| Name | Description |
|---|---|
| `HF_TOKEN` | Hugging Face Access Token with **Write** permission |
| `CLOUDFLARE_API_TOKEN` | Cloudflare API token with **Cloudflare Pages: Edit** permission |
| `CLOUDFLARE_ACCOUNT_ID` | Your Cloudflare Account ID |
