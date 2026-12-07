/* ==========================================================================
   Intent Collective — Zeitgeist
   A) Reads shared links from a Google Sheet published to the web as CSV
      and renders them as cards; clicking one opens an internal detail
      view with the full preview text and a button out to the link.
   B) Lets a fellow share a new link from the page itself, gated by a
      password, the same pattern as Discourse. Posting goes through a
      Google Apps Script Web App (the CSV is read-only). See README.md.

   SETUP — reading
   Header row, any order (case-insensitive):
     Name    - who shared it
     Title   - the shared page/article's headline
     Link    - the URL being shared (required)
     Date    - set automatically by the Apps Script when posting via the site
     Preview - a couple of sentences describing it

   SETUP — posting
   See README.md, "Enable posting from the site", to create the Apps
   Script Web App for this sheet and paste its URL into POST_ENDPOINT_URL.
   ========================================================================== */

(function () {

const SHEET_CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vS8WbPtCB-oy-jEzMEaYbYaRblTYz_J14t6Vy7PzsxeooXoxJtCba41YTzAC_nmQzjyfNYgjB_YfrT0/pub?output=csv";

// Web app URL from the Apps Script that appends new links to the sheet.
const POST_ENDPOINT_URL = ""; // trial: no writes

// The posting password is never stored in this file. The Apps Script
// checks it (see the note in js/discourse.js).

const stateEl = document.getElementById("state");
const gridEl = document.getElementById("entry-grid");
const composerRegionEl = document.getElementById("composer-region");
const detailEl = document.getElementById("post-detail");

let currentEntries = [];

/* ---------------- CSV parsing ---------------- */

function parseCSV(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (char === '"' && next === '"') { field += '"'; i++; }
      else if (char === '"') { inQuotes = false; }
      else { field += char; }
    } else {
      if (char === '"') { inQuotes = true; }
      else if (char === ",") { row.push(field); field = ""; }
      else if (char === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
      else if (char === "\r") { /* skip */ }
      else { field += char; }
    }
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(cell => cell.trim() !== ""));
}

function rowsToEntries(rows) {
  if (!rows.length) return [];
  const header = rows[0].map(h => h.trim().toLowerCase());
  const idx = (name) => header.indexOf(name);

  const iName = idx("name");
  const iTitle = idx("title");
  const iLink = idx("link");
  const iDate = idx("date");
  const iPreview = idx("preview");

  return rows.slice(1).map((r, i) => {
    const title = iTitle > -1 ? (r[iTitle] || "").trim() : "Untitled";
    const date = iDate > -1 ? (r[iDate] || "").trim() : "";
    return {
      name: iName > -1 ? (r[iName] || "").trim() : "",
      title,
      link: iLink > -1 ? (r[iLink] || "").trim() : "",
      date,
      preview: iPreview > -1 ? (r[iPreview] || "").trim() : "",
      slug: slugify(title) + "-" + (date ? date.replace(/[^0-9]/g, "") : i),
    };
  }).filter(e => e.link);
}

/* ---------------- helpers ---------------- */

function slugify(str) {
  return (str || "link").toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-+|-+$)/g, "") || "link";
}

function excerpt(text, len) {
  if (text.length <= len) return text;
  return text.slice(0, len).replace(/\s+\S*$/, "") + "…";
}

function formatDate(d) {
  // Date only, as "Nov 15, 2026". Never shows a time.
  const parsed = new Date(d);
  if (isNaN(parsed)) {
    // Unparseable text: still drop any trailing time so none is shown.
    return String(d).replace(/[T\s]+\d{1,2}:\d{2}(:\d{2})?(\.\d+)?\s*(AM|PM|Z)?$/i, "");
  }
  return parsed.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function escapeHTML(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

function hostFromURL(url) {
  try { return new URL(url).hostname.replace(/^www\./, ""); }
  catch { return ""; }
}


/* ---------------- trial: thumbnails and source names ---------------- */
function youTubeId(url) {
  try {
    const u = new URL(url), h = u.hostname.replace(/^www\.|^m\./, "");
    if (h === "youtu.be") return u.pathname.slice(1).split("/")[0];
    if (h === "youtube.com") {
      if (u.searchParams.get("v")) return u.searchParams.get("v");
      const m = u.pathname.match(/^\/(shorts|embed|live)\/([^/?]+)/);
      if (m) return m[2];
    }
  } catch {}
  return "";
}
function readCache() { try { return JSON.parse(localStorage.getItem("zg-trial-meta") || "{}"); } catch { return {}; } }
function writeCache(c) { try { localStorage.setItem("zg-trial-meta", JSON.stringify(c)); } catch {} }
// Trial only: the article's own preview image (og:image) and publisher name, looked up once and cached.
// The live version would save these in the sheet when a Fellow posts the link.
async function lookUp(link) {
  const cache = readCache();
  if (cache[link]) return cache[link];
  const id = youTubeId(link);
  let meta = { image: "", source: "" };
  if (id) meta = { image: "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg", source: "YouTube" };
  else {
    try {
      const r = await fetch("https://api.microlink.io/?url=" + encodeURIComponent(link));
      const j = await r.json();
      if (j.status === "success") meta = { image: (j.data.image && j.data.image.url) || "", source: j.data.publisher || "" };
    } catch {}
  }
  const found = !!meta.image;
  if (!meta.source) meta.source = hostFromURL(link);
  if (found) { cache[link] = meta; writeCache(cache); }   // a failed lookup is tried again next visit
  return meta;
}
function fillCard(card, link) {
  lookUp(link).then(meta => {
    const src = card.querySelector(".source");
    src.textContent = meta.source || "";
    if (!meta.image) return;
    const img = new Image();
    img.alt = "";
    img.loading = "lazy";
    img.referrerPolicy = "no-referrer";
    img.onload = () => card.querySelector(".thumb").appendChild(img) && card.classList.add("has-thumb");
    img.src = meta.image;
  });
}

/* ---------------- list view ---------------- */

function setState(message, isError) {
  stateEl.hidden = false;
  gridEl.hidden = true;
  stateEl.textContent = message;
  stateEl.classList.toggle("is-error", Boolean(isError));
}

function renderEntries(entries) {
  currentEntries = entries.slice();

  currentEntries.sort((a, b) => {
    const da = new Date(a.date), db = new Date(b.date);
    if (isNaN(da) || isNaN(db)) return 0;
    return db - da;
  });

  if (!currentEntries.length) {
    setState("No links yet. The first link added will show up here.");
    return;
  }

  gridEl.innerHTML = "";
  currentEntries.forEach(e => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "entry-card";
    card.innerHTML = `
      <div class="thumb" aria-hidden="true"></div>
      <div class="source"></div>
      <h3>${escapeHTML(e.title)}</h3>
      <p class="excerpt">${escapeHTML(excerpt(e.preview, 220))}</p>
      <div class="byline">${[e.date ? `<span class="by-date">${escapeHTML(formatDate(e.date))}</span>` : "", e.name ? `<span class="by-name">${escapeHTML(e.name)}</span>` : ""].filter(Boolean).join('<span class="by-sep"> \u00b7 </span>')}</div>
    `;
    card.addEventListener("click", () => { location.hash = "link-" + e.slug; });
    gridEl.appendChild(card);
    fillCard(card, e.link);
  });

  stateEl.hidden = true;
  gridEl.hidden = false;
  typeset(gridEl);
}

/* ---------------- detail view + hash routing ---------------- */

function showList() {
  detailEl.hidden = true;
  if (composerRegionEl) composerRegionEl.hidden = false;
  gridEl.hidden = currentEntries.length === 0;
  stateEl.hidden = currentEntries.length !== 0;
}

function showDetail(entry) {
  if (composerRegionEl) composerRegionEl.hidden = true;
  gridEl.hidden = true;
  stateEl.hidden = true;

  detailEl.hidden = false;
  detailEl.innerHTML = `
    <a href="#" class="back-link" id="back-link">← All links</a>
    <div class="mark-label">${escapeHTML(hostFromURL(entry.link) || "Link")}</div>
    <h1>${escapeHTML(entry.title)}</h1>
    <div class="post-meta">${escapeHTML([entry.date ? formatDate(entry.date) : "", entry.name].filter(Boolean).join(" \u00b7 "))}</div>
    <div class="post-body"><p>${escapeHTML(entry.preview)}</p></div>
    <a class="btn-primary" href="${escapeHTML(entry.link)}" target="_blank" rel="noopener">Visit link<span class="go" aria-hidden="true"></span></a>
  `;
  typeset(detailEl);
  document.getElementById("back-link").addEventListener("click", (ev) => {
    ev.preventDefault();
    history.pushState("", document.title, window.location.pathname + window.location.search);
    showList();
  });
  window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
}

function handleHash() {
  const hash = decodeURIComponent(location.hash || "");
  if (hash.startsWith("#link-")) {
    const slug = hash.slice(6);
    const entry = currentEntries.find(e => e.slug === slug);
    if (entry) { showDetail(entry); return; }
  }
  showList();
}

if (gridEl) window.addEventListener("hashchange", handleHash);

/* ---------------- loading the feed ---------------- */

async function loadEntries() {
  if (!SHEET_CSV_URL || SHEET_CSV_URL.includes("PASTE_YOUR")) {
    setState(
      "Zeitgeist isn\u2019t connected yet. Paste your published Google Sheet CSV URL into js/zeitgeist.js.",
      true
    );
    return;
  }

  try {
    const res = await fetch(SHEET_CSV_URL, { cache: "no-store" });
    if (!res.ok) throw new Error(`Sheet responded with ${res.status}`);
    const text = await res.text();
    const rows = parseCSV(text);
    const entries = rowsToEntries(rows);
    renderEntries(entries);
    handleHash();
  } catch (err) {
    setState(
      "Couldn\u2019t load links from the sheet. Check that it\u2019s published to the web as CSV and that the URL in js/zeitgeist.js is correct.",
      true
    );
    console.error(err);
  }
}

/* ---------------- compose form (part B) ---------------- */

// The form lives in the Principal Design Fellow Guide (guide/index.html).
if (document.getElementById("zg-toggle")) try {
  const composeToggle = document.getElementById("zg-toggle");
  const composer = document.getElementById("zg-composer");
  const composerStatus = document.getElementById("zg-status");
  const publishBtn = document.getElementById("zg-publish");

  if (!POST_ENDPOINT_URL || POST_ENDPOINT_URL.includes("PASTE_YOUR")) {
    composeToggle.hidden = true;
  } else {
    composeToggle.addEventListener("click", () => {
      composer.classList.toggle("hidden");
      composeToggle.setAttribute("aria-expanded", String(!composer.classList.contains("hidden")));
    });
  }

  function setComposerStatus(message, kind) {
    composerStatus.textContent = message || "";
    composerStatus.classList.toggle("is-error", kind === "error");
    composerStatus.classList.toggle("is-ok", kind === "ok");
  }

  if (publishBtn) {
    publishBtn.addEventListener("click", async () => {
      const nameInput = document.getElementById("zg-name");
      const titleInput = document.getElementById("zg-title");
      const linkInput = document.getElementById("zg-link");
      const previewInput = document.getElementById("zg-preview");
      const passwordInput = document.getElementById("zg-password");

      const name = smartQuotes(nameInput.value.trim());
      const title = smartQuotes(titleInput.value.trim());
      const link = linkInput.value.trim();
      const preview = smartQuotes(previewInput.value.trim());
      const password = passwordInput.value;

      if (!name || !title || !link || !preview) {
        setComposerStatus("Name, title, link, and preview are all required.", "error");
        return;
      }
      if (!/^https?:\/\//i.test(link)) {
        setComposerStatus("Link must start with http:// or https://", "error");
        return;
      }
      if (!password) {
        setComposerStatus("Enter the password.", "error");
        return;
      }

      publishBtn.disabled = true;
      setComposerStatus("Publishing…", null);

      try {
        const res = await fetch(POST_ENDPOINT_URL, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" }, // avoids CORS preflight
          body: JSON.stringify({ name, title, link, preview, password }),
        });
        const data = await res.json();

        if (data.status !== "ok") {
          setComposerStatus(data.message || "Something went wrong. Try again.", "error");
          publishBtn.disabled = false;
          return;
        }

        // Optimistic UI: show it immediately, ahead of the sheet's CSV cache
        // refresh (which can lag a few minutes behind the actual edit).
        const newEntry = {
          name, title, link, preview,
          date: new Date().toISOString(),
          slug: slugify(title) + "-" + Date.now(),
        };
        if (gridEl) renderEntries([newEntry, ...currentEntries]);

        nameInput.value = "";
        titleInput.value = "";
        linkInput.value = "";
        previewInput.value = "";
        passwordInput.value = "";
        setComposerStatus("Published. It can take a few minutes to appear on Zeitgeist.", "ok");
      } catch (err) {
        setComposerStatus("Couldn\u2019t reach the posting service. Check POST_ENDPOINT_URL in js/zeitgeist.js.", "error");
        console.error(err);
      }
      publishBtn.disabled = false;
    });
  }
} catch (err) {
  console.error("Zeitgeist composer failed to initialize:", err);
}

// The feed runs on its own page only. The guide loads this file for the form.
if (gridEl) loadEntries();

})();
