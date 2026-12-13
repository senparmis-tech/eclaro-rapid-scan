# Eclaro Rapid Scan — Future Upgrades & 100% Data Safety Plan

This roadmap outlines practical upgrades to keep your **1,000+ student enrollment dataset 100% safe**, prevent accidental corruption or duplicates, comply with **RA 10173 (Data Privacy Act of 2012)**, and let you ship future features without ever breaking live data.

---

## Pillar 1: 100% Data Safety & Zero-Loss Protections *(Highest Priority)*

### 1.1 Automated Daily Google Drive Backups (Apps Script Trigger)
- **Why:** Even with perfect app sync, a human editor could accidentally sort one column without the others or delete rows in Google Sheets.
- **How:** Add a small `backupEnrollmentSheet()` function in `Code.gs` on a **daily time-driven trigger (e.g., 11:00 PM)** that saves a dated copy (`SHS_ENROLLMENT_BACKUP_YYYY-MM-DD`) into a dedicated Google Drive `Backups/` folder (auto-keeping the last 30 days).
- **Risk Reduction:** Instant 1-click recovery if anything ever goes wrong in the live sheet.

### 1.2 Hidden Append-Only Audit Trail (`_SYNC_AUDIT_LOG`)
- **Why:** School tabs must stay strictly columns `A`–`N` for clean Excel exports, so they shouldn't be cluttered with sync metadata.
- **How:** Every time `Code.gs` writes a student row to a school tab, also append a 1-line receipt to a protected `_SYNC_AUDIT_LOG` tab:
  `Timestamp | Encoder Label | Client UUID | School Tab | Row # | LRN | Full Name | Status`
- **Bonus:** Using `Client UUID` in `_SYNC_AUDIT_LOG` guarantees **true idempotency** — even if a phone drops signal mid-sync and retries the exact same batch, the server will never insert a duplicate row.

### 1.3 School Name Alias Normalizer (Prevents Split Tabs)
- **Why:** If one phone types `BAGONG SILANGAN HS` and another selects `BAGONG SILANGAN HIGH SCHOOL`, two different tabs get created.
- **How:** Add a `SCHOOL_ALIASES` map in `Code.gs` (e.g., `"BAGONG SILANGAN HS": "BAGONG SILANGAN HIGH SCHOOL"`, `"BATASAN HS": "BATASAN HIGH SCHOOL"`, `"CULIAT HS": "CULIAT HIGH SCHOOL"`) so variants always merge cleanly into the official tab.

### 1.4 Protect Live Sheet Structure
- **Row 1 Protection:** In Google Sheets, right-click Row 1 → **View more row actions → Protect range** (set to *Only You* or *Show warning*) so headers `A1:N1` can't be accidentally edited.
- **Least-Privilege Sharing:** Staff phones do **not** need Editor access to the Google Sheet — because `Code.gs` runs as `Execute as: Me`, staff can sync through the app while only the registrar/admin has direct edit access to the spreadsheet.
- **Named Version Snapshots:** Before each big school visit, go to **File → Version history → Name current version** (e.g., `Before Bagong Silangan Batch 2`).

### 1.5 Migrate Local Phone Storage to `expo-sqlite` + Photo Auto-Cleanup
- **Why:** Android `AsyncStorage` has a ~6 MB default storage ceiling. For 100–500 records it's fine, but if one phone holds 1,000+ offline records long-term, SQLite is far safer and faster.
- **How:**
  - Upgrade `mobile/src/services/storage.ts` to **`expo-sqlite`** (transactional, crash-safe, virtually unlimited rows).
  - Auto-delete temporary captured form JPEGs from device cache immediately after a student is verified & approved so 1,000 photos don't fill phone storage.

---

## Pillar 2: Safe Upgrade Protocol (Never Break Live Data)

Follow these 4 rules whenever adding features later:

1. **Always Use a Staging Copy First:**
   - Duplicate your live Google Sheet as **`[TEST] SHS ENROLLMENT FORM`** with its own test Apps Script deployment URL.
   - Test every `Code.gs` edit and app update on the test sheet first. Only deploy to the live sheet once verified.
2. **Never Reorder Columns `A`–`N`:**
   - Any future fields (e.g., `STRAND / TRACK`, `REMARKS`) must only be added **after Column `N`** (`O`, `P`, ...), or placed in a separate tab.
3. **Backward-Compatible API Contract:**
   - Keep `ping`, `extract`, and `sync` request/response fields additive (never rename or remove existing keys) so phones running an older `.apk` don't break while others update.
4. **Two-Channel Rollout (`preview` → `production`):**
   - Push OTA updates (`eas update --branch preview`) to 1 test phone first. Once confirmed working with real forms, promote to `production` for all staff phones.

---

## Pillar 3: Security & RA 10173 Data Privacy Hardening

Because reservation forms contain minors' personal data (LRNs, phone numbers, emails, guardians):

| Upgrade | What It Protects Against |
| :--- | :--- |
| **HS256 JWT Staff Authentication** | Native Apps Script HS256 JWT (`Utilities.computeHmacSha256Signature`) backed by a hidden `_ENCODERS` tab (`ENCODER_ID \| PIN \| ROLE \| ACTIVE`). Staff sign in to receive a signed, expiring shift token (e.g., 7 days); Apps Script verifies signature + expiry on every request and logs the verified `jwt.sub` into `_SYNC_AUDIT_LOG`. Revoke any lost phone or finished volunteer instantly by setting `ACTIVE = FALSE` without touching other phones. *(Keep `API_SECRET` as an optional transition fallback during rollout.)* |
| **Auto-Delete Scanned Photos** | Delete local form photos from cache as soon as the student is approved so student IDs/signatures aren't left sitting on personal phones. *(Completed in v1.2)* |
| **Shift-End Wipe Reminder** | Prompt staff to tap **Clear Synced** in the Queue tab at the end of the day once all pending rows are confirmed `SYNCED` in Google Sheets. |
| **Server-Side Consent Guard** | Optional strict check in `Code.gs` rejecting any row where `consentChecked !== true`. |

---

## Pillar 4: Phased Future Feature Roadmap

### Phase v1.2 — Field Reliability & Editing *(Completed)*
- [x] **Edit Pending/Error Records in Queue:** Tap any unsynced student in the Queue Detail Modal → **Edit** to fix typos before syncing.
- [x] **Auto-Sync on Foreground / Background Retry + Offline Pill:** Automatically retries pending batch syncs when returning to the app or every 30s (pure JS, OTA-compatible with existing `.apk`).
- [x] **School Alias Normalizer + `_SYNC_AUDIT_LOG` + Daily Backup Trigger** in `Code.gs`.
- [x] **Auto-Delete Cached Scan Photos** after Verify approval or discard.

### Phase v1.3 — Team Scale, Security & Registrar Visibility
- [x] **HS256 JWT Authentication (`_ENCODERS` Tab + Staff Sign-In):** Native HS256 signed, 7-day expiring JWT tokens (`action: "login"` → `token` verified on `ping`/`extract`/`sync`), instant per-staff revocation in Google Sheets (`ACTIVE = FALSE`), and non-spoofable `jwt.sub` audit logging.
- [x] **Auto `Flash → Pro` Messy Handwriting Escalation:** Automatically re-reads only flagged/blurry forms with `gemini-2.5-pro` + 4-spot name cross-checking (`Full Name` ↔ `FB Name` ↔ `Email` ↔ `Signature`).
- [x] **Live `_DASHBOARD` Tab in Google Sheets:** 1-click summary tab (`Eclaro Tools → Refresh Live Dashboard`) showing total reservations per school, missing-LRN alerts, M/F counts, and per-encoder activity.
- [ ] **`expo-sqlite` Local Database:** Crash-safe local queue for 2,000+ offline records per device.
- [ ] **Near-Duplicate Detector:** Flag similar names (e.g., `DELA CRUZ` vs `DELACRUZ`) on a review tab instead of silently creating duplicates.

### Phase v2.0 — Next Enrollment Season *(Eliminate Paper Bottlenecks)*
- [ ] **QR Code Student Self-Encoding:** Generate a lightweight mobile web form backed by the exact same `Code.gs` endpoint. Put a QR code on future flyers/booths so students with smartphones encode themselves in 60 seconds, while the Android Rapid Scan app handles paper-only forms.
- [ ] **Optional Strand / Track Field (Column `O`):** Add SHS Strand selection (`STEM`, `ABM`, `HUMSS`, `GAS`, `TVL-ICT`, etc.) when Eclaro Academy updates the reservation form.

---

## Recommended Implementation Order (Best ROI First)

1. ~~**Daily Drive Backup + `_SYNC_AUDIT_LOG` + School Alias Map**~~ *(Completed in `Code.gs` v1.2)*
2. ~~**Edit Pending Record in Queue + Auto-Cleanup Scan Photos + Auto-Sync on Foreground**~~ *(Completed in Mobile v1.2)*
3. **HS256 JWT Staff Auth (`_ENCODERS` tab) + Auto `Flash → Pro` Messy Handwriting Escalation** *(Next — Phase v1.3)*
4. **`expo-sqlite` Local DB + Live `_DASHBOARD` Tab** *(Before scaling to larger multi-school campaigns)*
