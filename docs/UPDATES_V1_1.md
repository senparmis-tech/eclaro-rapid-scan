# Eclaro Rapid Scan — App Update Plan (v1.1)

Based on hands-on Android field testing, this update focuses on **typing ergonomics**, **faster 1-tap selection**, and **full visibility in the Queue tab**.

---

## 1. Fix Keyboard Covering Active Inputs (All Form Screens)

### Problem
On Android, opening the keyboard while typing in lower fields (such as Guardian Contact, School, Grade/Section, or Adviser) covers the input box so you can't see what you're typing.

### Solution
- Wrap all form screens ([VerifyScreen.tsx](../mobile/src/screens/VerifyScreen.tsx), [ManualScreen.tsx](../mobile/src/screens/ManualScreen.tsx), [ScanScreen.tsx](../mobile/src/screens/ScanScreen.tsx), and [SettingsScreen.tsx](../mobile/src/screens/SettingsScreen.tsx)) in a `KeyboardAvoidingView` (`behavior="padding"` on Android & iOS).
- Add `keyboardShouldPersistTaps="handled"` on every `ScrollView` so tapping 1-tap shortcut buttons (`⚡ +@gmail.com`, `⚡ Same`, recent chips, Save) works immediately without dismissing the keyboard first.
- Add extra bottom scroll breathing room (`paddingBottom: 120`) and ensure the Verify split-screen photo pane gracefully collapses/shrinks when the keyboard is open so the input being typed is always clearly visible.

---

## 2. 1-Tap "Recent Adviser" & "Recent School" Quick Chips

### Problem
Re-typing recurring Adviser names and School names slows down encoding across multiple sections and campuses.

### Solution
- Automatically save every newly used **School**, **Adviser**, and **Grade/Section** into persistent local history (`AsyncStorage`), ordered **most-recent first** (capped at top 10–15 unique entries).
- Add 1-tap quick-fill chips directly on **Scan (Batch Lock)**, **Verify**, and **Manual** screens:
  - **Recent Schools:** Horizontal 1-tap pill row (e.g., `BAGONG SILANGAN HS`, `BATASAN HS`, `CULIAT HS`, plus any newly typed school) + quick `⚡ Last Used` button.
  - **Recent Advisers:** Horizontal 1-tap pill row right above the `Name of Adviser` input (e.g., `⚡ MARIA SANTOS`, `⚡ DIANA DELOS SANTOS`) — 1 tap fills the field instantly.
  - *(Bonus)* **Recent Sections:** Optional 1-tap chips for recently used `Grade / Section` values (e.g., `10 - DIGNITY`, `10 - DAGONOY`).

---

## 3. Tap-to-View Full Student Details in Queue Tab

### Problem
In the **Queue** tab, each card only shows Name, School, Section, and LRN — there's no way to inspect the rest of the student's encoded fields (Email, FB Name, Guardian, Contacts, Age/Sex, Adviser).

### Solution
- Make every student card in [QueueScreen.tsx](../mobile/src/screens/QueueScreen.tsx) tappable (with a subtle `View ›` indicator).
- Tapping a student opens a clean **Student Details Modal** displaying:
  - Sync Status badge (`SYNCED`, `PENDING`, `DUPLICATE`, `ERROR`) + Encoded Timestamp
  - All 14 spreadsheet columns (`A`–`N`) in a clean, readable layout:
    - Full Name (`LAST`, `FIRST`, `MIDDLE`)
    - `LRN NUMBER`, `AGE`, `SEX`
    - `FB NAME`, `EMAIL ADDRESS`, `STUDENT'S CONTACT NUMBER`
    - `NAME OF GUARDIAN`, `GUARDIAN'S CONTACT NUMBER`
    - `NAME OF SCHOOL`, `GRADE / SECTION`, `NAME OF ADVISER`
    - RA 10173 Consent status
  - Quick actions at the bottom of the modal:
    - **Close**
    - **Sync This Record** (if `PENDING` or `ERROR`)
    - **Delete** (if not yet `SYNCED`)

---

## 4. Move AI Extraction Queue to the Top of Scan Screen

### Problem
On [ScanScreen.tsx](../mobile/src/screens/ScanScreen.tsx), the **AI Extraction Queue** status bar is currently at the bottom below the camera, so users have to scroll down to see each snapped form get added and finish extracting.

### Solution
- Move the **AI Extraction Queue** bar to the **top** of the **Rapid Scan** screen (right above the camera / batch lock) so it is always visible while snapping forms.
- Show a clear live status pill (`Ready • Extracting • Offline/Failed`) plus quick **Verify (N) →** and **Retry AI** buttons right at the top.

---

## Files to Update

| File | Planned Changes |
| :--- | :--- |
| `mobile/src/types/reservation.ts` | Add `recentAdvisers: string[]` and `recentSections: string[]` to `AppSettings` |
| `mobile/App.tsx` | Automatically record newly used School, Adviser, and Section on save/approve; pass recent lists & single-record sync handler to screens |
| `mobile/src/screens/ScanScreen.tsx` | Move AI Extraction Queue bar to top + `KeyboardAvoidingView` + Recent Adviser & Recent School 1-tap chips |
| `mobile/src/screens/VerifyScreen.tsx` | `KeyboardAvoidingView` + compact photo collapse while typing + Recent Adviser & Recent School chips |
| `mobile/src/screens/ManualScreen.tsx` | `KeyboardAvoidingView` + Recent Adviser & Recent School chips |
| `mobile/src/screens/QueueScreen.tsx` | Tappable student cards + full 14-field Student Details Modal |
| `mobile/src/screens/SettingsScreen.tsx` | `KeyboardAvoidingView` |

---

## Ready to Implement?
Once you approve this plan (or tell me any tweaks you want), I will implement all 4 updates, run `npx tsc --noEmit`, and commit to Git so you can test right away!
