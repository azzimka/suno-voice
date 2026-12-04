# Sona — Agent Instructions

## Release Versioning (Mandatory on Every `git push`)

The app displays its version (`vX.Y.Z`) at the bottom of the screen from `frontend/package.json` (`__APP_VERSION__` in `frontend/vite.config.ts`).

- **Bump ONLY when pushing to `origin/main`** (never bump on local-only commits that are not being pushed).
- Before running `git push origin main`, always run:
  ```bash
  cd frontend && npm run bump
  ```
  This automatically increments the version in `frontend/package.json` and `frontend/package-lock.json` using intuitive base-10 rollover (`0.0.1` → `0.0.2` → ... → `0.0.9` → `0.1.0` → ... → `0.9.9` → `1.0.0`).
- Stage `frontend/package.json` and `frontend/package-lock.json` in the commit being pushed, and mention the new version (e.g. `v0.0.2`) in the commit message / reply.

## Pre-Push Checks & Safety

- Never `git push` until the user explicitly asks to push.
- Never commit or log `.env`, API keys (`GROQ_API_KEY`, `DEEPGRAM_API_KEY`), or Firebase service account credentials.
- Before pushing, verify:
  - Backend tests: `cd backend && ./.venv/bin/python -m pytest -v`
  - Frontend build: `cd frontend && npx tsc --noEmit && npm run build`
