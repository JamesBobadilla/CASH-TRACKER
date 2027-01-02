# Cash Tracker – Android app

Run `npm run android` in `..\Web App` to make **`Cash Tracker.apk`** in this folder. It is the app to install on Android phones
(Android 8.0 or newer). Everything the app needs is inside it, including the receipt
scanner, so it works without internet and without the website. Records stay on each
phone, inside the app.

## Install it on a phone

1. Copy `Cash Tracker.apk` to the phone (USB cable, Google Drive, Messenger, email…).
2. On the phone, open the file. Android asks to allow installing apps from that source
   (for example from *Files* or *Drive*): tap **Settings → Allow**, go back, tap **Install**.
3. Open **Cash Tracker** from the home screen. The first person to open it sets up the
   store name, their name and the manager PIN.

Google Play Protect may say the app is from an unknown developer, because it is not
from the Play Store. Choose **Install anyway**.

## Files the app saves

Excel exports and backups are saved as real files in **Documents › Cash Tracker** on the
phone (open them with the *Files* app), and the share sheet opens so you can send them
to Messenger, Gmail, Drive or open them in Excel / Google Sheets.

## Update the app later

1. Change the app in `..\Web App\app`.
2. In `..\Web App`, run `npm run android`. It copies the latest files here and rebuilds
   `Cash Tracker.apk`.
3. Install the new APK over the old one. Records are kept.

**Keep the `..\build-tools\android-user-home` folder.** It holds the key the app is
signed with. Phones only accept an update signed with the same key; with a different
key you would have to uninstall the old app first, which deletes its records.

## What's in this folder

This is a standard Android Studio project made by Capacitor from `..\Web App`.
`app\src\main\assets\public` is a copy of `..\Web App\app` (do not edit it here: it is
overwritten on every build). Icons and splash screens are drawn by
`..\Web App\tools\make-icons.mjs`.
