# WardNotes

A simple, spreadsheet-style ward record book for Android. Add a bed number,
patient name, primary consultant and clinical details either by typing or by
speaking naturally — the app sorts your words into the right column even if
you say them out of order. Search, print, export to PDF, and back up your
data any time.

This repo builds a real installable **.apk** automatically on GitHub, using
GitHub Actions — you don't need Android Studio installed anywhere.

---

## 1. What's in this folder

```
wardnotes/
├── www/                        the app itself (plain HTML/CSS/JS)
│   ├── index.html
│   ├── style.css
│   ├── app.js
│   └── default-dictionary.json  starter dictionary (your 6 doctors)
├── scripts/
│   ├── copy-libs.js             copies PDF/voice libraries into www/libs
│   └── patch-android-manifest.js  makes sure the mic permission is declared
├── .github/workflows/build-apk.yml   the automatic APK build
├── capacitor.config.json
├── package.json
└── README.md   (this file)
```

`android/`, `node_modules/` and `www/libs/` are **not** committed — the
GitHub Action generates them fresh on every build. That keeps the repo small
and avoids ever committing a stale native project.

---

## 2. Put this on GitHub (one-time setup)

1. Create a new, empty repository on GitHub (e.g. `wardnotes`). Don't add a
   README/.gitignore there — you already have them.
2. On your computer (or Termux/GitHub Codespaces), from inside this folder:
   ```bash
   git init
   git add .
   git commit -m "Initial WardNotes app"
   git branch -M main
   git remote add origin https://github.com/<your-username>/wardnotes.git
   git push -u origin main
   ```
3. That push alone triggers the build. Go to the **Actions** tab of your
   repository on GitHub — you'll see "Build Android APK" running.

If you'd rather not use git on the command line, you can also create the
repo on GitHub, then use **Add file → Upload files** in the browser and drag
this whole folder in (keep the folder structure).

---

## 3. Download the APK

1. Open your repo on GitHub → **Actions** tab → click the latest
   **Build Android APK** run (green check = success).
2. Scroll down to **Artifacts** → download **wardnotes-debug-apk**. It's a
   zip containing `app-debug.apk`.
3. You can also trigger a build any time without pushing new code: go to
   **Actions → Build Android APK → Run workflow**.

A first run usually takes 4–8 minutes (downloading the Android SDK/Gradle).
Later runs are faster because GitHub caches npm packages.

---

## 4. Install it on your phone

1. Copy `app-debug.apk` to your Android phone (email it to yourself, use
   Google Drive, a USB cable, whatever's easiest).
2. Tap the file on your phone. Android will ask permission to "install
   unknown apps" the first time — allow it for your file manager/browser.
3. Tap **Install**. Open **WardNotes** from your app drawer.
4. The first time you tap the microphone, Android will ask for microphone
   permission — allow it.

This is a **debug** build, which is completely fine for your own use. It's
not signed for the Play Store, but installs and runs like any normal app.
(See section 7 if you ever want a Play-Store-ready signed build.)

---

## 5. Using the app

- **Records** tab — your table of entries, newest saved first. Tap the
  search icon to filter by any word across all columns. Print or export to
  PDF from here.
- **Record** (the gold button in the middle) — tap the mic once to start
  listening. Keep talking — it does **not** stop on its own; tap it again
  when you're done. Say field names in whatever order feels natural, e.g.:

  > "Patient name Rakesh Sharma, bed number 4, primary consultant Yatin
  > Sagwekar, details — fever since two days, started on IV fluids, review
  > tomorrow morning."

  Whatever you say **after a field name keeps going into that field** until
  you say the next field name — so a long run of details after "details"
  all stays together, however long it runs on.

  When you stop, a review screen opens with everything already sorted into
  the right box — check it, fix anything misheard, then **Save record**.
  Nothing is saved automatically without this review step.

- **Dictionary** tab — teach the app words it keeps mishearing (drug names,
  local terms, etc.). Your six doctors are pre-loaded so their names are
  always spelled the same way, however they're said:
  Dr Yatin Sagwekar, Dr Chaitanya, Dr Bharat, Dr Poonam, Dr Sonali Gautam,
  Dr Dipak Bhangale.
- **Backup** tab — export a `.json` backup (do this regularly — all data
  lives only on this phone), or restore one on a new phone.

**Recognized field-name keywords** (say any of these, in any order):
`bed number` / `bed no` / `bed`, `patient name` / `patient`,
`primary consultant` / `consultant` / `doctor`, `details` / `notes`.

---

## 6. Notes, limits & troubleshooting

- **Voice recognition runs on your phone's built-in Google speech engine**
  through a Capacitor plugin — it needs the Google app / Google speech
  services that come with almost all Android phones, and (for best
  accuracy) an internet connection the first time it's used. If your phone
  doesn't support it, the mic button will politely say so and you can type
  the entry instead — every field is always editable by hand too, so the
  app is fully usable with or without voice.
- **Chronology**: the Records table always sorts by the date/time a record
  was *saved*, not by when you happened to say things during dictation.
- If a build fails in the Actions tab, click into it and open the failing
  step to read the error — the most common causes are a typo after editing
  a file, or GitHub temporarily rate-limiting SDK downloads (just re-run
  the workflow).
- To change the app name or icon, edit `capacitor.config.json`
  (`appName`) and, after your first successful build, generate icons with
  Capacitor's [assets tool](https://capacitorjs.com/docs/guides/splash-screens-and-icons)
  before running `npx cap sync android` again.

---

## 7. Optional: a signed release build for wider distribution

The workflow builds a **debug** APK, which is perfect for personal/ward use
on your own phones. If later you want to share it more widely or publish it,
you'd generate a signing key and add a release build step — happy to help
with that when you're ready; it just needs a keystore file kept as a GitHub
Actions secret rather than being committed to the repo.

---

## 8. Building locally instead of on GitHub (optional)

If you ever have Android Studio + Node.js installed on a computer:

```bash
npm install
npm run prepare-libs
npx cap add android
npx cap sync android
node scripts/patch-android-manifest.js
cd android
./gradlew assembleDebug
```

The APK will be at `android/app/build/outputs/apk/debug/app-debug.apk`.
