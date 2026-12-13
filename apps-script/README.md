# Google Apps Script Sync Backend

This directory will contain the Google Apps Script (`Code.gs`) bound to the **Senior High School Enrollment Form** Google Sheet.

## Responsibilities
- Receive batched JSON reservation records from the Android app.
- Authenticate requests using a shared API secret.
- Route each record to the matching school tab (creating the tab + headers if it does not exist yet).
- Format `LRN NUMBER`, `STUDENT'S CONTACT NUMBER`, and `GUARDIAN'S CONTACT NUMBER` as plain text to avoid scientific notation and dropped leading zeros.
- Prevent duplicate rows via `LockService` and client-generated UUIDs.
