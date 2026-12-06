/* ==========================================================================
   Intent Collective: Index page
   A) Shows every upcoming live debate, soonest first, read from the same
      published Debate Schedule sheet the Structure page uses. The next one
      is highlighted with a red outline. If nothing is scheduled, it shows
      the most recent past debate instead, without the highlight.
   B) Take a side: under the next debate, I agree or I disagree. Votes go to the
      Debate Schedule script (DEBATE_SCHEDULE_ENDPOINT in js/config.js). The
      split shows only after you vote, and only from five votes. The divider
      then moves to it, and only the side ahead keeps its words.
   C) Opens the full manifesto when the page is reached through the
      Manifesto link in the navigation (index.html#manifesto). Scrolling
      to the section is handled by js/anchors.js.

   Debates are scheduled in the guide. The addresses are set in js/config.js.
   ========================================================================== */

const DEBATE_CSV_URL = (window.IC_CONFIG && window.IC_CONFIG.DEBATE_CSV_URL) || "https://docs.google.com/spreadsheets/d/e/2PACX-1vR9ZJLaJ6cAp46DwDBtRw2M4VN6iZzUb3M94T71lmpiCi7niP7Qsxlnn8wIyrEJj2rxEtlhlKh49afy/pub?gid=335122004&single=true&output=csv";

const TZ_ET = "America/New_York";
const TZ_SEOUL = "Asia/Seoul";
const TZ_LONDON = "Europe/London";

// A session stays "upcoming" until this long after it starts.
const SESSION_WINDOW_MS = 60 * 60 * 1000;

const $ = (id) => document.getElementById(id);

/* ---------------- helpers (same logic as js/structure.js) ---------------- */

function escapeHTML(str) {
  const div = document.createElement("div");
  div.textContent = str == null ? "" : String(str);
  return div.innerHTML;
}

function safeUrl(u) {
  u = (u || "").trim();
  return /^https?:\/\//i.test(u) ? u : "";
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

// Turns a wall-clock time in US Eastern into a real instant (handles DST).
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

function rowsToDebates(rows) {
  if (!rows.length) return [];
  const header = rows[0].map(h => h.trim().toLowerCase());
  const idx = (name) => header.indexOf(name);
  const iHost = idx("host"), iDate = idx("date"), iSubject = idx("subject");
  const iDiscourse = idx("discourse"), iMeeting = idx("meeting");
  const iStatus = idx("status"), iEventId = idx("event id"), iDebateId = idx("debate id");
  const cell = (r, i) => (i > -1 ? (r[i] || "").trim() : "");

  return rows.slice(1).map(r => {
    const parts = parseEtWall(cell(r, iDate));
    return {
      host: cell(r, iHost),
      subject: cell(r, iSubject),
      discourse: safeUrl(cell(r, iDiscourse)),
      meeting: safeUrl(cell(r, iMeeting)),
      eventId: cell(r, iEventId),
      debateId: cell(r, iDebateId),
      cancelled: /^cancel+ed$/i.test(cell(r, iStatus)),
      start: parts ? etWallToDate(...parts) : null,
    };
  }).filter(d => d.subject && d.start && !isNaN(d.start.getTime()));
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
  if (ended) loadNextDebate();

  const heroJoin = document.getElementById("hero-join");
  if (heroJoin) {
    heroJoin.hidden = !liveUrl;
    if (liveUrl) heroJoin.href = liveUrl;
    document.body.classList.toggle("join-live", !!liveUrl);
  }
}

setInterval(updateJoinSlots, 30000);

/* ---------------- next debate ---------------- */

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
function debateCardHTML(d, label, isPast, isNext) {
  const live = !isPast && !d.cancelled;
  if (d.cancelled) label = "Cancelled";
  const links = [];
  if (d.discourse) links.push(`<a href="${escapeHTML(d.discourse)}">Read the proposition<span class="go" aria-hidden="true"></span></a>`);
  if (live && typeof calendarLinksHTML === "function") links.push(calendarLinksHTML(d));

  return `
    <article class="entry-card debate-card${isNext ? " is-next" : ""}${d.cancelled ? " is-cancelled" : ""}" data-start="${d.start.toISOString()}">
      <div class="entry-meta"${label ? "" : " hidden"}><span>${escapeHTML(label)}</span></div>
      <div class="debate-head">
        <h3>${escapeHTML(d.subject)}</h3>
        ${d.host ? `<div class="debate-host">Hosted by ${escapeHTML(d.host)}</div>` : ""}
        ${debateWhenHTML(d, live)}
      </div>
      ${d.meeting && live ? joinSlotHTML(d) : ""}
      ${links.length ? `<div class="debate-links">${links.join("")}</div>` : ""}
    </article>`;
}

function showNextDebate(debates) {
  const stateEl = $("next-debate-state");
  const cardEl = $("next-debate");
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
    cardEl.innerHTML = upcoming
      .map(d => debateCardHTML(d, d === next ? "Next debate" : "", false, d === next))
      .join("");
    cardEl.hidden = false;
    stateEl.hidden = true;
    typeset(cardEl);
    updateJoinSlots();
    if (next) setupVote(cardEl.querySelector(".debate-card.is-next"), next.debateId);
    return;
  }

  // Nothing scheduled: show the most recent debate from the archive.
  stateEl.hidden = false;
  stateEl.classList.remove("is-error");
  if (past.length) {
    stateEl.textContent = "No debate is scheduled right now. Here is the most recent one.";
    cardEl.innerHTML = debateCardHTML(past.find(d => !d.cancelled) || past[0], "Most recent debate", true, false);
    cardEl.hidden = false;
    typeset(cardEl);
  } else {
    stateEl.textContent = "No debates are scheduled right now. The next one will appear here.";
  }
}

async function loadNextDebate() {
  const stateEl = $("next-debate-state");
  if (!stateEl) return;
  try {
    const res = await fetch(DEBATE_CSV_URL, { cache: "no-store" });
    if (!res.ok) throw new Error("Sheet responded with " + res.status);
    showNextDebate(rowsToDebates(parseCSV(await res.text())));
  } catch (err) {
    stateEl.hidden = false;
    stateEl.classList.add("is-error");
    stateEl.textContent = "Couldn\u2019t load the next debate. See all debates on the Structure page.";
    console.error(err);
  }
}

/* ---------------- take a side ---------------- */

// One anonymous vote per browser and debate, changeable. The token is random
// and kept only in this browser. Until the script answers vote requests the
// row stays away, so nothing half-working shows.
const VOTE_ENDPOINT = window.IC_CONFIG && window.IC_CONFIG.DEBATE_SCHEDULE_ENDPOINT;
const VOTE_SIDES = { agree: "Agree", disagree: "Disagree" };

function store(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key) || "";
    localStorage.setItem(key, value);
  } catch (e) { return ""; }
}

async function setupVote(card, debate) {
  if (!card || !debate || !VOTE_ENDPOINT) return;
  let split;
  try {
    split = await (await fetch(VOTE_ENDPOINT + "?action=votes&debate=" + encodeURIComponent(debate), { cache: "no-store" })).json();
  } catch (e) { return; }
  if (split.status !== "ok") return;

  const key = "ic-vote-" + debate;
  let mine = store(key);
  const row = document.createElement("div");
  row.className = "vote-row";
  row.innerHTML = Object.keys(VOTE_SIDES).map(s => `<button type="button" data-side="${s}"></button>`).join("");
  card.appendChild(row);
  const agree = row.firstChild;

  // Once the split shows, the divider moves to it and only the side ahead
  // keeps its words (both on a tie). The pick stays black. The first time,
  // the divider slides from the middle.
  const render = () => {
    const shown = !!mine && split.agree != null;
    for (const b of row.children) {
      const s = b.dataset.side;
      const label = shown ? `${VOTE_SIDES[s]} ${split[s]}%` : "I " + VOTE_SIDES[s].toLowerCase();
      const behind = shown && split[s] < 50;
      b.textContent = behind ? "" : label;
      b.setAttribute("aria-label", label);
      b.setAttribute("aria-pressed", s === mine);
      b.classList.toggle("is-picked", s === mine);
    }
    if (!shown) return;
    if (!row.classList.contains("is-split")) {
      row.classList.add("is-split");
      agree.style.flexBasis = "50%";
      row.offsetWidth; // starts the slide from the middle
    }
    agree.style.flexBasis = split.agree + "%";
  };
  render();

  row.addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-side]");
    if (!b || b.dataset.side === mine) return;
    mine = b.dataset.side;
    store(key, mine);
    let voter = store("ic-voter");
    if (!voter) store("ic-voter", voter = crypto.randomUUID());
    render();
    try {
      const res = await fetch(VOTE_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" }, // avoids CORS preflight
        body: JSON.stringify({ type: "vote", debate, side: mine, voter }),
      });
      const j = await res.json();
      if (j.status === "ok") { split = j; render(); }
    } catch (err) { console.error(err); }
  });
}

/* ---------------- manifesto link ---------------- */

// The Manifesto link in the navigation opens the full text.
function openManifestoIfLinked() {
  if (location.hash !== "#manifesto") return;
  const full = $("manifesto-full");
  if (full) full.open = true;
}

window.addEventListener("hashchange", openManifestoIfLinked);
openManifestoIfLinked();
loadNextDebate();
