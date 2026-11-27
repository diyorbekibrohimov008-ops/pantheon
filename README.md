# Pantheon

A private, local-first reading room and roundtable studio grounded in the primary works of **130 historical thinkers** across **11 disciplines** (Philosophy & Ethics, Power, Strategy, Economics & Capital, Science, Psychology, Literature, Mathematics, History, Law & Governance, and Polymathy).

Every thinker speaks strictly from their own indexed primary texts with side-by-side margin citations (and an inline original-language toggle for translated works). **All chats remain 100% private and local on your device** — zero third-party AI API keys, zero cloud telemetry, and zero server-side chat collection.

---

## Features

- **Solo & Multi-Thinker Discussion Rooms:** Talk one-on-one with any thinker (or let Pantheon auto-route to the strongest library match), or open a **Discussion Room** where the best minds for your question gather dynamically (no 3-person cap), stream sequential arguments, rebut each other by name, and hand the floor back to you.
- **Full Roundtable Participation:** Click any thinker to `@mention` them, tag an unseated `@Name` to invite them into the debate immediately, trigger **Another round** for autonomous debate, **+ Invite** or **× Remove** participants anytime, or upgrade any solo chat into a room in place.
- **50/50 Split Sidebar & Local Archive:** Separate scrollable sections for **Discussion Rooms** and **Solo Chats**, search/rename/edit-and-branch, plus an optional local disk vault (`~/Documents/Pantheon-Archive`) when self-hosted locally.
- **Zero-Key AI Backends:**
  - **Local Ollama** (`http://127.0.0.1:11434`) — fastest, private GPU/CPU inference with any model you pull.
  - **Browser WebGPU (WebLLM)** — runs open-weight models directly inside Chrome/Edge offline.
  - **Direct Library (Zero AI)** — instant semantic/lexical primary-source passage lookup with verbatim citations.
- **Local Voice Mode (Solo Chats):** On-device Web Audio VAD, Whisper speech-to-text, and Kokoro / browser speech synthesis with barge-in support.
- **Corpus Pipeline & Android Companion:** Includes a reproducible Python primary-source builder (`pipeline/` + `corpus/manifests/`) and an optional Kotlin/Compose Android companion (`android/`).

---

## Ollama Setup (Required for Local AI Inference)

To run full conversational replies locally on your machine with **Ollama**, you need to install Ollama and download a model of your choice:

1. **Install Ollama:** Download from [https://ollama.com](https://ollama.com).
2. **Download a model:** Pick any open-weight model that fits your hardware from the [Ollama library](https://ollama.com/library), for example:
   ```bash
   ollama pull qwen3:8b
   # or a lighter model:
   ollama pull gemma3:4b
   # or any other Ollama model tag you prefer
   ```
3. **Allow local browser requests (optional, if accessing Pantheon from a hosted URL such as Vercel):**
   - **macOS / Linux:**
     ```bash
     OLLAMA_ORIGINS="*" ollama serve
     ```
   - **Windows (PowerShell):**
     ```powershell
     [Environment]::SetEnvironmentVariable("OLLAMA_ORIGINS", "*", "User")
     # Then restart Ollama
     ```
4. **Select your model in Pantheon:** Open **Settings** (`/settings`) → **Local Ollama**, choose a preset or enter the exact model tag you pulled, and save.

> **No GPU / no Ollama yet?** You can still use Pantheon immediately via **Direct Library (Quotes only)** for verbatim primary-source citations, or switch to **Browser WebGPU** in Settings to run an open-weight model directly inside Chrome/Edge.

---

## Running Locally

```bash
git clone https://github.com/diyorbekibrohimov008-ops/pantheon.git
cd pantheon/web
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Building Primary-Source Libraries (Optional)

The repository contains all 130 persona profiles and public-domain corpus manifests (`corpus/manifests/`). To build the local embedded passage libraries on your machine:

```bash
cd pipeline
pip install -e .
python -m pantheon_corpus build --all
python -m pantheon_corpus router
node ../web/scripts/copy-library.ts
```

See [docs/self-hosting.md](docs/self-hosting.md) for Docker, Windows launcher, and environment variable documentation.

---

## Privacy & Local Data

- **Chats stay strictly on your device** (browser IndexedDB, plus local `~/Documents/Pantheon-Archive` only when running the local Node server on your own machine).
- No personal chats, tokens, or local environment files are stored in this repository or persisted on hosted deployments.

---

## Project Structure

- `web/` — Next.js 16 + React 19 + Tailwind CSS v4 reading room, Discussion Room engine, Voice Mode, and local RAG retrieval
- `pipeline/` — Python corpus fetcher, chunker, bilingual translator, and vector indexer
- `corpus/manifests/` — Public-domain work manifests for the 130 thinkers
- `launcher/` — Optional Windows desktop launcher scripts
- `android/` — Optional native Kotlin / Jetpack Compose companion app
- `docs/` — Self-hosting & deployment documentation
