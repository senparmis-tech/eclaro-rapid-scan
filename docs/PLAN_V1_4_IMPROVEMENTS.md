# Eclaro Rapid Scan — v1.4 Improvement Plan & Safe Undo Strategy

This plan directly addresses your real-world testing feedback on your vivo phone — focusing on **document-grade scanning**, **effortless readability on all screen sizes**, **zero confusion with mixed classes/schools**, and **1-click rollback checkpoints after every feature**.

---

## 0. Built-In Safety Net: Undo & Backup Checkpoint Strategy

So you can **freely try every feature and undo anything you don't like** without risking your working v1.3 app:

1. **Known-Good Baseline Locked (`checkpoint-v1.3-baseline`):**
   - Your working standalone `.apk` is preserved at `G:\My Drive\Obsidian\Projects\INFO SHEET ENCODER\Eclaro-Rapid-Scan-v1.3.apk`.
   - Git tag **`checkpoint-v1.3-baseline`** locks the exact v1.3 source code in `C:\dev\eclaro`.
2. **One Feature = One Isolated Commit + Tag + File Backup:**
   - We build **one feature at a time**, verify `npx tsc --noEmit`, commit it on its own isolated commit, and tag it:
     - `v1.4-step1-hd-scanner`
     - `v1.4-step2-ui-ux-inputs`
     - `v1.4-step3-smart-lock`
     - `v1.4-step4-batch-efficiency`
   - Before each feature, we also snapshot changed files into `G:\My Drive\Obsidian\Projects\INFO SHEET ENCODER\backups\<step>\`.
3. **Instant Undo Anytime:**
   - Don't like just Step 2? Run `git revert v1.4-step2-ui-ux-inputs` (undoes ONLY Step 2 while keeping Steps 1 & 3!).
   - Want to reset completely to v1.3? Run `git checkout checkpoint-v1.3-baseline`.

---

## 1. Ultra-HD Document Frame Scanner (Like vivo Ultra HD Document Mode)

### Goal
Capture only the crisp paper reservation form (cleanly cropped, sharp handwriting, zero messy desk background).

### Two Complementary Ways (We Can Build Both!)
- **Step 1A — Native Auto-Edge Document Scanner (Recommended, Closest to vivo Ultra HD Document):**
  - Integrate **Google ML Kit Document Scanner** (`react-native-document-scanner-plugin` — built right into Android Play Services, works 100% offline!).
  - **What you get:**
    - Live automatic blue-frame paper edge detection
    - Automatic perspective flattening (deskews angled shots into a flat rectangle!)
    - Shadow removal & high-contrast document sharpening
    - Built-in **multi-page sweep** (scan 10–30 forms back-to-back in one camera session!)
- **Step 1B — Built-In Framed HD Camera Fallback + Gallery Batch Import:**
  - Keep our fast in-app camera with a **3:4 Form Frame Overlay**, **Flashlight / Torch toggle** (for dim classrooms), **Auto-Crop to the exact green guide rectangle** (`expo-image-manipulator`), and **Ultra-HD resolution (`1600px`, 85% quality)**.
  - Add **"Import from Gallery (Multi-Select)"**: Lets you shoot with your phone's own native **vivo Ultra HD Document** camera (or receive form photos via Messenger/Drive) and bulk-import 20+ photos straight into our AI Extraction Queue!

---

## 2. UI/UX Overhaul for All Devices + Readable Full-Width Inputs + Modern Nav Bar

### Problems Observed
- Narrow 2-column / 3-column text boxes cut off long names (`DE LOS SANTOS`, `BAGONG SILANGAN HIGH SCHOOL`, long emails) so you have to scroll horizontally inside the box just to read them.
- Bottom navigation bar feels plain and cramped across different Android screen sizes.

### Planned Upgrades
1. **No More Side-Scrolling Inside Inputs:**
   - Switch long text fields (**Last Name, First Name, Middle Name, FB Name, Email, Guardian Name, School, Grade/Section, Adviser**) to **full-width single-column inputs** with comfortable `15px` text and **auto-growing `multiline` wrapping** — you see the **entire** name, email, or school at a glance without scrolling left/right!
   - Keep only compact fixed-width controls side-by-side (`Age` chips + `Sex` toggle).
2. **Modern Responsive Bottom Navigation Bar:**
   - Clean vector icons + clear labels + floating count badges on **Verify** and **Queue**.
   - Proper Android bottom navigation bar safe-area padding (works cleanly on both gesture-nav and 3-button-nav vivo, Samsung, Xiaomi, and Realme phones) and responsive sizing via `useWindowDimensions()`.
3. **Cleaner Visual Hierarchy & Cards:**
   - Soft section headers (`Student Identity`, `Contact Info`, `Guardian`, `School & Section`), clearer contrast, larger tap targets (`minHeight: 46px`), and a subtle toast banner at the top confirming `"✓ Saved & Synced — DELA CRUZ"` without blocking your screen.

---

## 3. Smarter, Zero-Confusion Classroom Lock (Handles Mixed Sections/Schools!)

### Problem Observed
A single global "Classroom Batch Lock" ON/OFF switch blindly overwrites all 3 fields (`School`, `Section`, `Adviser`), which gets confusing when a stack of papers has mixed sections, advisers, or schools.

### Planned Upgrade — "Smart Auto-Read + Per-Field Pin"
1. **Default Mode = `AI Auto-Read (Fill Blanks Only)`:**
   - AI reads `School`, `Grade/Section`, and `Adviser` directly from **every paper form**.
   - Your selected values are only used as a **fallback when a student left that line blank** — they will **never** accidentally overwrite what the student wrote!
2. **Optional Per-Field Pin (`🔒` / `🔓`) on Each Field Separately:**
   - Pin **ONLY** what's actually constant for your current stack — for example:
     - `School`: **🔒 Pinned** (`BAGONG SILANGAN HIGH SCHOOL`)
     - `Grade / Section`: **🔓 Auto-Read** (mixed sections in the stack!)
     - `Adviser`: **🔓 Auto-Read** (different advisers!)
3. **Mismatch Chip on Verify Screen:**
   - If you pinned `10 - DIGNITY` 🔒, but the AI clearly read `10 - MABINI` on the paper, Verify shows a 1-tap suggestion chip right under the box:
     `📄 Paper says "10 - MABINI" — Tap to use`
   - Zero accidental overrides, zero confusion!

---

## 4. Future Efficiency Ideas (v1.5+)

Ideas worth considering once v1.4 is live:

| Feature | Why It Helps for 1,000+ Forms |
| :--- | :--- |
| **Gallery Multi-Photo Import** | Snap 30 forms with vivo's native Ultra HD Document mode (or collect photos from teachers) and batch-extract all 30 at once. |
| **Haptic / Sound Feedback on Snap & Approve** | Subtle phone buzz confirms every photo capture so you can keep your eyes on the paper stack while rapid-shooting. |
| **Live Duplicate LRN Warning Inside Verify** | Warns immediately on the Verify screen *before* you tap Approve if that 12-digit LRN was already encoded on your phone. |
| **Daily Counter & Speed Tracker** | Shows `"Today: 47 students • ~9 sec/form"` in the header/Queue so your team tracks progress toward the 1,000-form goal. |
| **Auto-Fill Common Domains & PH Prefixes** | 1-tap chips for `@gmail.com`, `@yahoo.com`, and auto-formatting `09XX-XXX-XXXX` readability while storing clean `09XXXXXXXXX`. |
| **Batch Verify "Quick Glance" Card** | For 100%-confident forms (zero yellow flags, valid 12-digit LRN), show a clean green **"All Fields Verified — 1-Tap Approve"** banner at the top of Verify so you don't even have to scroll down! |
| **`expo-sqlite` Local DB** | Upgrade from `AsyncStorage` if a single phone will hold 2,000+ offline records without syncing. |
| **v2.0 QR Code Self-Encoding** | Next school year, let students with phones scan a QR code and fill out their own reservation form straight into `Code.gs`. |

---

## Step-by-Step Build Order (With Checkpoints)

- [x] **Checkpoint 0 (`checkpoint-v1.3-baseline`):** Lock current working v1.3 release as restore point
- [ ] **Step 1 (`v1.4-step1-hd-scanner`):** Document Scanner (ML Kit Auto-Crop OR Framed Ultra-HD + Torch + Gallery Multi-Import)
- [ ] **Step 2 (`v1.4-step2-ui-ux-inputs`):** Full-width auto-wrapping inputs + modern icon Bottom Nav Bar + cross-device polish
- [ ] **Step 3 (`v1.4-step3-smart-lock`):** Replace confusing global Batch Lock with Smart Auto-Read + Per-Field Pin (`🔒`/`🔓`) + Mismatch Chip
- [ ] **Step 4 (`v1.4-step4-batch-efficiency`):** Haptic feedback, Verify live duplicate warning, and Green "1-Tap Approve" banner for clean scans
- [ ] **Final Build:** Compile standalone `app-release.apk` via Gradle CLI + save to Google Drive & install to phone
