/**
 * patch-android-manifest.js
 * -------------------------------------------------------------------------
 * `npx cap add android` generates android/app/src/main/AndroidManifest.xml.
 * The speech-recognition plugin should merge its own RECORD_AUDIO
 * permission in automatically, but this script double-checks and inserts
 * the permissions WardNotes needs if they're missing, so a plugin version
 * change can never silently break voice input.
 * -------------------------------------------------------------------------
 */
const fs = require("fs");
const path = require("path");

const manifestPath = path.join(__dirname, "..", "android", "app", "src", "main", "AndroidManifest.xml");

if (!fs.existsSync(manifestPath)) {
  console.warn("[patch-manifest] AndroidManifest.xml not found yet — skipping (this is fine before `cap add android`).");
  process.exit(0);
}

let xml = fs.readFileSync(manifestPath, "utf8");

const requiredPermissions = [
  '<uses-permission android:name="android.permission.RECORD_AUDIO" />',
  '<uses-permission android:name="android.permission.INTERNET" />'
];

let changed = false;
requiredPermissions.forEach((perm) => {
  const name = perm.match(/android:name="([^"]+)"/)[1];
  if (!xml.includes(name)) {
    xml = xml.replace(/<manifest([^>]*)>/, (m) => `${m}\n    ${perm}`);
    changed = true;
    console.log("[patch-manifest] Added " + name);
  }
});

if (changed) {
  fs.writeFileSync(manifestPath, xml, "utf8");
  console.log("[patch-manifest] AndroidManifest.xml updated.");
} else {
  console.log("[patch-manifest] All required permissions already present.");
}
