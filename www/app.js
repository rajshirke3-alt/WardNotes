/* WardNotes app logic ------------------------------------------------- */
(function () {
  "use strict";

  /* ------------------------------------------------------------------ *
   * Storage helpers
   * ------------------------------------------------------------------ */
  const LS_RECORDS = "wardnotes_records_v1";
  const LS_DICT = "wardnotes_dictionary_v1";

  function loadRecords() {
    try {
      return JSON.parse(localStorage.getItem(LS_RECORDS) || "[]");
    } catch (e) {
      return [];
    }
  }
  function saveRecords(list) {
    localStorage.setItem(LS_RECORDS, JSON.stringify(list));
  }

  function loadDictionary() {
    try {
      const raw = localStorage.getItem(LS_DICT);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* fall through to defaults */ }
    return null;
  }
  function saveDictionary(dict) {
    localStorage.setItem(LS_DICT, JSON.stringify(dict));
  }

  let dictionary = { doctors: [], corrections: {} };

  async function initDictionary() {
    const stored = loadDictionary();
    if (stored && stored.corrections) {
      dictionary = stored;
      return;
    }
    try {
      const res = await fetch("default-dictionary.json");
      dictionary = await res.json();
    } catch (e) {
      dictionary = { doctors: [], corrections: {} };
    }
    saveDictionary(dictionary);
  }

  /* ------------------------------------------------------------------ *
   * Text correction: dictionary replace + fuzzy doctor-name matching
   * ------------------------------------------------------------------ */
  function escapeRegExp(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function applyDictionary(text) {
    if (!text) return text;
    let out = text;
    const entries = Object.entries(dictionary.corrections || {})
      .sort((a, b) => b[0].length - a[0].length); // longest phrases first
    entries.forEach(([wrong, right]) => {
      const re = new RegExp("\\b" + escapeRegExp(wrong) + "\\b", "gi");
      out = out.replace(re, right);
    });
    return out;
  }

  function levenshtein(a, b) {
    a = a.toLowerCase(); b = b.toLowerCase();
    const m = a.length, n = b.length;
    const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = 0; i <= m; i++) dp[i][0] = i;
    for (let j = 0; j <= n; j++) dp[0][j] = j;
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        dp[i][j] = a[i - 1] === b[j - 1]
          ? dp[i - 1][j - 1]
          : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
      }
    }
    return dp[m][n];
  }

  // If the consultant field loosely matches a known doctor, canonicalize it.
  function canonicalizeDoctor(text) {
    if (!text || !dictionary.doctors || !dictionary.doctors.length) return text;
    const clean = text.replace(/\bdr\.?\b/gi, "").trim();
    if (!clean) return text;
    let best = null, bestDist = Infinity;
    dictionary.doctors.forEach((doc) => {
      const docClean = doc.replace(/\bdr\.?\b/gi, "").trim();
      const dist = levenshtein(clean, docClean);
      const threshold = Math.max(2, Math.floor(docClean.length * 0.3));
      if (dist < bestDist && dist <= threshold) { bestDist = dist; best = doc; }
      // also compare against individual name tokens (first/last name only spoken)
      docClean.split(/\s+/).forEach((tok) => {
        if (tok.length < 3) return;
        const d2 = levenshtein(clean, tok);
        const th2 = Math.max(1, Math.floor(tok.length * 0.3));
        if (d2 < bestDist && d2 <= th2) { bestDist = d2; best = doc; }
      });
    });
    return best || text;
  }

  /* ------------------------------------------------------------------ *
   * Voice transcript -> field parser
   * Order-independent: whichever trigger word was spoken last stays
   * "active" until the next trigger word, so trailing speech after
   * "details" all lands in Details, regardless of what was said first.
   * ------------------------------------------------------------------ */
  const TRIGGERS = [
    { field: "bed", phrase: "bed\\s*number" },
    { field: "bed", phrase: "bed\\s*no\\.?" },
    { field: "bed", phrase: "bed\\s*num" },
    { field: "bed", phrase: "bed" },
    { field: "patient", phrase: "patient\\s*name" },
    { field: "patient", phrase: "patient" },
    { field: "consultant", phrase: "primary\\s*consultant" },
    { field: "consultant", phrase: "consultant" },
    { field: "consultant", phrase: "under\\s*doctor" },
    { field: "consultant", phrase: "doctor" },
    { field: "details", phrase: "details" },
    { field: "details", phrase: "detail" },
    { field: "details", phrase: "notes" },
    { field: "details", phrase: "note" }
  ];

  function buildTriggerRegex() {
    const alt = TRIGGERS.map((t) => t.phrase).join("|");
    return new RegExp("\\b(?:" + alt + ")\\b", "gi");
  }

  function fieldForMatch(matchText) {
    const lower = matchText.toLowerCase().replace(/\s+/g, " ").trim();
    for (const t of TRIGGERS) {
      const re = new RegExp("^" + t.phrase + "$", "i");
      if (re.test(lower)) return t.field;
    }
    return null;
  }

  function parseTranscript(rawText) {
    const result = { bed: "", patient: "", consultant: "", details: "" };
    if (!rawText || !rawText.trim()) return result;

    const text = applyDictionary(rawText.trim());
    const re = buildTriggerRegex();
    const matches = [...text.matchAll(re)];

    if (!matches.length) {
      // No recognizable field keyword at all -- keep everything safely
      // in Details rather than discarding it.
      result.details = text.trim();
      return result;
    }

    // Anything spoken before the very first trigger keyword.
    const lead = text.slice(0, matches[0].index).trim();
    if (lead) {
      result.details = (result.details + " " + lead).trim();
    }

    for (let i = 0; i < matches.length; i++) {
      const m = matches[i];
      const field = fieldForMatch(m[0]);
      const segStart = m.index + m[0].length;
      const segEnd = i + 1 < matches.length ? matches[i + 1].index : text.length;
      let segment = text.slice(segStart, segEnd).trim();
      // strip a leading colon or "is" some users say naturally e.g. "bed number is 4"
      segment = segment.replace(/^(?:is|:|-|,)\s*/i, "").trim();
      if (!field || !segment) continue;
      result[field] = result[field] ? (result[field] + " " + segment).trim() : segment;
    }

    if (result.consultant) {
      result.consultant = canonicalizeDoctor(result.consultant);
    }
    return result;
  }

  /* ------------------------------------------------------------------ *
   * Voice capture (native plugin on Android, Web Speech API fallback)
   * ------------------------------------------------------------------ */
  const Voice = (function () {
    let listening = false;
    let manualStop = true;
    let sessionText = "";
    let onUpdate = null; // callback(sessionText, isFinalChunk)
    let mode = "none"; // "native" | "web" | "none"
    let webRecognition = null;
    let nativePlugin = null;

    function detect() {
      if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) {
        if (window.Capacitor.Plugins && window.Capacitor.Plugins.SpeechRecognition) {
          nativePlugin = window.Capacitor.Plugins.SpeechRecognition;
          mode = "native";
          return;
        }
      }
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (SR) {
        webRecognition = new SR();
        webRecognition.continuous = true;
        webRecognition.interimResults = true;
        webRecognition.lang = "en-IN";
        mode = "web";
        return;
      }
      mode = "none";
    }
    detect();

    async function ensurePermission() {
      if (mode === "native") {
        try {
          const status = await nativePlugin.checkPermissions();
          if (status.speechRecognition !== "granted") {
            const req = await nativePlugin.requestPermissions();
            return req.speechRecognition === "granted";
          }
          return true;
        } catch (e) { return false; }
      }
      return true; // web API asks implicitly on start()
    }

    function startNativeChunk() {
      if (!listening) return;
      nativePlugin.start({
        language: "en-IN",
        maxResults: 1,
        prompt: "",
        partialResults: true,
        popup: false
      }).then((res) => {
        if (res && res.matches && res.matches.length) {
          sessionText = (sessionText + " " + res.matches[0]).trim();
          if (onUpdate) onUpdate(sessionText, true);
        }
        if (listening && !manualStop) startNativeChunk(); // auto-restart, native call resolves at silence/timeout
      }).catch(() => {
        if (listening && !manualStop) setTimeout(startNativeChunk, 400);
      });
    }

    function start(updateCb) {
      onUpdate = updateCb;
      sessionText = "";
      listening = true;
      manualStop = false;

      if (mode === "native") {
        try { nativePlugin.removeAllListeners(); } catch (e) {}
        nativePlugin.addListener("partialResults", (data) => {
          if (data && data.matches && data.matches.length && onUpdate) {
            onUpdate((sessionText + " " + data.matches[0]).trim(), false);
          }
        });
        startNativeChunk();
      } else if (mode === "web") {
        webRecognition.onresult = (event) => {
          let interim = "";
          let finalChunk = "";
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const chunk = event.results[i][0].transcript;
            if (event.results[i].isFinal) finalChunk += chunk + " ";
            else interim += chunk;
          }
          if (finalChunk) {
            sessionText = (sessionText + " " + finalChunk).trim();
            if (onUpdate) onUpdate(sessionText, true);
          } else if (interim && onUpdate) {
            onUpdate((sessionText + " " + interim).trim(), false);
          }
        };
        webRecognition.onend = () => {
          if (listening && !manualStop) {
            try { webRecognition.start(); } catch (e) { /* already started */ }
          }
        };
        webRecognition.onerror = () => {
          if (listening && !manualStop) {
            setTimeout(() => { try { webRecognition.start(); } catch (e) {} }, 400);
          }
        };
        try { webRecognition.start(); } catch (e) {}
      }
    }

    function stop() {
      manualStop = true;
      listening = false;
      if (mode === "native" && nativePlugin) {
        nativePlugin.stop().catch(() => {});
      } else if (mode === "web" && webRecognition) {
        try { webRecognition.stop(); } catch (e) {}
      }
      return sessionText;
    }

    return {
      get mode() { return mode; },
      get isListening() { return listening; },
      ensurePermission,
      start,
      stop
    };
  })();

  /* ------------------------------------------------------------------ *
   * UI wiring
   * ------------------------------------------------------------------ */
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove("show"), 2200);
  }

  function uid() {
    return "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function fmtDateTime(iso) {
    const d = new Date(iso);
    return d.toLocaleString(undefined, {
      day: "2-digit", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit"
    });
  }

  /* ---- view switching ---- */
  function showView(name) {
    $$(".view").forEach((v) => v.classList.toggle("active", v.dataset.view === name));
    $$(".navbtn[data-nav]").forEach((b) => b.classList.toggle("active", b.dataset.nav === name));
    if (name === "records") renderRecords();
    if (name === "dictionary") renderDictionary();
  }

  /* ---- Records rendering ---- */
  let searchTerm = "";

  function getFilteredSortedRecords() {
    const list = loadRecords();
    const term = searchTerm.trim().toLowerCase();
    let filtered = list;
    if (term) {
      filtered = list.filter((r) =>
        [r.bed, r.patient, r.consultant, r.details].join(" ").toLowerCase().includes(term)
      );
    }
    // Chronology = order the record was SAVED, most recent first.
    return filtered.slice().sort((a, b) => new Date(b.savedAt) - new Date(a.savedAt));
  }

  function renderRecords() {
    const records = getFilteredSortedRecords();
    const wrap = $("#recordsTableWrap");
    const empty = $("#recordsEmpty");
    if (!records.length) {
      wrap.style.display = "none";
      empty.style.display = "block";
      return;
    }
    wrap.style.display = "block";
    empty.style.display = "none";

    const rows = records.map((r) => `
      <tr>
        <td>${escapeHtml(r.bed) || "&mdash;"}</td>
        <td>${escapeHtml(r.patient) || "&mdash;"}</td>
        <td>${escapeHtml(r.consultant) || "&mdash;"}</td>
        <td class="details-clip">${escapeHtml(r.details) || "&mdash;"}</td>
        <td class="cell-muted">${fmtDateTime(r.savedAt)}</td>
        <td>
          <div class="row-actions">
            <button data-edit="${r.id}" title="Edit">&#9998;</button>
            <button data-del="${r.id}" class="del" title="Delete">&#10005;</button>
          </div>
        </td>
      </tr>`).join("");

    wrap.innerHTML = `
      <table class="records">
        <thead>
          <tr>
            <th>Bed No</th><th>Patient</th><th>Consultant</th><th>Details</th><th>Saved</th><th></th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>`;

    wrap.querySelectorAll("[data-edit]").forEach((btn) =>
      btn.addEventListener("click", () => openEditModal(btn.dataset.edit)));
    wrap.querySelectorAll("[data-del]").forEach((btn) =>
      btn.addEventListener("click", () => deleteRecord(btn.dataset.del)));
  }

  function escapeHtml(s) {
    if (!s) return "";
    return s.replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  function deleteRecord(id) {
    if (!confirm("Delete this record? This cannot be undone.")) return;
    const list = loadRecords().filter((r) => r.id !== id);
    saveRecords(list);
    renderRecords();
    toast("Record deleted");
  }

  /* ---- Edit modal (also used to review/confirm a new voice entry) ---- */
  let editingId = null;

  function openEditModal(id) {
    const list = loadRecords();
    const rec = list.find((r) => r.id === id);
    if (!rec) return;
    editingId = id;
    $("#modalTitle").textContent = "Edit record";
    $("#f_bed").value = rec.bed || "";
    $("#f_patient").value = rec.patient || "";
    $("#f_consultant").value = rec.consultant || "";
    $("#f_details").value = rec.details || "";
    $("#modalBackdrop").classList.add("open");
  }

  function openNewEntryModal(prefill) {
    editingId = null;
    $("#modalTitle").textContent = "New ward entry";
    $("#f_bed").value = (prefill && prefill.bed) || "";
    $("#f_patient").value = (prefill && prefill.patient) || "";
    $("#f_consultant").value = (prefill && prefill.consultant) || "";
    $("#f_details").value = (prefill && prefill.details) || "";
    $("#modalBackdrop").classList.add("open");
  }

  function closeModal() {
    $("#modalBackdrop").classList.remove("open");
  }

  function saveModal() {
    const bed = $("#f_bed").value.trim();
    const patient = $("#f_patient").value.trim();
    const consultant = $("#f_consultant").value.trim();
    const details = $("#f_details").value.trim();

    if (!bed && !patient && !consultant && !details) {
      toast("Nothing to save yet");
      return;
    }

    const list = loadRecords();
    if (editingId) {
      const rec = list.find((r) => r.id === editingId);
      if (rec) {
        rec.bed = bed; rec.patient = patient; rec.consultant = consultant; rec.details = details;
        rec.updatedAt = new Date().toISOString();
      }
    } else {
      list.push({
        id: uid(), bed, patient, consultant, details,
        savedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
    }
    saveRecords(list);
    closeModal();
    showView("records");
    toast("Saved");
  }

  /* ---- Voice capture panel (inside the New Entry view) ---- */
  function wireVoicePanel() {
    const orbWrap = $("#orbWrap");
    const statusEl = $("#voiceStatus");
    const transcriptEl = $("#liveTranscript");

    orbWrap.addEventListener("click", async () => {
      if (Voice.isListening) {
        const finalText = Voice.stop();
        orbWrap.classList.remove("listening");
        statusEl.textContent = "Tap the mic to record again";
        if (finalText && finalText.trim()) {
          const parsed = parseTranscript(finalText);
          openNewEntryModal(parsed);
        }
        return;
      }

      if (Voice.mode === "none") {
        toast("Voice dictation isn't available on this device. Please type the entry instead.");
        openNewEntryModal();
        return;
      }

      const ok = await Voice.ensurePermission();
      if (!ok) {
        toast("Microphone permission is needed for voice entry");
        return;
      }

      transcriptEl.textContent = "Listening… speak naturally, e.g. \u201cbed number 4 patient name Rakesh Sharma primary consultant Yatin Sagwekar details fever since 2 days, started on IV fluids\u201d";
      orbWrap.classList.add("listening");
      statusEl.textContent = "Listening — tap again to stop";
      Voice.start((text) => {
        transcriptEl.textContent = text || "Listening…";
      });
    });
  }

  /* ---- Dictionary tab ---- */
  function renderDictionary() {
    const wrap = $("#dictList");
    const entries = Object.entries(dictionary.corrections || {});
    if (!entries.length) {
      wrap.innerHTML = `<div class="empty-state"><div class="glyph">&#128220;</div>Your dictionary is empty. Add a term below.</div>`;
      return;
    }
    wrap.innerHTML = entries.map(([wrong, right]) => `
      <div class="dict-row">
        <div class="pair"><span class="wrong">${escapeHtml(wrong)}</span><span class="right">&rarr; ${escapeHtml(right)}</span></div>
        <button class="btn btn-sm btn-danger" data-dictdel="${escapeHtml(wrong)}">Remove</button>
      </div>`).join("");
    wrap.querySelectorAll("[data-dictdel]").forEach((btn) =>
      btn.addEventListener("click", () => {
        delete dictionary.corrections[btn.dataset.dictdel];
        saveDictionary(dictionary);
        renderDictionary();
      }));
  }

  function addDictionaryEntry() {
    const wrong = $("#dictWrong").value.trim().toLowerCase();
    const right = $("#dictRight").value.trim();
    if (!wrong || !right) { toast("Fill in both fields"); return; }
    dictionary.corrections[wrong] = right;
    saveDictionary(dictionary);
    $("#dictWrong").value = "";
    $("#dictRight").value = "";
    renderDictionary();
    toast("Dictionary updated");
  }

  /* ---- Print & PDF export ---- */
  function buildExportRows() {
    return getFilteredSortedRecords().map((r) => [
      r.bed || "-", r.patient || "-", r.consultant || "-", r.details || "-", fmtDateTime(r.savedAt)
    ]);
  }

  function printRecords() {
    const rows = buildExportRows();
    const win = window.open("", "_blank");
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>WardNotes</title>
      <style>
        body{font-family:Arial,Helvetica,sans-serif;padding:24px;color:#16232e;}
        h1{font-size:18px;margin-bottom:2px;} .sub{color:#5c6b7a;font-size:12px;margin-bottom:16px;}
        table{width:100%;border-collapse:collapse;font-size:11.5px;}
        th,td{border:1px solid #cfd6dd;padding:6px 8px;text-align:left;vertical-align:top;}
        th{background:#0f1b2a;color:#dab86a;}
        tr:nth-child(even) td{background:#f6f8fa;}
      </style></head><body>
      <h1>WardNotes &mdash; Patient Record Sheet</h1>
      <div class="sub">Generated ${fmtDateTime(new Date().toISOString())}</div>
      <table><thead><tr><th>Bed No</th><th>Patient</th><th>Consultant</th><th>Details</th><th>Saved</th></tr></thead>
      <tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(String(c))}</td>`).join("")}</tr>`).join("")}</tbody>
      </table>
      <script>window.onload = () => { window.print(); };<\/script>
      </body></html>`;
    win.document.write(html);
    win.document.close();
  }

  function exportPdf() {
    if (!window.jspdf) { toast("PDF library not loaded"); return; }
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: "landscape" });
    doc.setFontSize(14);
    doc.text("WardNotes - Patient Record Sheet", 14, 14);
    doc.setFontSize(9);
    doc.setTextColor(90, 100, 110);
    doc.text("Generated " + fmtDateTime(new Date().toISOString()), 14, 20);
    doc.autoTable({
      startY: 26,
      head: [["Bed No", "Patient", "Consultant", "Details", "Saved"]],
      body: buildExportRows(),
      styles: { fontSize: 8.5, cellPadding: 3 },
      headStyles: { fillColor: [15, 27, 42], textColor: [218, 184, 106] },
      alternateRowStyles: { fillColor: [246, 248, 250] }
    });
    doc.save("wardnotes-" + new Date().toISOString().slice(0, 10) + ".pdf");
  }

  /* ---- Backup / restore ---- */
  function exportBackup() {
    const data = {
      exportedAt: new Date().toISOString(),
      records: loadRecords(),
      dictionary
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "wardnotes-backup-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function importBackup(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (Array.isArray(data.records)) saveRecords(data.records);
        if (data.dictionary && data.dictionary.corrections) {
          dictionary = data.dictionary;
          saveDictionary(dictionary);
        }
        toast("Backup restored");
        renderRecords();
        renderDictionary();
      } catch (e) {
        toast("Could not read that backup file");
      }
    };
    reader.readAsText(file);
  }

  function clearAllData() {
    if (!confirm("This will permanently delete every saved record on this phone. Continue?")) return;
    saveRecords([]);
    renderRecords();
    toast("All records cleared");
  }

  /* ------------------------------------------------------------------ *
   * Bootstrap
   * ------------------------------------------------------------------ */
  document.addEventListener("DOMContentLoaded", async () => {
    await initDictionary();

    $$(".navbtn[data-nav]").forEach((btn) =>
      btn.addEventListener("click", () => showView(btn.dataset.nav)));

    $("#fabNew").addEventListener("click", () => showView("record"));
    $("#btnAddManual").addEventListener("click", () => openNewEntryModal());

    const doctorList = $("#doctorList");
    (dictionary.doctors || []).forEach((doc) => {
      const opt = document.createElement("option");
      opt.value = doc;
      doctorList.appendChild(opt);
    });
    $("#btnSearchToggle").addEventListener("click", () => {
      $("#searchWrap").classList.toggle("open");
      if ($("#searchWrap").classList.contains("open")) $("#searchInput").focus();
    });
    $("#searchInput").addEventListener("input", (e) => {
      searchTerm = e.target.value;
      renderRecords();
    });

    $("#modalClose").addEventListener("click", closeModal);
    $("#modalBackdrop").addEventListener("click", (e) => { if (e.target.id === "modalBackdrop") closeModal(); });
    $("#modalSave").addEventListener("click", saveModal);

    $("#btnPrint").addEventListener("click", printRecords);
    $("#btnPdf").addEventListener("click", exportPdf);

    $("#dictAddBtn").addEventListener("click", addDictionaryEntry);

    $("#btnExportBackup").addEventListener("click", exportBackup);
    $("#importBackupInput").addEventListener("change", (e) => {
      if (e.target.files && e.target.files[0]) importBackup(e.target.files[0]);
    });
    $("#btnClearAll").addEventListener("click", clearAllData);

    wireVoicePanel();
    showView("records");
  });
})();
