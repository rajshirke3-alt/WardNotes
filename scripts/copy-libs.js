/**
 * copy-libs.js
 * -------------------------------------------------------------------------
 * WardNotes ships as a plain HTML/CSS/JS app (no bundler) so it can run
 * inside a Capacitor WebView on Android. A couple of dependencies
 * (jsPDF, jsPDF-AutoTable and the community speech-recognition plugin)
 * are installed via npm, but the app loads them with plain <script> tags.
 *
 * This script copies the pre-built browser bundles from node_modules into
 * www/libs/ so the app works fully offline once installed on a phone.
 *
 * It is run automatically by the GitHub Actions workflow (and by
 * `npm run sync` locally) right after `npm install`.
 * -------------------------------------------------------------------------
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const destDir = path.join(root, "www", "libs");

if (!fs.existsSync(destDir)) {
  fs.mkdirSync(destDir, { recursive: true });
}

// Each entry lists candidate source paths (different package versions ship
// the built file under slightly different names) and the destination file
// name the app's index.html expects.
const files = [
  {
    dest: "jspdf.umd.min.js",
    candidates: [
      "node_modules/jspdf/dist/jspdf.umd.min.js",
      "node_modules/jspdf/dist/jspdf.umd.js"
    ],
    required: true
  },
  {
    dest: "jspdf.plugin.autotable.min.js",
    candidates: [
      "node_modules/jspdf-autotable/dist/jspdf.plugin.autotable.min.js",
      "node_modules/jspdf-autotable/dist/jspdf.plugin.autotable.js"
    ],
    required: true
  },
  {
    dest: "speech-recognition-plugin.js",
    candidates: [
      "node_modules/@capacitor-community/speech-recognition/dist/plugin.js",
      "node_modules/@capacitor-community/speech-recognition/dist/plugin.cjs.js"
    ],
    required: false
  }
];

let missingRequired = false;

for (const file of files) {
  const found = file.candidates
    .map((p) => path.join(root, p))
    .find((p) => fs.existsSync(p));

  if (found) {
    fs.copyFileSync(found, path.join(destDir, file.dest));
    console.log(`[copy-libs] OK   ${file.dest}  <-  ${path.relative(root, found)}`);
  } else if (file.required) {
    console.error(`[copy-libs] MISSING required file for ${file.dest}. Checked:`);
    file.candidates.forEach((c) => console.error("    " + c));
    missingRequired = true;
  } else {
    console.warn(`[copy-libs] Optional file not found for ${file.dest} (voice dictation plugin).`);
    console.warn("    The app will still build and run; voice input will show a friendly message");
    console.warn("    instead of transcribing until this plugin is available.");
  }
}

if (missingRequired) {
  console.error("[copy-libs] One or more required libraries are missing. Run 'npm install' first.");
  process.exit(1);
}

console.log("[copy-libs] Done.");
