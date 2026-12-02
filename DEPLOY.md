# Sona Deployment Guide (Cloudflare Pages + Google Cloud Run + Firestore + GitHub Actions CI/CD)

Architecture:
- **Frontend**: `frontend/` deployed as static assets to **Cloudflare Pages** (`https://...`)
- **Backend**: `backend/` running FastAPI + WebSocket (`uvicorn`) on **Google Cloud Run** (`https://...` & `wss://...`)
- **Database**: **Cloud Firestore** (Native mode) — automatically enabled on Cloud Run (`K_SERVICE` / `SONA_DB_BACKEND=firestore`), while local dev & tests continue using SQLite (`SONA_DB_BACKEND=sqlite`)
- **CI/CD**: GitHub Actions in `.github/workflows/`

---

## 1. Google Cloud Project + Firestore + Secret Manager (One-Time Setup)

1. In [Google Cloud Console](https://console.cloud.google.com/), create/select a project and link your Billing account (required to enable Cloud Run; stays within free tier for personal/low-traffic usage).
2. Enable the required APIs:
   ```bash
   gcloud services enable \
     run.googleapis.com \
     cloudbuild.googleapis.com \
     artifactregistry.googleapis.com \
     firestore.googleapis.com \
     secretmanager.googleapis.com
   ```
3. Create the Firestore database in **Native mode** (choose a region near your Cloud Run region, e.g. `eur3` or `nam5`):
   ```bash
   gcloud firestore databases create --location=eur3 --type=firestore-native
   ```
4. Store your Groq API key in Secret Manager:
   ```bash
   printf '%s' "gsk_YOUR_KEY" | gcloud secrets create GROQ_API_KEY --data-file=-
   ```
5. Create a deploy Service Account for GitHub Actions and grant it permissions:
   ```bash
   PROJECT_ID=$(gcloud config get-value project)
   gcloud iam service-accounts create sona-deployer --display-name="Sona GitHub Deployer"
   SA_EMAIL="sona-deployer@${PROJECT_ID}.iam.gserviceaccount.com"

   for ROLE in roles/run.admin roles/iam.serviceAccountUser roles/cloudbuild.builds.editor roles/artifactregistry.writer roles/storage.admin; do
     gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:${SA_EMAIL}" --role="$ROLE"
   done

   # Allow Cloud Run runtime service account to read GROQ_API_KEY & access Firestore
   PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')
   COMPUTE_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"
   gcloud secrets add-iam-policy-binding GROQ_API_KEY --member="serviceAccount:${COMPUTE_SA}" --role="roles/secretmanager.secretAccessor"
   gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:${COMPUTE_SA}" --role="roles/datastore.user"

   # Export JSON key for GitHub Secret GCP_SA_KEY
   gcloud iam service-accounts keys create gcp-sa-key.json --iam-account="$SA_EMAIL"
   ```
   *(Copy the contents of `gcp-sa-key.json` into GitHub Secret `GCP_SA_KEY`, then delete `gcp-sa-key.json` locally!)*

---

## 2. Cloudflare Pages (Frontend)

Create a Cloudflare Pages project (e.g. `sona-voice`) in the Cloudflare Dashboard or via `wrangler pages project create sona-voice`.

---

## 3. GitHub Repository Secrets & Variables

In your GitHub repository → **Settings → Secrets and variables → Actions**:

### Repository Variables (`Vars`)
| Name | Example |
|---|---|
| `CLOUD_RUN_SERVICE` | `sona-backend` |
| `CLOUD_RUN_REGION` | `europe-west1` |
| `SONA_CORS_ORIGINS` | `https://sona-voice.pages.dev` |
| `VITE_API_BASE_URL` | `https://sona-backend-xxxxxx-ew.a.run.app` *(from Cloud Run after first backend deploy)* |
| `CF_PAGES_PROJECT_NAME` | `sona-voice` |

### Repository Secrets (`Secrets`)
| Name | Description |
|---|---|
| `GCP_SA_KEY` | JSON key of `sona-deployer` Service Account |
| `CLOUDFLARE_API_TOKEN` | Cloudflare API token with **Cloudflare Pages: Edit** permission |
| `CLOUDFLARE_ACCOUNT_ID` | Your Cloudflare Account ID |

---

## 4. Deploy Order

1. Push to `main` → `Deploy Backend (Google Cloud Run)` deploys the FastAPI service and outputs its `https://...run.app` URL.
2. Put that URL into GitHub Variable `VITE_API_BASE_URL`, then re-run `Deploy Frontend (Cloudflare Pages)` (or push any frontend change).
3. From then on, every push to `main` automatically runs CI tests and deploys whichever side changed!
