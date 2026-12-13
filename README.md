# KPGF Utilities

One web app for KPGF Utilities operators: weekly/monthly checklists (with ticks, remarks and photos) and the existing Leak Hunt.
Uses the same Firebase project and Google sign-in as Leak Hunt (cci-leak-hunt).

## Set up (once)
1. Create a new public GitHub repo, e.g. `KPGF-Utilities`, and upload every file in this folder.
2. Repo → Settings → Pages → Source: "Deploy from a branch", branch `main`, folder `/ (root)`.
3. Firebase console → Firestore Database → Rules: paste the blocks from `firestore-rules-add.txt` (including the new MTBF / MTTR blocks at the end) inside your current rules, then Publish.
4. Open https://findayazhussain-a11y.github.io/KPGF-Utilities/ and sign in. (The github.io address is already an authorised domain from Leak Hunt.)

## Where things are
- Checklists → Fill checklist: pick checklist, month, week; tick tasks, add remarks (with optional "follow-up" flag) and up to 10 photos per task.
- Checklists → Downloads (admins): checklist PDF in the sheet layout for any weeks / months; weekly GMP report PDF.
- Checklists → Edit tasks (admins): change tasks, sheet titles, document numbers, sign-offs; add new checklists.
- MTBF / MTTR → Dashboard: live availability, MTBF, MTTR, units down now, needs-attention list, status board, charts (availability by unit, downtime Pareto, monthly downtime, MTBF/MTTR trend, 2026 day-by-day strip) and the full Excel workbook download.
- MTBF / MTTR → Log: pick units, Running / Breakdown / Maintenance, then whole day, a shift (A 07–15, B 15–23, C 23–07) or exact times. Breakdowns need a remark; materials take SAP code, description and qty. Stops under 30 min are saved as minor stops (not counted). Anything not logged counts as running.
- MTBF / MTTR → Entries: everything logged; operators edit/delete only their own entries from the last 30 days. "Back running now" closes an open breakdown.
- MTBF / MTTR → Setup (admins): equipment list, and the one-time "Load 2026 starting data" button. Admins can also log date ranges and exact start/end times on any date.
- Leak Hunt → works as before. Leak Hunt → Admin: add or remove admins (they also get Downloads and Edit tasks).

## Updating
After changing any file, bump VERSION in sw.js so phones pick up the new version.
