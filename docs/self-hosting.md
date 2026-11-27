# Self-Hosting & Deployment Guide

Pantheon runs on **Vercel** (browser WebGPU + Vercel Blob libraries) or **self-hosted** on your laptop or **Oracle Cloud VM** (Docker or Node.js + Ollama/vLLM/llama.cpp). Zero third-party AI API keys are required in any mode.

---

## 1. Environment Variables

| Variable | Required | Purpose |
|---|---|---|
| `APP_PASSWORD` | Yes (production) | Password required at `/login` to unlock the reading room, `/library/*`, and `/api/llm`. |
| `AUTH_SECRET` | Recommended | Random 32+ character signing secret for session cookies (defaults to `APP_PASSWORD` if omitted). |
| `LIBRARY_SOURCE` | Optional | `local` (default; reads `web/library-data` or `../library`) or `blob` (Vercel Blob). |
| `BLOB_READ_WRITE_TOKEN` | Only for `blob` | Vercel Blob token for `scripts/upload-library.ts`. |
| `LIBRARY_BLOB_PREFIX` | Only for `blob` | Random prefix (e.g. 32 hex chars) used when uploading private libraries. |
| `LIBRARY_BLOB_BASE_URL` | Only for `blob` | Blob store origin printed by `scripts/upload-library.ts`. |
| `LLM_REMOTE_URL` | Optional | OpenAI-compatible base URL of your Oracle VM (e.g. `https://llm.yourdomain.com/v1`). |
| `LLM_REMOTE_MODEL` | Optional | Model name served by your remote backend (e.g. `qwen3:14b`). |

---

## 2. Local Offline Mode (Desktop / Laptop GPU)

### Option A: Browser WebGPU (zero extra setup)
1. Open Pantheon in Chrome or Edge.
2. Open **Libraries on this device** (`/offline`) and click **Download all libraries** plus **Cache search & voice models** and **Cache browser language model**.
3. Disconnect from the internet — Pantheon remains fully functional offline using your local libraries, WebLLM, Whisper, and Kokoro.

### Option B: Local Ollama (`http://localhost:11434`)
Running Ollama natively on your machine gives faster inference and avoids GPU memory contention with Whisper:

```powershell
# Allow your Pantheon URL (or localhost) to call local Ollama from the browser:
[Environment]::SetEnvironmentVariable("OLLAMA_ORIGINS", "https://your-pantheon.vercel.app,http://localhost:3000", "User")
# Restart Ollama, then pull Qwen3 8B:
ollama pull qwen3:8b
```

In Pantheon **Settings** (`/settings`), select **Local Ollama on this laptop** (`http://localhost:11434/v1`, model `qwen3:8b`).

---

## 3. Oracle Cloud VM Hosting

### Case A: Oracle GPU VM (12–24 GB VRAM)
1. Install Ollama (or vLLM):
   ```bash
   curl -fsSL https://ollama.com/install.sh | sh
   ollama pull qwen3:14b
   ```
2. Expose Ollama over HTTPS with **Caddy** (only behind an internal firewall or shared bearer/IP allowlist):
   ```caddyfile
   llm.yourdomain.com {
       reverse_proxy 127.0.0.1:11434
   }
   ```
3. In Vercel (or your Pantheon container), set:
   ```
   LLM_REMOTE_URL=https://llm.yourdomain.com/v1
   LLM_REMOTE_MODEL=qwen3:14b
   ```
4. Select **Remote self-hosted server (Oracle VM proxy)** in Pantheon Settings.

### Case B: Oracle Always-Free Ampere ARM VM (CPU-only, up to 24 GB RAM)
On a CPU-only ARM instance, inference runs at ~3–8 tokens/sec — suitable for **text chat** with a compact 3B–4B quantized model (voice mode is best run on your laptop via WebGPU or local Ollama):
```bash
curl -fsSL https://ollama.com/install.sh | sh
ollama pull qwen3:4b
```
You can also host the entire Pantheon Next.js app directly on the Oracle VM using Docker:
```bash
cd web
node scripts/copy-library.ts
docker build -t pantheon .
docker run -d --name pantheon -p 3000:3000 \
  -e APP_PASSWORD="choose-a-strong-password" \
  -e AUTH_SECRET="$(openssl rand -hex 32)" \
  -e LIBRARY_SOURCE=local \
  -e LLM_REMOTE_URL="http://host.docker.internal:11434/v1" \
  -e LLM_REMOTE_MODEL="qwen3:4b" \
  pantheon
```
Put Caddy in front of port `3000` for automatic TLS (`yourdomain.com { reverse_proxy 127.0.0.1:3000 }`).

---

## 4. Vercel Deployment

```bash
cd web
npx vercel link
# Set APP_PASSWORD, AUTH_SECRET, LIBRARY_SOURCE=blob, LIBRARY_BLOB_PREFIX, BLOB_READ_WRITE_TOKEN
node scripts/upload-library.ts
# Set LIBRARY_BLOB_BASE_URL printed by the upload script
npx vercel deploy --prod
```

---

## 5. Adding Your Own Private Books (BYO Texts)

Drop `.txt`, `.md`, `.pdf`, or `.epub` files you own into `corpus/private/<persona-id>/` (for example `corpus/private/turing/` or `corpus/private/paul-graham/`), then rebuild that persona and regenerate the router:

```powershell
$env:PYTHONPATH = "pipeline"
python -m pantheon_corpus build turing
python -m pantheon_corpus router
python -m pantheon_corpus report
```
Then run `node web/scripts/copy-library.ts` (for self-hosting) or `node web/scripts/upload-library.ts` (for Vercel).
