# kili — Open Skydive & AI Body-Doubling Companion (BYOK)

A sleek, local-first **body-doubling AI companion + autonomous desktop agent** inspired by **zero.university**'s architectural light aesthetic. Anyone can clone, run, and bring their own API keys in under 60 seconds.

## Features
- **Round Talking Avatar Orb / Minimal Aura Halo** — switch anytime between a circular talking portrait (with **Simli real-time WebRTC hyperreal lip-sync**, defaults **Lina** & **Mateo**) or a distraction-free **kinetic emerald Aura/Halo orb**.
- **Auto Pop-Out Floating Capsule** — uses Chrome/Edge `Document Picture-in-Picture` so your companion floats beside VS Code, Chrome, or Figma (toggleable anytime).
- **Body-Doubling Focus System** — 1-Thing Focus Anchor, shrinking visual timer ring (`5m / 10m / 25m`), XP streak chimes, and **`Sarvam Prism`** Safe Tangent Parking Lot.
- **Deep Multi-Step ReAct Agent** — `Auto` (`glm5.3-flash`), `Deep` (`deepseekv4.1-flash-1214`), `Fast` (`sarvam-105b-conversations`) with **warm persistent PowerShell worker**, live file/code execution, explicit browser routing (`Chrome`/`Brave`/`Edge`), IDE launching (`VS Code`/`Antigravity`), MS Paint drawing, and auto desktop vision (`gemma4`).
- **Open Skydive Desktop Control (`Desktop` tab)** — 2-stage **`Clef 27B`** spatial grounding heatmaps, blue AI cursor, `Guide` / `Ask` / `Act` safety policies, step replay filmstrip, playbooks, and global **`Esc`** kill-switch.
- **Built-In Safety Net** — risk-classified shell commands, **in-chat Approval Cards** (`Approve & Run` / `Cancel`), `Strict Ask` toggle, hard-blocked secrets/destructive paths, and timed **Action Audit Log**.
- **19 Indian & World Languages** — all **11 Indian languages** natively via **`Bulbul v3` + `Saaras v4`** (`en-IN`, `hi-IN`, `ml-IN`, `ta-IN`, `te-IN`, `kn-IN`, `bn-IN`, `mr-IN`, `gu-IN`, `pa-IN`, `od-IN`) plus **8 World languages** (`en-US`, `es-ES`, `fr-FR`, `de-DE`, `ja-JP`, `ko-KR`, `pt-BR`, `ar-SA`).
- **Sleek Youthful Voices** — defaults to **`Ritu`** (female) & **`Aditya`** (male) from verified `Bulbul v3` speakers.

## Quick Start (BYOK — 60 Seconds)

**Requirements:** Node.js `20.9+` (Python + Pillow optional for native Win32 screen control & MS Paint drawing).

```bash
git clone https://github.com/sriharideveloper/kili
cd kili
npm install
npm run build
npm start
```

Open **http://localhost:4173**.
- If no `.env` key is detected, **kili** automatically opens a clean **BYOK Setup Wizard** — paste your **`SARVAM_API_KEY`** (and optional **`SIMLI_API_KEY`**) directly in the browser!
- Or copy `.env.example` → `.env` for persistent server-side keys (never commit `.env`).

## Security & Keys
- API keys never get baked into source code or git.
- `SIMLI_API_KEY` stays server-side via `POST /api/simli-token` (or session BYOK header).
- All mutating/destructive shell commands require explicit user approval; `.env` reads and catastrophic system commands are hard-blocked.
- Press **`Esc`** anytime (or click **`Kill All`** inside **Safety**) to halt running workers and desktop control instantly.

## Installing Without Windows Smart App Control / SmartScreen Warnings
Unsigned `.exe` installers (PyInstaller / Electron / Tauri) get flagged by Windows SmartScreen and Smart App Control until signed with a paid OV/EV code-signing certificate (e.g., **Azure Trusted Signing**). To let **anyone** install & use `kili` cleanly with **zero warnings**:
1. **1-Click PWA Install (Hosted, Zero Warnings):** Open [kili-seven.vercel.app](https://kili-seven.vercel.app) in Chrome/Edge → click **`Install App`** (adds kili to your Desktop/Start Menu/Dock, auto-updates, BYOK). Works immediately with **Browser Screen Share** (`getDisplayMedia`).
2. **Signed Open-Source Local Runtime (Full Win32 Control):** Run directly on the officially signed `Node.js` binary (`npm install && npm start`). Because it runs readable `.mjs` scripts under signed `node.exe`, **Smart App Control does not flag an unknown executable.**
