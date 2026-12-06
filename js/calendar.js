/* Add one debate to a calendar, from a debate card.
 *
 * Google Calendar opens a prefilled event. Apple and Outlook each download
 * the same .ics file, built in the page. The event matches the one in the notice email
 * (same UID, so importing both does not duplicate it in Apple Calendar), has
 * no location (calendar apps offer map directions for one), and never holds
 * the meeting link: it points to the debates on the homepage, where Join appears
 * one hour before the start.
 *
 * Used by index.js and structure.js. Load this file before them.
 */

const IC_DEBATE_PAGE = "https://intentcollective.design/index.html#debate";

function icCalEsc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// 20270109T150000Z
function icStamp(d) {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function icDescription(d) {
  return (d.host ? "Live debate hosted by " + String(d.host).replace(/\.+$/, "") + ".\n" : "Live debate.\n") +
    (d.discourse ? "Read the proposition: " + d.discourse + "\n" : "") +
    "The Join link appears on intentcollective.design one hour before the start: " + IC_DEBATE_PAGE;
}

function icGoogleUrl(d) {
  const end = new Date(d.start.getTime() + 60 * 60 * 1000);
  return "https://calendar.google.com/calendar/render?action=TEMPLATE" +
    "&text=" + encodeURIComponent("Intent Collective \u00b7 " + d.subject) +
    "&dates=" + icStamp(d.start) + "/" + icStamp(end) +
    "&details=" + encodeURIComponent(icDescription(d));
}

function icIcsEscape(s) {
  return String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;")
    .replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

// Same UID as the emails (icsUid in debate-schedule.gs): from the sheet's
// Debate ID, which never changes, so a new date or a cancellation updates
// the event instead of adding a second one. Falls back to the Event ID, then
// the start time. SEQUENCE grows with time, so the newest file always wins.
function icUid(d) {
  const k = String(d.debateId || d.eventId || "").replace(/@.*$/, "").replace(/[^A-Za-z0-9]/g, "");
  return "debate-" + (k || d.start.getTime()) + "@intentcollective.design";
}

function icIcsDataUrl(d) {
  const end = new Date(d.start.getTime() + 60 * 60 * 1000);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Intent Collective//Debate//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    "UID:" + icUid(d),
    "SEQUENCE:" + Math.floor(Date.now() / 60000),
    "DTSTAMP:" + icStamp(new Date()),
    "DTSTART:" + icStamp(d.start),
    "DTEND:" + icStamp(end),
    "SUMMARY:" + icIcsEscape("Intent Collective \u00b7 " + d.subject),
    "DESCRIPTION:" + icIcsEscape(icDescription(d)),
    "URL:" + IC_DEBATE_PAGE,
    "END:VEVENT",
    "END:VCALENDAR"
  ];
  return "data:text/calendar;charset=utf-8," + encodeURIComponent(lines.join("\r\n") + "\r\n");
}

// For a debate card: "Add to calendar" in soft ink, then Google, Apple, and
// Outlook, kept together on one line. Apple and Outlook download the
// debate's calendar file from the Debate Schedule script, the same link as
// in the emails, because phones ignore a file built inside the page. A
// debate with no ID falls back to that page-built file.
function calendarLinksHTML(d) {
  if (!d || !d.start || isNaN(d.start.getTime())) return "";
  const key = d.debateId || d.eventId;
  const endpoint = window.IC_CONFIG && window.IC_CONFIG.DEBATE_SCHEDULE_ENDPOINT;
  const file = key && endpoint
    ? `href="${icCalEsc(endpoint + "?action=ics&debate=" + encodeURIComponent(key))}"`
    : `href="${icCalEsc(icIcsDataUrl(d))}" download="intent-collective-debate.ics"`;
  return `<p class="cal-line">Add to calendar<br>` +
    `<a href="${icCalEsc(icGoogleUrl(d))}" target="_blank" rel="noopener">Google<span class="go" aria-hidden="true"></span></a>` +
    `<a ${file}>Apple<span class="go" aria-hidden="true"></span></a>` +
    `<a ${file}>Outlook<span class="go" aria-hidden="true"></span></a></p>`;
}
