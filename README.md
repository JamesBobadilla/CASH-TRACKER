# CASH-TRACKER

An app for stores that do GCash cash in and cash out. Staff record each transaction, the fee is worked out for them, and a photo or screenshot of the receipt can fill in the details.

It works without internet, and the records stay on the phone or PC that made them.

## What it can do

- **Cash in and cash out:** shows how much to collect from the customer or hand over, with the fee included.
- **Fee table:** set your own fees by amount.
- **Receipt scanning:** reads the amount, reference number, date and time. You check them before saving.
- **Warnings:** tells you when a reference number was already recorded, or the receipt is from an earlier day.
- **Reports:** totals by day, month and staff member, with Excel and CSV export.
- **Staff PINs:** staff add and view records. Managers can also edit them, change fees and make backups.

## Try it

You need [Node.js](https://nodejs.org). In the `Web App` folder, run:

```powershell
npm install
```

```powershell
npm run setup
```

```powershell
npm run serve
```

Then open http://localhost:5173. For a sample store with made-up records, open http://localhost:5173/?demo.

## What's inside

| Folder | What it is |
|---|---|
| [`Web App`](Web%20App) | The app itself, its tests and the build tools |
| [`Windows App`](Windows%20App) | Turns it into a Windows program, using Electron |
| [`Android App`](Android%20App) | Turns it into an Android app, using Capacitor |
| [`iOS App`](iOS%20App) | Xcode project for iPhone, not tested on a real one yet |

To build one, run these in `Web App`:

- **Windows:** `npm run windows`
- **Android:** `npm run android`. First put Java 21 in `build-tools\jdk-21` and the Android SDK in `build-tools\android-sdk`, next to `Web App`.
- **iPhone:** `npm run ios:mac`, on a Mac with Xcode

To run the tests, use `npm test`.

## Good to know

- Each device keeps its own records. Clearing the browser's data or removing the app deletes them, so make backups.
- PINs keep staff accounts apart, but they aren't bank-level security.
- Always compare a scanned receipt with the filled-in details.

## Credits

Receipt scanning uses [Tesseract.js](https://github.com/naptha/tesseract.js). The font is [Nunito](https://fonts.google.com/specimen/Nunito).

This app isn't made by GCash and has no connection to it. It doesn't move money or sign in to GCash.
