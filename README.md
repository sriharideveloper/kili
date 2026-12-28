# kili · Pulse — Live Operations Brain for Indian SMBs & Freelancers (BYOK)

An ultra-simple, local-first **Live Operations Brain** for Indian medium/small businesses & freelancers — fuse your **Company Records (CSV/ledger)** + **Shop Camera / CCTV (`Clef 27B` + `gemma4`)** + **Voice (`Saaras v4` + `Bulbul v3` + Simli lip-sync)**. Just ask *"How's my shop today?"* — **kili** finds every leak, ranks flaws by exact ₹ impact, and gives 1-click **WhatsApp / Gmail** fixes.

## Features
- **Flagship `Pulse` (Live 3-Stream Brain)** — drop any `.csv` ledger/freelance tracker (or click **Shop** / **Freelance** live presets), turn on your **Live Shop Camera / CCTV** (or upload a photo), and ask one plain-English/Indian-language question.
- **Deterministic ₹ Math + Zero Hallucinations** — Node.js computes exact overdue receivables, low-margin SKUs, waste/shrinkage, and freelance scope creep *before* calling the LLM.
- **Multimodal Shop-Floor Radar** — **`Clef 27B`** detects `peak_busy / steady_normal / empty_slow / issue_detected` with calibrated attention probabilities; **`gemma4`** reads queues, clutter, shelves, or safety hazards.
- **Flagship `Business Desk`** — turn messy overdue invoices, supplier quotes, GST bills, or angry customer complaints into calibrated risk scores, exact ₹/GST math tables, ready-to-send **WhatsApp / Gmail drafts**, and **real downloadable HTML (print-to-PDF) invoices, quotes & CSV spreadsheets**.
- **6 Real Sarvam Models in One Workflow** — **`Sarvam Prism`** (~300ms calibrated category/urgency/₹-risk/churn triage), **`Clef 27B`** multimodal bill/screenshot red-flag detection, **`gemma4`** OCR extraction, **`glm5.3-flash`** (fast default) / **`deepseekv4.1-flash-1214`** (deep negotiation math), **`Bulbul v3`** TTS, and **`Saaras v4`** STT.
- **4 One-Click Indian SMB Demo Cases** — Overdue B2B Payment (`₹1,85,000`), Packaging Vendor Quote Comparison (MOQ/Freight/GST), Angry D2C Refund & Review Threat, and 120-Unit Corporate Gift Quote.
- **Persistent Business Profile** — stores your business name, industry, reply tone, and GST/payment/refund policies so every draft & invoice stays on-policy.
- **Round Talking Avatar Orb / Minimal Aura Halo** — switch anytime between a circular talking portrait (with **Simli real-time WebRTC hyperreal lip-sync**, defaults **Lina** & **Mateo**) or a distraction-free **kinetic emerald Aura/Halo orb**.
- **Auto Pop-Out Floating Capsule** — uses Chrome/Edge `Document Picture-in-Picture` so your Chief of Staff floats beside Gmail, WhatsApp Web, Tally, or Excel (toggleable anytime).
- **Chief of Staff Chat & `Workspace`** — multi-step ReAct agent with **warm persistent PowerShell worker**, live file/code execution, explicit browser routing (`Chrome`/`Brave`/`Edge`), IDE launching, saved invoices/CSVs/playbooks, and **`Screen Guide`** optional helper.
- **Built-In Safety Net** — risk-classified shell commands, **in-chat Approval Cards** (`Approve & Run` / `Cancel`), `Strict Ask` toggle, hard-blocked secrets/destructive paths, and timed **Action Audit Log**.
- **19 Indian & World Languages** — all **11 Indian languages** natively via **`Bulbul v3` + `Saaras v4`** (`en-IN`, `hi-IN`, `ml-IN`, `ta-IN`, `te-IN`, `kn-IN`, `bn-IN`, `mr-IN`, `gu-IN`, `pa-IN`, `od-IN`) plus **8 World languages** (`en-US`, `es-ES`, `fr-FR`, `de-DE`, `ja-JP`, `ko-KR`, `pt-BR`, `ar-SA`).
- **Sleek Youthful Voices** — defaults to **`Ritu`** (female) & **`Aditya`** (male) from verified `Bulbul v3` speakers.

## Quick Start (BYOK — 60 Seconds)

**Requirements:** Node.js `20.9+` (Python + Pillow optional for native Win32 helpers).

**Windows PowerShell 5.1:**
```powershell
git clone https://github.com/sriharideveloper/kili; cd kili; npm install; npm run build; npm start
```

**macOS / Linux / Bash:**
```bash
git clone https://github.com/sriharideveloper/kili && cd kili && npm install && npm run build && npm start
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
