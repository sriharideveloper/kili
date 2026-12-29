# kili — AI Business Chief of Staff for Indian SMBs & Freelancers

**Live App:** [https://kili-seven.vercel.app](https://kili-seven.vercel.app) · **Track:** *Save More Money (Resolution 03)* / *Open Initiative*

A calm, zero-clutter **AI Chief of Staff** for Indian shop owners, D2C founders, agencies, and freelancers. Built on **Sarvam AI** in **11 native Indian languages**, styled in an architectural light aesthetic, with **real Upstash Redis persistence**, **multi-company isolation**, and **strict BYOK support**.

---

## What It Does
- **Pulse (Daily Health Check):** Ask *"How's my shop today?"* or *"Who owes me money?"* — deterministic Node.js math checks every row *before* calling the LLM, then ranks concrete leaks by exact **₹ impact** with 1-click **Mark Fixed**, **Copy WA**, **WhatsApp Share (`wa.me`)**, and **Gmail Draft** buttons.
- **Records (Real Database):** Full persistent CRUD ledger backed by **Upstash Redis** (or atomic local `.kili_db.json` for zero-setup open-source runs). Upload CSVs, load editable Shop / Freelance samples, mark overdue bills **Paid**, and track **₹ Recovered** + scan history.
- **Multi-Company Under One Account:** Manage up to **10 isolated companies** from the header dropdown (separate DB partition per company, shared daily account quota).
- **Invoices & Quotes:** 4 one-click Indian SMB workflows (overdue B2B chasing, 2-vendor quote comparison with MOQ/freight/GST, D2C refund/review protection, corporate bulk quote) generating real **print-ready HTML/PDF quotations** and **CSV spreadsheets**.
- **Assistant & Voice (11 Indian Languages):** Crisp spoken executive briefs via **`Bulbul v3`**, hands-free **`Saaras v4`** voice input, optional **Simli WebRTC** talking avatar (**100% BYOK**), and minimalist **Aura/Halo** orb mode.
- **Token-Efficient by Design:**
  - **SHA-256 fingerprint cache:** repeat unchanged Pulse scans return in **~6ms using 0 tokens**.
  - **Flagged-row digest:** sends only deterministic anomalies + compact flagged rows (not raw CSV dumps).
- **Simple, Honest UX:** Technical details (DB store, tokens saved, model latencies, Sarvam Prism confidence %) live neatly inside clickable **`(i)`** info popovers so non-tech business owners only see what matters.

---

## Sarvam AI Stack Used
| Sarvam Product | Role inside `kili` |
|---|---|
| **Sarvam Prism** | Calibrated Decisions API (`healthPct`, `bleedRiskPct`, `urgencyPct`, `topFocus`) |
| **Token Factory (`glm5.3-flash`, `deepseekv4.1-flash-1214`, `gemma4`)** | Fast ₹/GST analysis, deep negotiation math, bill/document OCR & Assistant reasoning |
| **Sarvam 105B (`sarvam-105b-conversations`)** | Low-latency conversational follow-ups |
| **Bulbul (`bulbul:v3`)** | Natural Indian-language voice briefings (defaults: `Ritu` & `Aditya`) |
| **Saaras (`saaras:v4`)** | Hands-free codemix speech-to-text across Indian languages |
| **Dictate (`v2/dictate`)** | Filler-free voice dictation (`Saaras v4` + `Sarvam 105B`) in Tandem's Mic bar |
| **Mayura / Sarvam Translate (`mayura:v1`)** | 1-click translation of Pulse briefs & reminders into 11 Indian languages |
| **Document AI (`doc-ai/v1/job/parse`)** | Async invoice/GST bill PDF & image scanning right inside **Records** |

**11 Native Indian Languages:** `en-IN`, `hi-IN`, `ml-IN`, `ta-IN`, `te-IN`, `kn-IN`, `bn-IN`, `mr-IN`, `gu-IN`, `pa-IN`, `od-IN` (+ 8 World languages via browser fallback).

---

## Security & Free Launch Policy
- **Mandatory Login Gate:** Logged-out visitors land on the public landing page. Every private API route (`/api/db/*`, `/api/companies`, `/api/quota`, `/api/pulse/scan`, `/api/business/analyze`, `/api/jarvis`, `/api/tts`, `/api/stt`) enforces **HTTP 401** without a valid HMAC-SHA256 `HttpOnly` session cookie.
- **10-Day Free Sarvam Window + Daily Cap:** Hosted free Sarvam usage is capped at **15 AI checks / day / account** (tracked atomically in Upstash Redis) for the 10-day launch window (ends `2027-01-07T13:30:00Z`), then switches to **100% BYOK**.
- **Unlimited BYOK:** Users supplying their own `x-sarvam-key` header bypass both the daily cap and launch window.
- **Simli = 100% BYOK:** Server never shares a hosted `SIMLI_API_KEY`; video lip-sync strictly requires the user's own key.
- **OTP Hardening:** Email codes live in Upstash Redis (10-min TTL) with **send rate limiting** and **5-attempt brute-force lockout**. Zero secrets committed to git.

---

## Quick Start (Open Source / Local BYOK — 60 Seconds)
**Requirements:** Node.js `20.9+`

**Windows PowerShell 5.1:**
```powershell
git clone https://github.com/sriharideveloper/kili; cd kili; npm install; npm run build; npm start
```

**macOS / Linux / Bash:**
```bash
git clone https://github.com/sriharideveloper/kili && cd kili && npm install && npm run build && npm start
```

Open **http://localhost:4173**.
- Copy [`.env.example`](.env.example) → `.env` to add your own `SARVAM_API_KEY` (and optional `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `GOOGLE_CLIENT_ID`, `RESEND_API_KEY`), OR paste keys inside Studio.
- Without Upstash env vars, `kili` automatically persists locally to `agent_workspace/.kili_db.json`.

---

## Tech Stack
React 19 · TypeScript · Vite 6 · Node.js ESM API · **Sarvam AI** · **Upstash Redis (`@upstash/redis`)** · **Google OAuth One-Tap** · **Resend** · **Simli WebRTC (BYOK)** · Vercel Serverless
