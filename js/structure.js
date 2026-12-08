/* ==========================================================================
   Intent Collective: Structure page
   A) Debate schedule: reads sessions from a Google Sheet published to the
      web as CSV, shows upcoming sessions (with US Eastern, Seoul and London
      times) and a collapsed history of past ones. A password-gated form
      lets a host add a session; the Apps Script then emails every fellow.
   B) Fellow registration: a password-gated form that adds a row to the
      private "Fellows" sheet. Nothing from that sheet is ever shown here.

   The list (A) shows on structure.html and index.html. The two forms live
   in the Principal Design Fellow Guide (guide/index.html), which loads
   this file too. Each part runs only where its elements exist.
      The email address must be typed twice and its domain must be able to
      receive mail, so a typo can't create endless bounce notices.

   Both forms post to the same Apps Script Web App
   (apps-script/debate-schedule.gs). See README.md, "Spreadsheets".

   Debate Schedule sheet header row (any order, case-insensitive):
     Host, Date, Subject, Discourse, Meeting, Added
   "Date" is US Eastern time, written like 2026-12-05 10:00
   ========================================================================== */

// Published CSV of the "Debate Schedule" tab (File > Share > Publish to web).
const DEBATE_CSV_URL = (window.IC_CONFIG && window.IC_CONFIG.DEBATE_CSV_URL) || "https://docs.google.com/spreadsheets/d/e/2PACX-1vR9ZJLaJ6cAp46DwDBtRw2M4VN6iZzUb3M94T71lmpiCi7niP7Qsxlnn8wIyrEJj2rxEtlhlKh49afy/pub?gid=335122004&single=true&output=csv";

// The Discourse sheet, used only to offer a searchable list of posts.
const DISCOURSE_CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vQBQ1XXs9ML_5Bmydn824YJlm7xg-_ueJDw7YxhB4RuVVEfRi495R2E5zOLZ16QCoZQ5n8JXN-Gxo54/pub?output=csv";

// Web app URL of the Debate Schedule Apps Script.
const POST_ENDPOINT_URL = (window.IC_CONFIG && typeof window.IC_CONFIG.DEBATE_SCHEDULE_ENDPOINT === "string") ? window.IC_CONFIG.DEBATE_SCHEDULE_ENDPOINT : "https://script.google.com/macros/s/AKfycbwJsylXmVramfW8iNDgVPFtfQ-wBvzfQ9FiJ66OU-4Aejd1-JAqr0lCmQVSOWXc-fiBUw/exec";

// The password is never stored in this file. The Apps Script checks it,
// reading it from its private Script Properties.

const TZ_ET = "America/New_York";
const TZ_SEOUL = "Asia/Seoul";
const TZ_LONDON = "Europe/London";

// A session stays in "upcoming" until this long after it starts.
const SESSION_WINDOW_MS = 60 * 60 * 1000;

const $ = (id) => document.getElementById(id);

let debates = [];
let discoursePosts = [];
let chosenPostUrl = "";

/* ---------------- helpers ---------------- */

function escapeHTML(str) {
  const div = document.createElement("div");
  div.textContent = str == null ? "" : String(str);
  return div.innerHTML;
}

function safeUrl(u) {
  u = (u || "").trim();
  return /^https?:\/\//i.test(u) ? u : "";
}

function pad(n) { return String(n).padStart(2, "0"); }

function slugify(str) {
  return (str || "post").toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-+|-+$)/g, "") || "post";
}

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

async function postJSON(payload) {
  const res = await fetch(POST_ENDPOINT_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" }, // avoids CORS preflight
    body: JSON.stringify(payload),
  });
  return res.json();
}

function setStatus(el, message, kind) {
  el.textContent = message || "";
  el.classList.toggle("is-error", kind === "error");
  el.classList.toggle("is-ok", kind === "ok");
}

/* ---------------- email checks ---------------- */

// Checks that the email's domain has a real mail server (an MX record that
// points to an actual host name). This catches typos in the domain, such as
// "adasd.com". It cannot prove the mailbox itself exists, which is why the
// form also asks for the address twice.
// If the DNS lookup itself fails, the address is let through so that a
// network hiccup never blocks a real fellow. The Apps Script should check too.
async function emailDomainOk(email) {
  const domain = email.split("@")[1];
  if (!domain) return false;
  try {
    const res = await fetch(
      "https://dns.google/resolve?name=" + encodeURIComponent(domain) + "&type=MX"
    );
    const j = await res.json();
    if (j.Status !== 0 || !j.Answer) return false;
    return j.Answer.some(a => {
      if (a.type !== 15) return false;
      const host = String(a.data).replace(/^\d+\s+/, "").trim();
      return /[a-z0-9-]+\.[a-z]{2,}\.?$/i.test(host);
    });
  } catch (err) {
    console.error("Email domain check failed, letting it through:", err);
    return true;
  }
}

/* ---------------- time zones ---------------- */

// How far a zone is ahead of UTC at a given instant, in ms.
function tzOffsetMs(utcMs, tz) {
  const d = new Date(Math.floor(utcMs / 1000) * 1000);
  const p = {};
  new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(d).forEach(x => { if (x.type !== "literal") p[x.type] = parseInt(x.value, 10); });
  const h = p.hour === 24 ? 0 : p.hour;
  return Date.UTC(p.year, p.month - 1, p.day, h, p.minute, p.second) - d.getTime();
}

// Turns a wall-clock time in US Eastern into a real instant. Handles
// daylight saving automatically.
function etWallToDate(y, mo, d, h, mi) {
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  let utc = wall - tzOffsetMs(wall, TZ_ET);
  utc = wall - tzOffsetMs(utc, TZ_ET);
  return new Date(utc);
}

// Accepts "2026-12-05 10:00", "2026-12-05T10:00", or "12/5/2026 10:00 AM".
function parseEtWall(str) {
  str = (str || "").trim();
  let m = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (m) {
    return [+m[1], +m[2], +m[3], m[4] !== undefined ? +m[4] : 10, m[5] !== undefined ? +m[5] : 0];
  }
  m = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?)?/i);
  if (m) {
    let h = m[4] !== undefined ? +m[4] : 10;
    const mi = m[5] !== undefined ? +m[5] : 0;
    const ap = (m[6] || "").toUpperCase();
    if (ap === "PM" && h < 12) h += 12;
    if (ap === "AM" && h === 12) h = 0;
    return [+m[3], +m[1], +m[2], h, mi];
  }
  return null;
}

// "Sat, Mar 6, 9 am EST": minutes only when not on the hour,
// a thin no-break space before am and pm, and non-breaking spaces to keep
// the time and zone on one line.
function fmtZone(date, tz, withZoneName) {
  const p = {};
  new Intl.DateTimeFormat("en-US", {
    timeZone: tz, weekday: "short", month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit", hour12: true,
    timeZoneName: withZoneName ? "short" : undefined,
  }).formatToParts(date).forEach(x => { p[x.type] = x.value; });
  const time = p.hour + (p.minute === "00" ? "" : ":" + p.minute) + "\u202f" + p.dayPeriod.toLowerCase();
  return `${p.weekday}, ${p.month} ${p.day}, ${time}` + (withZoneName ? "\u00a0" + p.timeZoneName : "");
}


/* ---------------- Join link: opens one hour before the debate ---------------- */

// The meeting link is shown only from this long before the start. The meeting
// itself should also keep people waiting until the host opens (Meet: Restricted).
const JOIN_OPENS_MS = 60 * 60 * 1000;

// Each upcoming card has one slot, under the time, that holds the Join button
// once it opens. The page says once, under the cards, when that is.
function joinSlotHTML(d) {
  const url = String(d.meeting).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  return `<span class="join-slot join-top" data-start="${d.start.toISOString()}" data-meeting="${url}"></span>`;
}

// Fills the slots and flips them by itself when the hour arrives. While
// Join is open the card is marked .is-live (thicker red outline) and, on the
// Index, the hero's notice button gives way to "Join the live debate".
// Called after drawing and every 30 seconds.
function updateJoinSlots() {
  const now = Date.now();
  let liveUrl = "";
  let ended = false;
  document.querySelectorAll(".join-slot").forEach(slot => {
    const valid = /^https?:\/\//i.test(slot.dataset.meeting);
    const start = new Date(slot.dataset.start).getTime();
    if (now >= start + SESSION_WINDOW_MS) ended = true;
    const open = valid && now >= start - JOIN_OPENS_MS && now < start + SESSION_WINDOW_MS;
    const card = slot.closest(".debate-card");
    if (card) card.classList.toggle("is-live", open);
    if (open && !liveUrl && card && card.classList.contains("is-next")) liveUrl = slot.dataset.meeting;

    const state = open ? "open" : "closed";
    if (slot.dataset.state === state) return;
    slot.dataset.state = state;

    if (open) {
      const a = document.createElement("a");
      a.href = slot.dataset.meeting;
      a.target = "_blank";
      a.rel = "noopener";
      a.textContent = "Join online";
      slot.replaceChildren(a);
    } else {
      slot.replaceChildren();
    }
    slot.hidden = !open;
  });

  // The next debate's label, above its red outline, counts down in the last
  // hour, then says "Live now". An hour after the start the list is drawn
  // again, so the debate leaves Upcoming.
  document.querySelectorAll(".debate-card.is-next[data-start]").forEach(card => {
    const label = card.querySelector(".entry-meta span");
    const toStart = new Date(card.dataset.start).getTime() - now;
    card.classList.toggle("is-started", toStart <= 0 && card.classList.contains("is-live"));
    if (!label) return;
    label.textContent = toStart > JOIN_OPENS_MS ? "Next debate" : toStart > 0 ? `Starts in ${Math.ceil(toStart / 60000)} min` : "Live now";
  });
  if (ended) renderDebates();

  const heroJoin = document.getElementById("hero-join");
  if (heroJoin) {
    heroJoin.hidden = !liveUrl;
    if (liveUrl) heroJoin.href = liveUrl;
    document.body.classList.toggle("join-live", !!liveUrl);
  }
}

setInterval(updateJoinSlots, 30000);

/* ---------------- debate schedule: load + render ---------------- */

function rowsToDebates(rows) {
  if (!rows.length) return [];
  const header = rows[0].map(h => h.trim().toLowerCase());
  const idx = (name) => header.indexOf(name);
  const iHost = idx("host"), iDate = idx("date"), iSubject = idx("subject");
  const iDiscourse = idx("discourse"), iMeeting = idx("meeting");
  const iLanguage = idx("language");
  const iStatus = idx("status"), iEventId = idx("event id"), iDebateId = idx("debate id");
  const cell = (r, i) => (i > -1 ? (r[i] || "").trim() : "");

  return rows.slice(1).map(r => {
    const parts = parseEtWall(cell(r, iDate));
    return {
      host: cell(r, iHost),
      subject: cell(r, iSubject),
      discourse: safeUrl(cell(r, iDiscourse)),
      meeting: safeUrl(cell(r, iMeeting)),
      language: cell(r, iLanguage) || "English",
      eventId: cell(r, iEventId),
      debateId: cell(r, iDebateId),
      cancelled: /^cancel+ed$/i.test(cell(r, iStatus)),
      start: parts ? etWallToDate(...parts) : null,
    };
  }).filter(d => d.subject && d.start && !isNaN(d.start.getTime()));
}

// The card's times in two lines: "Sat, Mar 6, 9 am EST" /
// "2 pm London · 11 pm Seoul". A city whose date differs gets its weekday
// ("Sun 12 am Seoul"). The second line fits a card at every width, so no
// midpoint is left at a line end. Cancelled and past debates show Eastern
// only.
function whenParts(date, tz) {
  const p = {};
  new Intl.DateTimeFormat("en-US", {
    timeZone: tz, weekday: "short", month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit", hour12: true, timeZoneName: "short",
  }).formatToParts(date).forEach(x => { p[x.type] = x.value; });
  return {
    day: `${p.weekday}, ${p.month} ${p.day}`,
    weekday: p.weekday,
    time: p.hour + (p.minute === "00" ? "" : ":" + p.minute) + "\u202f" + p.dayPeriod.toLowerCase(),
    zone: p.timeZoneName,
  };
}

function debateWhenHTML(d, live) {
  const et = whenParts(d.start, TZ_ET);
  const others = [[TZ_LONDON, "London"], [TZ_SEOUL, "Seoul"]].map(([tz, city]) => {
    const w = whenParts(d.start, tz);
    return (w.day !== et.day ? w.weekday + "\u00a0" : "") + w.time + "\u00a0" + city;
  });
  return `<div class="debate-when"><div>${escapeHTML(et.day + ", " + et.time + "\u00a0" + et.zone)}</div>` +
    (live ? `<div class="tz-extra">${escapeHTML(others.join(" \u00b7 "))}</div>` : "") +
    `</div>`;
}

// A cancelled debate keeps its card, labelled Cancelled, with no Join or
// calendar links and only the Eastern time.
function debateRowHTML(d, isPast, isNext) {
  const live = !isPast && !d.cancelled;
  const links = [];
  if (d.discourse) links.push(`<a href="${escapeHTML(d.discourse)}">Read the proposition<span class="go" aria-hidden="true"></span></a>`);
  if (live && typeof calendarLinksHTML === "function") links.push(calendarLinksHTML(d));

  return `
    <article class="entry-card debate-card${isNext ? " is-next" : ""}${d.cancelled ? " is-cancelled" : ""}" data-start="${d.start.toISOString()}">
      <div class="entry-meta"${d.cancelled || isPast || isNext ? "" : " hidden"}><span>${d.cancelled ? "Cancelled" : isPast ? "Debate" : isNext ? "Next debate" : ""}</span></div>
      <div class="debate-head">
        <h3>${escapeHTML(d.subject)}</h3>
        ${d.host ? `<div class="debate-host">Hosted by ${escapeHTML(d.host)}${d.language && d.language !== "English" ? ` \u00b7 In ${escapeHTML(d.language)}` : ""}</div>` : ""}
        ${debateWhenHTML(d, live)}
      </div>
      ${d.meeting && live ? joinSlotHTML(d) : ""}
      ${links.length ? `<div class="debate-links">${links.join("")}</div>` : ""}
    </article>`;
}

function renderDebates() {
  const stateEl = $("debate-state");
  const upEl = $("debate-upcoming");
  const pastEl = $("debate-past");
  if (!stateEl || !upEl || !pastEl) return;   // the guide has no list
  const now = Date.now();

  const upcoming = debates
    .filter(d => d.start.getTime() + SESSION_WINDOW_MS >= now)
    .sort((a, b) => a.start - b.start);
  const past = debates
    .filter(d => d.start.getTime() + SESSION_WINDOW_MS < now)
    .sort((a, b) => b.start - a.start);

  if (upcoming.length) {
    // The next debate is the first one that is not cancelled.
    const next = upcoming.find(d => !d.cancelled);
    upEl.innerHTML = upcoming.map(d => debateRowHTML(d, false, d === next)).join("");
    upEl.hidden = false;
    stateEl.hidden = true;
    typeset(upEl);
  } else {
    upEl.hidden = true;
    stateEl.hidden = false;
    stateEl.classList.remove("is-error");
    stateEl.textContent = "No upcoming debates are scheduled right now.";
  }

  if (past.length) {
    const byYear = {};
    past.forEach(d => {
      const y = new Intl.DateTimeFormat("en-US", { timeZone: TZ_ET, year: "numeric" }).format(d.start);
      (byYear[y] = byYear[y] || []).push(d);
    });
    const years = Object.keys(byYear).sort((a, b) => b - a);
    pastEl.innerHTML = `
      <details class="past-all">
        <summary>Past debates (${past.length})</summary>
        ${years.map((y, i) => `
          <details class="past-year"${i === 0 ? " open" : ""}>
            <summary>${escapeHTML(y)} (${byYear[y].length})</summary>
            <div class="debate-list">${byYear[y].map(d => debateRowHTML(d, true)).join("")}</div>
          </details>`).join("")}
      </details>`;
    pastEl.hidden = false;
    typeset(pastEl);
  } else {
    pastEl.hidden = true;
    pastEl.innerHTML = "";
  }
  updateJoinSlots();
}

async function loadDebates() {
  const stateEl = $("debate-state") || document.createElement("div");
  if (!DEBATE_CSV_URL || DEBATE_CSV_URL.includes("PASTE_YOUR")) {
    stateEl.textContent = "The debate schedule isn\u2019t connected yet. Paste the Debate Schedule CSV URL into js/structure.js.";
    stateEl.classList.add("is-error");
    return;
  }
  try {
    const res = await fetch(DEBATE_CSV_URL, { cache: "no-store" });
    if (!res.ok) throw new Error("Sheet responded with " + res.status);
    debates = rowsToDebates(parseCSV(await res.text()));
    renderDebates();
  } catch (err) {
    stateEl.textContent = "Couldn\u2019t load the debate schedule. Check that the sheet is published to the web as CSV and that the URL in js/structure.js is correct.";
    stateEl.classList.add("is-error");
    console.error(err);
  }
}

/* ---------------- discourse post picker ---------------- */

async function loadDiscoursePosts() {
  try {
    const res = await fetch(DISCOURSE_CSV_URL, { cache: "no-store" });
    if (!res.ok) throw new Error("Discourse sheet responded with " + res.status);
    const rows = parseCSV(await res.text());
    if (!rows.length) return;
    const header = rows[0].map(h => h.trim().toLowerCase());
    const iName = header.indexOf("name"), iTitle = header.indexOf("title"), iDate = header.indexOf("date");

    // The slug must match how js/discourse.js builds it, so the link opens
    // the right post.
    discoursePosts = rows.slice(1).map((r, i) => {
      const title = iTitle > -1 ? (r[iTitle] || "").trim() : "";
      const date = iDate > -1 ? (r[iDate] || "").trim() : "";
      return {
        name: iName > -1 ? (r[iName] || "").trim() : "",
        title, date, order: i,
        slug: slugify(title || "Untitled") + "-" + (date ? date.replace(/[^0-9]/g, "") : i),
      };
    }).filter(p => p.title);
  } catch (err) {
    console.error("Couldn't load Discourse posts for the picker:", err);
  }
}

function postTime(p) {
  const t = new Date(p.date).getTime();
  return isNaN(t) ? p.order : t;
}

function postUrl(slug) {
  return new URL("/discourse.html#post-" + slug, location.href).href;
}

// One post picker, used by the debate form (the proposition post) and the
// Discourse form (the post a new one follows up on). The chosen link is kept
// in the input's data-url, so either form can read it.
const PICKERS = {
  proposition: { input: "d-post", results: "d-post-results", chosen: "d-post-chosen", name: "d-host" },
  follows: { input: "dc-follows", results: "dc-follows-results", chosen: "dc-follows-chosen", name: "dc-name" },
};

function refreshPostResults(which) {
  const cfg = PICKERS[which] || PICKERS.proposition;
  const input = $(cfg.input);
  const resultsEl = $(cfg.results);
  const chosenEl = $(cfg.chosen);
  const raw = input.value.trim();
  const choose = (url) => {
    input.dataset.url = url;
    if (cfg === PICKERS.proposition) chosenPostUrl = url;
  };

  if (/^https?:\/\//i.test(raw)) {
    choose(raw);
    resultsEl.hidden = true;
    chosenEl.textContent = "Using the pasted link.";
    return;
  }

  choose("");
  chosenEl.textContent = "";

  const q = raw.toLowerCase();
  const host = ($(cfg.name) ? $(cfg.name).value : "").trim().toLowerCase();
  const isHosts = (p) => host && p.name.toLowerCase().includes(host);

  let list = discoursePosts.slice();
  if (q) list = list.filter(p => (p.title + " " + p.name).toLowerCase().includes(q));
  else if (cfg === PICKERS.proposition && host && list.some(isHosts)) list = list.filter(isHosts);

  // The proposition is usually the host's own post. A follow-up answers
  // anyone's, so it lists the newest first.
  list.sort((a, b) => (cfg === PICKERS.proposition ? isHosts(b) - isHosts(a) : 0) || (postTime(b) - postTime(a)));

  resultsEl.innerHTML = "";
  if (!list.length) {
    const empty = document.createElement("div");
    empty.className = "post-result-empty";
    empty.textContent = discoursePosts.length
      ? "No matching posts. Paste a link instead."
      : "No posts loaded. Paste a link instead.";
    resultsEl.appendChild(empty);
  } else {
    list.slice(0, 6).forEach(p => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "post-result";
      btn.setAttribute("role", "option");
      const t = document.createElement("span");
      t.className = "post-result-title";
      t.textContent = p.title;
      const m = document.createElement("span");
      m.className = "post-result-meta";
      m.textContent = p.name;
      btn.append(t, m);
      btn.addEventListener("click", () => {
        choose(postUrl(p.slug));
        input.value = p.title;
        chosenEl.textContent = "Selected: " + p.title + (p.name ? " by " + p.name : "");
        resultsEl.hidden = true;
      });
      resultsEl.appendChild(btn);
    });
    if (list.length > 6) {
      const more = document.createElement("div");
      more.className = "post-result-empty";
      more.textContent = "Keep typing to narrow the list.";
      resultsEl.appendChild(more);
    }
  }
  resultsEl.hidden = false;
}

function initPicker(which) {
  const cfg = PICKERS[which];
  if (!$(cfg.input)) return;
  const run = () => refreshPostResults(which);
  $(cfg.input).addEventListener("input", run);
  $(cfg.input).addEventListener("focus", run);
  if ($(cfg.name)) $(cfg.name).addEventListener("input", () => {
    if (!$(cfg.results).hidden) run();
  });
  document.addEventListener("click", (ev) => {
    if (!ev.target.closest(".post-picker") || !ev.target.closest(".post-picker").contains($(cfg.input))) $(cfg.results).hidden = true;
  });
}

/* ---------------- forms ---------------- */

function setupToggle(btnId, panelId) {
  const btn = $(btnId), panel = $(panelId);
  btn.hidden = false;
  btn.setAttribute("aria-expanded", "false");
  btn.addEventListener("click", () => {
    panel.classList.toggle("hidden");
    btn.setAttribute("aria-expanded", String(!panel.classList.contains("hidden")));
  });
}

function updateWhenPreview() {
  const hint = $("d-when-preview");
  const parts = parseEtWall($("d-when").value);
  const date = parts && etWallToDate(...parts);
  const taken = date && debateOnDay(date);
  $("d-when-taken").textContent = taken ? sameDayMessage(date, taken) : "";
  if (!parts) { hint.textContent = ""; return; }
  // The same three lines as on a debate card.
  const lines = [
    fmtZone(date, TZ_ET, true),
    fmtZone(date, TZ_LONDON, false) + ", London",
    fmtZone(date, TZ_SEOUL, false) + ", Seoul",
  ];
  if (new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).getUTCDay() !== 6) {
    lines.push("Not a Saturday in US Eastern");
  }
  hint.textContent = lines.join("\n");
}

// One debate per day, by the US Eastern date. Cancelled debates free their
// day. The script checks the same, in case the page is out of date.
function etDay(date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ_ET }).format(date);
}

function debateOnDay(start) {
  const day = etDay(start);
  return debates.find(d => !d.cancelled && etDay(d.start) === day);
}

function sameDayMessage(start, d) {
  const day = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ_ET, weekday: "short", month: "short", day: "numeric",
  }).format(start);
  const host = d.host + (d.host.endsWith(".") ? "" : ".");
  return `${day} already has a debate, hosted by ${host} Please choose another day.`;
}

// The form starts on the first free Saturday, 9 am US Eastern, at least
// PREFILL_DAYS ahead. A starting value only: any date can still be chosen.
const PREFILL_DAYS = 28;

function prefillWhen() {
  const input = $("d-when");
  if (input.value) return;
  const [y, m, d] = etDay(new Date()).split("-").map(Number);
  const day = new Date(Date.UTC(y, m - 1, d + PREFILL_DAYS));
  day.setUTCDate(day.getUTCDate() + (6 - day.getUTCDay() + 7) % 7);
  while (debateOnDay(etWallToDate(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), 9, 0))) {
    day.setUTCDate(day.getUTCDate() + 7);
  }
  input.value = day.toISOString().slice(0, 10) + "T09:00";
  updateWhenPreview();
}

function initForms() {
  const endpointReady = POST_ENDPOINT_URL && !POST_ENDPOINT_URL.includes("PASTE_YOUR");

  // ----- debate form -----
  if ($("d-submit")) {
  $("d-when").addEventListener("input", updateWhenPreview);
  initPicker("proposition");

  if (endpointReady) setupToggle("debate-toggle", "debate-composer");
  $("debate-toggle").addEventListener("click", prefillWhen);

  $("d-submit").addEventListener("click", async () => {
    const status = $("d-status");
    const btn = $("d-submit");

    const host = smartQuotes($("d-host").value.trim());
    const parts = parseEtWall($("d-when").value);
    const subject = smartQuotes($("d-subject").value.trim());
    const discourse = safeUrl(chosenPostUrl || $("d-post").value);
    const meeting = safeUrl($("d-meeting").value);
    const language = $("d-language").value || "English";
    const password = $("d-password").value;

    if (!host || !parts || !subject) {
      setStatus(status, "Host name, date and time, and subject are required.", "error"); return;
    }
    const start = etWallToDate(...parts);
    const taken = debateOnDay(start);
    if (taken) {
      setStatus(status, sameDayMessage(start, taken), "error"); return;
    }
    if (!discourse) {
      setStatus(status, "Pick your proposition post from the list, or paste its link.", "error"); return;
    }
    if (!meeting) {
      setStatus(status, "The meeting link must start with http:// or https://", "error"); return;
    }
    if (!password) {
      setStatus(status, "Enter the password.", "error"); return;
    }

    const date = `${parts[0]}-${pad(parts[1])}-${pad(parts[2])} ${pad(parts[3])}:${pad(parts[4])}`;

    btn.disabled = true;
    setStatus(status, "Scheduling\u2026", null);
    try {
      const data = await postJSON({
        type: "debate", host, date, startUtc: start.toISOString(),
        subject, discourse, meeting, language, password,
      });
      if (data.status !== "ok") {
        setStatus(status, data.message || "Something went wrong. Try again.", "error");
      } else {
        debates.push({ host, subject, discourse, meeting, language, start });
        renderDebates();
        ["d-subject", "d-post", "d-meeting", "d-password", "d-when"].forEach(id => { $(id).value = ""; });
        $("d-language").value = "English";
        chosenPostUrl = "";
        $("d-post-chosen").textContent = "";
        $("d-when-preview").textContent = "";
        prefillWhen();
        if (data.emailError) {
          setStatus(status, "Scheduled. The email notice could not be sent: " + data.emailError, "ok");
        } else if (data.queued > 0) {
          setStatus(status, "Scheduled. " + data.emailed + " notices were sent, and " + data.queued + " more will go out automatically as the daily email limit allows.", "ok");
        } else if (data.emailed > 0) {
          setStatus(status, "Scheduled. A notice was emailed to " + data.emailed + (data.emailed === 1 ? " Fellow." : " Fellows."), "ok");
        } else {
          setStatus(status, "Scheduled.", "ok");
        }
      }
    } catch (err) {
      setStatus(status, "Couldn\u2019t reach the posting service. In Apps Script, the deployment must be set to Who has access: Anyone. Also check POST_ENDPOINT_URL in js/structure.js.", "error");
      console.error(err);
    }
    btn.disabled = false;
  });
  }

  // ----- fellow registration form -----
  if (!$("f-submit")) return;
  if (endpointReady) setupToggle("fellow-toggle", "fellow-composer");

  $("f-submit").addEventListener("click", async () => {
    const status = $("f-status");
    const btn = $("f-submit");

    const fellowship = "Design Fellow";   // Principals are recommended, then added by the administrator
    const firstName = $("f-first").value.trim();
    const lastName = $("f-last").value.trim();
    const email = $("f-email").value.trim();
    const email2 = $("f-email2").value.trim();
    const linkedin = $("f-linkedin").value.trim();
    const recommendedBy = $("f-recommender").value.trim();
    const password = $("f-password").value;

    if (!firstName || !lastName || !email) {
      setStatus(status, "First name, last name, and email are required.", "error"); return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      setStatus(status, "Enter a valid email address.", "error"); return;
    }
    if (email.toLowerCase() !== email2.toLowerCase()) {
      setStatus(status, "The two email addresses don\u2019t match.", "error"); return;
    }
    if (linkedin && !safeUrl(linkedin)) {
      setStatus(status, "The LinkedIn link must start with http:// or https://", "error"); return;
    }
    if (!password) {
      setStatus(status, "Enter the password.", "error"); return;
    }

    btn.disabled = true;
    setStatus(status, "Checking email\u2026", null);
    if (!(await emailDomainOk(email))) {
      setStatus(status, "That email\u2019s domain can\u2019t receive mail. Please check for typos.", "error");
      btn.disabled = false;
      return;
    }

    setStatus(status, "Registering\u2026", null);
    try {
      const data = await postJSON({
        type: "fellow", fellowship, firstName, lastName, email, linkedin, recommendedBy, password,
      });
      if (data.status !== "ok") {
        setStatus(status, data.message || "Something went wrong. Try again.", "error");
      } else {
        ["f-first", "f-last", "f-email", "f-email2", "f-linkedin", "f-recommender", "f-password"].forEach(id => { $(id).value = ""; });
        setStatus(status, "Registered: " + firstName + " " + lastName + ".", "ok");
      }
    } catch (err) {
      setStatus(status, "Couldn\u2019t reach the posting service. In Apps Script, the deployment must be set to Who has access: Anyone. Also check POST_ENDPOINT_URL in js/structure.js.", "error");
      console.error(err);
    }
    btn.disabled = false;
  });
}

try {
  initForms();
} catch (err) {
  // A form problem should never stop the debate list from loading.
  console.error("Structure forms failed to initialize:", err);
}

loadDebates();
if ($("d-post") || $("dc-follows")) loadDiscoursePosts();
initPicker("follows");
