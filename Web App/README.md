# Cash In / Cash Out Tracker

A phone app (web app) for recording GCash cash in and cash out at the store.
It opens in Chrome on Android, can be installed on the home screen, works without
internet, and keeps all records on the phone.

## What it does

- **Record each transaction**: Cash in or Cash out, amount, service fee, GCash
  reference no., **date and time**, customer name / mobile (optional), notes, and
  which staff member saved it.
- **Fee is automatic** from your fee table (₱1–500 = ₱5, then ₱10 per ₱1,000, like
  the poster). The fee can still be changed per transaction.
- **Shows the cash to collect or give**: cash in ₱350 → "Customer pays ₱355";
  cash out ₱1,500 → "Give the customer ₱1,480".
- **Scan the receipt**: take a photo or upload a screenshot, and the amount,
  reference no., date and time are filled in. Scanning runs on the phone (free,
  offline). Filled-in fields turn yellow so staff check them before saving.
- **Warnings**: the reference no. was already recorded (same payment counted twice),
  or the receipt is from an earlier day (old screenshot).
- **Reports**: totals per day and per month, and per staff member.
- **Export**: Excel (.xlsx with Transactions, Daily totals, Monthly totals, By staff)
  and CSV.
- **Staff PINs**: everyone logs in with their own PIN. Staff can add and view records.
  Managers can also edit/delete records, change fees, add staff, and back up or
  restore data. The app locks itself after a few minutes of no use.

## Try it on this PC

Needs [Node.js](https://nodejs.org).

```powershell
npm install
```

```powershell
npm run setup
```

```powershell
npm run serve
```

Then open http://localhost:5173 in Chrome.

## Put it on phones

Run `npm run zip`, then upload `dist/cash-tracker-app.zip` to a host such as Netlify, GitHub
Pages or Cloudflare Pages. On each phone, open the link in **Chrome** → tap **⋮** →
**Add to Home screen**. The first person to open it sets up the store name and the manager PIN.

Add `?demo` to the address to open a sample store with made-up records. The demo keeps its
data apart from the real app. It is created in `seedDemo()` in `js/app.js`.

**Quick test on a phone without a website** (same Wi-Fi as this PC, no install or
offline mode): run `npm run serve:lan` and open the address it prints on the phone.
Windows may ask to allow Node.js through the firewall.

## Apps for Android, iPhone and Windows

The same app is also packaged as real apps, in folders next to this one:

| Folder | What it is |
| --- | --- |
| `..\Android App` | Android Studio project, makes **`Cash Tracker.apk`** to install on Android phones |
| `..\iOS App` | Xcode project for iPhone (must be built on a Mac) |
| `..\Windows App` | Windows program: **`Cash Tracker.lnk`** / `Cash Tracker\Cash Tracker.exe` |
| `..\build-tools` | Java 21, Android SDK, Gradle and Electron used to build the apps on this PC |

The apps carry all their files inside (no website, works offline) and keep records only
on that device. Excel exports and backups are saved as files: the phone's Documents
(Android), the Files app (iPhone), or a Save-as box (Windows). The phone apps are made
with Capacitor (`capacitor.config.json`), the Windows app with Electron (`..\Windows App\main.js`);
the code in `app/js` checks `isNativeApp()` / `isDesktopApp()` for the few differences.

- After changing the app: **`npm run android`** rebuilds `..\Android App\Cash Tracker.apk`;
  **`npm run windows`** rebuilds and tests `..\Windows App\Cash Tracker`;
  **`npm run ios`** copies the changes into `..\iOS App` (then build on a Mac).
- Install and update steps: the README in each app folder.
- Android packaging unzips `.gz` files and drops the extension, so inside the Android app
  the scanner's language file is `vendor/lang/eng.traineddata`; `js/ocr.js` turns off
  `gzip` on Android for that reason. Keep that in mind if you add other `.gz` files.

## Important: records stay on each phone

- Each phone (and each browser) has its own records. Two phones do not share data.
  To combine them, export Excel from each phone, or restore one phone's backup on
  another (More → Restore backup adds the records).
- **Clearing Chrome's data or uninstalling Chrome deletes the records.** Managers
  should tap **More → Download backup** regularly and keep the file somewhere safe
  (Google Drive, email to yourself).
- The PIN keeps staff accounts apart, but it is not bank-level security: keep the
  phone itself locked.

## Scanning tips

- Screenshots read best. For photos: hold the phone straight above the receipt, fill
  the screen with it, use good light, and avoid glare.
- If the picture is sideways, tap **Rotate**. If something was missed, tap
  **Read again** or just type it in.
- Always compare the yellow fields with the receipt before saving.
- "What the scanner read" shows the raw text if you want to see what went wrong.

## Look

Colours follow GCash: blue `#007DFF`, deep blue `#002CB8`, light blue `#70BAF8` (set at
the top of `app/css/style.css`). Cash in uses the blue and cash out the deep blue. The font
is Nunito, a free rounded font close to the GCash wordmark. The app keeps its own name and
receipt icon (not the GCash logo), so nobody mistakes it for the official GCash app.

## Change the fee table

More → Service fees (manager only). Each row means "amounts up to ₱X pay ₱Y".
You can also choose whether the cash out fee is taken from the cash given, or paid
separately by the customer. "Use the poster table" restores the default.

## Files

| Path | What it is |
| --- | --- |
| `app/` | The app itself (upload this folder) |
| `app/js/app.js` | Screens and logic |
| `app/js/parse.js` | Reads amount / reference no. / date and time from receipt text |
| `app/js/ocr.js`, `app/js/image.js` | Receipt scanning and photo clean-up |
| `app/js/fees.js` | Fee table |
| `app/js/xlsx.js` | Excel and CSV export |
| `app/js/db.js` | On-phone storage |
| `app/sw.js` | Offline support |
| `app/vendor/` | Tesseract OCR engine and English text model (Apache 2.0 licence), and the Nunito font (SIL Open Font License). Made by `npm run setup`; not copied when the folder is moved, so run `npm install` and `npm run setup` again if it is missing |
| `tools/` | Test server, tests, icon maker, OCR file copier, zip maker |
| `dist/` | `cash-tracker-app.zip`, the file to upload (`npm run zip`) |
| `test/samples/` | Put your own receipt pictures here to test the scanner; they are not uploaded |

Run the tests with `npm test` (add `-- --ocr` to also run OCR on your own receipts in `test/samples`).

When you change the app later, also change `VERSION` at the top of `app/sw.js` so
phones pick up the new version, then upload the new zip.
