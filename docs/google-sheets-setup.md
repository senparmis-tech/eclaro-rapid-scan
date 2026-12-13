# Google Sheets & Gemini Vision Setup Guide

Follow these steps once (takes ~5 minutes) to connect your **Senior High School Enrollment Form** Google Sheet to all staff Android phones.

---

## Step 1: Get a Gemini API Key
1. Go to [Google AI Studio](https://aistudio.google.com/apikey) and sign in with your Google account.
2. Click **Create API key** and copy the key (`AIza...`).

---

## Step 2: Add `Code.gs` to Your Google Sheet
1. Open your **SENIOR HIGH SCHOOL ENROLLMENT FORM** spreadsheet in Google Sheets.
2. Click **Extensions → Apps Script** in the top menu.
3. Delete any default code in `Code.gs`, then copy-paste the full contents of [`apps-script/Code.gs`](../apps-script/Code.gs).
4. Press **Ctrl + S** to save and name the project **Eclaro Reservation Sync**.

---

## Step 3: Set Script Properties (Secrets)
1. In the Apps Script editor left sidebar, click **Project Settings** (gear icon).
2. Scroll down to **Script Properties** and click **Add script property**.
3. Add these properties:
   - `JWT_SECRET` → Any strong random 32+ character signing key (used to sign HS256 JWT staff tokens)
   - `API_SECRET` → Legacy team passphrase (e.g., `eclaro-shs-2026-sync` — kept as transition fallback; set `STRICT_JWT_ONLY` = `true` once all phones sign in via JWT)
   - `GEMINI_API_KEY` → Paste your Gemini API key from Step 1
   - *(Optional)* `GEMINI_MODEL` → `gemini-2.5-flash` (default)
   - *(Optional)* `GEMINI_PRO_MODEL` → `gemini-2.5-pro` (auto-escalates messy/uncertain forms; set `AUTO_PRO_ESCALATION` = `false` to disable)
4. Click **Save script properties**.

---

## Step 4: Deploy as a Web App
1. Click **Deploy → New deployment** (top right).
2. Click the gear icon next to **Select type** and choose **Web app**.
3. Set:
   - **Description:** `Eclaro Reservation Sync v1`
   - **Execute as:** `Me`
   - **Who has access:** `Anyone` *(requests are still protected by your `API_SECRET`)*
4. Click **Deploy**, then click **Authorize access** and approve permissions for your Google account.
5. Copy the **Web app URL** (`https://script.google.com/macros/s/.../exec`).

---

## Step 5: Connect the Android App (HS256 JWT Staff Sign-In)
1. Refresh your Google Sheet → click **Eclaro Tools → Setup / Open Staff Logins (`_ENCODERS`)** to add your staff accounts (`ENCODER_ID`, `PIN`, `ROLE`, `ACTIVE`). *(Default starter row: `ENCODER-01` / PIN `1234` — change the PIN before going live!)*
2. Open the **Eclaro Rapid Scan** app on each staff phone and go to the **Settings** tab.
3. Paste the **Web app URL**, enter the staff member's **Encoder ID** + **PIN**, and tap **Sign In & Get 7-Day JWT Token**.
4. You should see **`✓ JWT Active`**, your existing school tabs (`CULIAT HIGH SCHOOL`, `BATASAN HIGH SCHOOL`, `BAGONG SILANGAN HIGH SCHOOL`), and `Gemini AI: Ready`.

## Step 6: Turn On Built-In Data Safety & Dashboard Tools (1-Click Menu)
Refresh your Google Sheet and click **Eclaro Tools** in the top menu bar:
1. **Refresh Live Dashboard (`_DASHBOARD`)** — generates/refreshes a summary tab with per-school totals, missing-LRN alerts, M/F counts, and per-encoder activity.
2. **Setup / Open Staff Logins (`_ENCODERS`)** — add new staff PINs or set `ACTIVE = FALSE` to instantly revoke a lost phone.
3. **Format All School Tabs** — applies Calibri 14 pt bold headers, 11 pt data rows, and exact `A`–`N` widths.
4. **Protect Row 1 Headers (All Tabs)** — adds edit warnings to Row 1 so headers aren't accidentally altered or sorted.
5. **Enable Nightly 11 PM Auto-Backup** — automatically saves a dated backup copy into Google Drive → `Eclaro Enrollment Backups` every night (keeping the last 30 days).

> **Tip:** If you ever edit `Code.gs`, click **Deploy → Manage deployments → Edit (pencil) → New version → Deploy** so the Web App URL stays the same while running the updated code.
