# Cash Tracker – Windows app

A normal Windows program (Windows 10 or 11, 64-bit). Everything it needs is inside it,
including the receipt scanner, so it works **without internet and without the website**.

## Open it

First run `npm run windows` in `..\Web App` to build it.

Double-click **`Cash Tracker.lnk`** in this folder (or `Cash Tracker\Cash Tracker.exe`).
The first person to open it sets up the store name, their name and the manager PIN.

- Want it on the Desktop? Right-click `Cash Tracker.lnk` → **Copy**, then right-click the
  Desktop → **Paste**.
- **`Cash Tracker (demo).lnk`** opens the demo store with sample records and logins
  (kept apart from your real records).

## Where the records are

Only on this computer, inside the app's data folder:
**`C:\Users\<you>\AppData\Roaming\Cash Tracker`**. Nothing is sent anywhere.

- Use **More → Download backup** now and then, and keep the file somewhere safe.
- Excel / CSV exports and backups open a **Save as** box that starts in
  **Documents › Cash Tracker**.
- To scan, choose a receipt screenshot or photo (for example one sent from a phone).

## Use it on another computer

Copy the whole **`Cash Tracker`** folder (about 325 MB) to the other PC, for example on
a USB stick, and run `Cash Tracker.exe` there. Each computer keeps its own records: to
move records, make a backup on one and **Restore backup** on the other.

If Windows says *"Windows protected your PC"* (it does for programs from the internet
that are not signed), click **More info → Run anyway**.

## Update it

In `..\Web App`, run **`npm run windows`**. It copies the latest app files, rebuilds the
`Cash Tracker` folder and tests it. Your records are not in that folder, so they stay.

## What's in this folder

| File | What it is |
| --- | --- |
| `Cash Tracker\` | The finished program (made by the build; don't edit) |
| `main.js` | Starts the window, serves the app files, handles saving files |
| `package.json` | Name, version and Electron version |
| `web\` | Copy of `..\Web App\app` made by the build (don't edit here) |
| `icon.ico`, `icon.png` | App icon (drawn by `..\Web App\tools\make-icons.mjs`) |
