/**
 * Intent Collective — News post handler.
 *
 * Paste this into the Apps Script editor bound to the Google Sheet that
 * News reads from (Extensions → Apps Script in that Sheet), then deploy
 * it as a Web App. See README.md, "News — enable posting from the site".
 *
 * This is the News-sheet counterpart to apps-script/discourse.gs (Discourse).
 * They're separate because News and Discourse are separate spreadsheets —
 * each needs its own script bound to its own sheet.
 */

// The password is NOT written here, because this repository is public.
// Set it in Apps Script: Project Settings > Script Properties > PASSWORD.
var PASSWORD = PropertiesService.getScriptProperties().getProperty("PASSWORD");

// If your News tab has a different name, change this to match.
// If it's not found, the script falls back to the sheet's first tab.
var SHEET_NAME = "News";

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);

    if (!PASSWORD || data.password !== PASSWORD) {
      return respond({ status: "error", message: "Incorrect password." });
    }
    if (!data.name || !data.title || !data.link || !data.preview) {
      return respond({ status: "error", message: "Missing required fields." });
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(SHEET_NAME) || ss.getSheets()[0];

    ensureColumns(sheet);
    var found = findPreview(data.link);

    var lastCol = Math.max(sheet.getLastColumn(), 1);
    var header = sheet.getRange(1, 1, 1, lastCol).getValues()[0]
      .map(function (h) { return String(h).trim().toLowerCase(); });

    var row = header.map(function (key) {
      if (key === "name") return data.name;
      if (key === "title") return data.title;
      if (key === "link") return data.link;
      if (key === "preview") return data.preview;
      if (key === "image") return found.image;
      if (key === "source") return found.source;
      if (key === "date") return new Date();
      return "";
    });

    sheet.appendRow(row);

    // Display the Date cell as a date only. The cell still stores the full
    // date and time underneath, so ordering is not affected.
    var dateCol = header.indexOf("date");
    if (dateCol > -1) {
      sheet.getRange(sheet.getLastRow(), dateCol + 1).setNumberFormat("m/d/yyyy");
    }

    return respond({ status: "ok" });
  } catch (err) {
    return respond({ status: "error", message: err.message });
  }
}

/* ---------------- preview images ----------------
 * Reads the page's own preview image (og:image) and publisher name
 * (og:site_name) once, when the link is posted, and saves them in the
 * Image and Source columns. Only the image's web address is saved. The
 * image itself stays on the publisher's server.
 * Instagram and LinkedIn usually hide these behind a login, so those rows
 * stay text only.
 */
function findPreview(link) {
  var out = { image: "", source: "" };
  var yt = youTubeId(link);
  if (yt) return { image: "https://i.ytimg.com/vi/" + yt + "/hqdefault.jpg", source: "YouTube" };
  try {
    var res = UrlFetchApp.fetch(link, {
      muteHttpExceptions: true,
      followRedirects: true,
      headers: { "User-Agent": "Mozilla/5.0 (compatible; IntentCollectiveBot/1.0; +https://intentcollective.design)" }
    });
    if (res.getResponseCode() >= 400) return out;
    var html = res.getContentText().slice(0, 300000);
    var img = metaContent(html, ["og:image:secure_url", "og:image", "twitter:image", "twitter:image:src"]);
    if (img) {
      img = absoluteURL(decodeEntities(img), link);
      if (/^https:\/\//.test(img)) out.image = img;
    }
    out.source = decodeEntities(metaContent(html, ["og:site_name", "application-name"]) || "");
  } catch (err) {}
  return out;
}

function metaContent(html, names) {
  var tags = html.match(/<meta\b[^>]*>/gi) || [];
  for (var n = 0; n < names.length; n++) {
    for (var i = 0; i < tags.length; i++) {
      var t = tags[i];
      var key = (t.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i) || [])[1];
      if (key && key.toLowerCase() === names[n]) {
        var val = (t.match(/\bcontent\s*=\s*["']([^"']*)["']/i) || [])[1];
        if (val && val.trim()) return val.trim();
      }
    }
  }
  return "";
}

function youTubeId(url) {
  var m = String(url).match(/(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
  return m ? m[1] : "";
}

function absoluteURL(src, base) {
  if (/^https?:\/\//i.test(src)) return src.replace(/^http:/i, "https:");
  var origin = (String(base).match(/^https?:\/\/[^\/]+/i) || [""])[0];
  if (src.indexOf("//") === 0) return "https:" + src;
  if (src.charAt(0) === "/") return origin + src;
  return "";
}

function decodeEntities(s) {
  return String(s).replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">");
}

// Adds Image and Source headers if the sheet doesn't have them yet.
function ensureColumns(sheet) {
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var header = sheet.getRange(1, 1, 1, lastCol).getValues()[0]
    .map(function (h) { return String(h).trim().toLowerCase(); });
  ["Image", "Source"].forEach(function (name) {
    if (header.indexOf(name.toLowerCase()) === -1) {
      sheet.getRange(1, header.length + 1).setValue(name);
      header.push(name.toLowerCase());
    }
  });
  return header;
}

/**
 * Run once by hand (select it in the editor and press Run) to fill the
 * Image and Source columns for links posted before this existed. Safe to
 * run again: it only fills empty cells.
 */
function fillMissingPreviews() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME) || ss.getSheets()[0];
  var header = ensureColumns(sheet);
  var iLink = header.indexOf("link"), iImage = header.indexOf("image"), iSource = header.indexOf("source");
  var last = sheet.getLastRow();
  if (last < 2 || iLink === -1) return;
  var rows = sheet.getRange(2, 1, last - 1, header.length).getValues();
  var filled = 0;
  rows.forEach(function (r, k) {
    if (!r[iLink] || (r[iImage] && r[iSource])) return;
    var found = findPreview(String(r[iLink]).trim());
    if (!r[iImage] && found.image) { sheet.getRange(k + 2, iImage + 1).setValue(found.image); filled++; }
    if (!r[iSource] && found.source) sheet.getRange(k + 2, iSource + 1).setValue(found.source);
  });
  Logger.log("Images found for " + filled + " rows.");
}

function respond(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
