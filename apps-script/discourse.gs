/**
 * Intent Collective — Discourse post handler.
 *
 * Paste this into the Apps Script editor bound to the Google Sheet that
 * Discourse reads from (Extensions → Apps Script in that Sheet), then
 * deploy it as a Web App. See README.md, "Enable posting from the site",
 * for full step-by-step instructions.
 *
 * What it does: receives a POST from discourse.html's compose form,
 * checks the password server-side (this is the real security gate — the
 * copy of the password in discourse.js is only for instant UI feedback),
 * and appends a new row with an automatic timestamp.
 */

// The password is NOT written here, because this repository is public.
// Set it in Apps Script: Project Settings > Script Properties > PASSWORD.
var PASSWORD = PropertiesService.getScriptProperties().getProperty("PASSWORD");

// If your Discourse tab has a different name, change this to match.
// If it's not found, the script falls back to the sheet's first tab.
var SHEET_NAME = "Discourse";

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);

    if (!PASSWORD || data.password !== PASSWORD) {
      return respond({ status: "error", message: "Incorrect password." });
    }
    if (!data.name || !data.title || !data.content) {
      return respond({ status: "error", message: "Missing required fields." });
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(SHEET_NAME) || ss.getSheets()[0];

    // A follow-up keeps the link to the earlier post in a Follows column,
    // added at the end of the sheet the first time it is needed.
    var follows = String(data.follows || "").trim();
    if (!/^https:\/\/intentcollective\.design\/discourse\.html#post-[^\s"<>]+$/.test(follows)) follows = "";

    var lastCol = Math.max(sheet.getLastColumn(), 1);
    var header = sheet.getRange(1, 1, 1, lastCol).getValues()[0]
      .map(function (h) { return String(h).trim().toLowerCase(); });
    if (follows && header.indexOf("follows") === -1) {
      sheet.getRange(1, lastCol + 1).setValue("Follows");
      header.push("follows");
    }

    var row = header.map(function (key) {
      if (key === "name") return data.name;
      if (key === "title") return data.title;
      if (key === "content") return data.content;
      if (key === "follows") return follows;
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

function respond(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
