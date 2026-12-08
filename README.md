# Intent Collective website

Static site on GitHub Pages, no build step. Push to the default branch to publish. Hard refresh (Cmd/Ctrl+Shift+R) to see changes.

## Files

| Path | What |
|---|---|
| `index.html`, `structure.html`, `discourse.html`, `zeitgeist.html` | The four pages, each with its script in `js/` |
| `principles/` | Visual Identity Principles, linked from every footer |
| `guide/` | Principal Design Fellow Guide, shared by URL only, `noindex`. Holds all four password forms (Discourse post, Zeitgeist link, schedule a debate, register a Design Fellow), folded in their sections. The public pages have none |
| `js/config.js` | The Debate Schedule CSV and the Debate Schedule endpoint |
| `js/anchors.js`, `js/calendar.js`, `js/subscribe.js`, `js/typography.js` | Shared helpers |
| `js/apply.js` | Design Fellow application on Structure (Roles). Emailed to the Gmail by the Debate Schedule script (type `apply`), nothing stored |
| `js/stone.js`, `assets/logo-base.png`, `assets/stone-in-hand.png`, `assets/stone.png` | Easter egg: the Index logo throws its stone, which lands as the principles title's period |
| `css/style.css`, `assets/` | Styles, fonts, logo, wordmark |
| `apps-script/` | Copies of the deployed Apps Scripts. The site never loads them |
| `temporary/` | Design trials. See its README |

Every file here is public. Never put a password or personal data in the repo.

New page: copy the header `<nav class="site-nav">` from an existing page and move `aria-current="page"`.

## Password

One posting password covers every form. It lives in the `PASSWORD` Script Property of the three Apps Script projects (Discourse, Zeitgeist, Debate Schedule) and in the protected Password tab of the Debate Schedule sheet, where Principals read it. Change all four together. A missing property rejects every post. No redeploy is needed.

## Spreadsheets

**Debate Schedule** (its script, `apps-script/debate-schedule.gs`, is bound to it). Shared with Principals as Editors.

- Tab `Debate Schedule`: `Host | Date | Subject | Status | Discourse | Meeting | Added | Event ID | Announced | Debate ID | Language`. Language is one of the names in `LANGUAGES` in the script, English by default, and shows on cards and in emails only when it is not English. To add a language, add it to `LANGUAGES` and to the guide form. Date is US Eastern as plain text, `2027-04-03 10:00`. Status is a dropdown, `scheduled` or `cancelled`. The script keeps Added, Event ID, Announced and Debate ID, which are protected. The form and the script allow one debate per US Eastern day. A cancelled row frees its day.
- Tab `Password`, protected, editable by the owner only.
- Tab `Votes`: `Date | Debate ID | Side | Voter`, made by the script on the first vote from Take a side on the Index. Anonymous, one row per browser and debate (Voter is a random token kept in that browser). Never publish it. The site only receives percentages, from five votes.
- Publish to web covers the Debate Schedule tab only, as CSV. Never the entire document.

**Fellows and Subscribers** (private, set in `FELLOWS_SPREADSHEET_ID`). Shared with nobody, never published.

- `Fellows`: `Fellowship | First Name | Last Name | Email | LinkedIn | Recommended By | Added | Status | Token`
- `Subscribers`: `First Name | Last Name | Email | Added | Status | Token`
- `Outbox`: the email queue, kept by the script.

Status `bounced`, `skip` or `unsubscribed` stops email. Subscribers get email only after confirming. To delete someone on request, delete their row.

**Discourse**: `Name, Title, Date, Content, Link, Tag, Follows`. Follows holds the link to the earlier post a follow-up answers. The script adds the column the first time a follow-up is posted. The two posts link to each other on the site. Content is simple HTML (`p, b, i, u, a, hr`) plus `[img:URL]` and `[video:URL]` (YouTube or Vimeo). Posts are corrected in the sheet. Changing a title changes the post's link.

**Zeitgeist**: `Name, Title, Link, Date, Preview`.

Share Debate Schedule, Discourse and Zeitgeist with each Principal's own Google account as Editor, never by link.

Principals register Design Fellows in the guide. A new Principal Design Fellow is recommended by letter to intentcollectivedesign@gmail.com. The administrator adds them to the Fellows tab with Fellowship set to Principal Design Fellow, shares the sheets, and sends them the guide.

## Debates

Principals follow `/guide/`. The sheet is the master record. The site, the public calendar and every email follow it.

- Never delete a row. Cancel instead. Each change is announced once, and past debates never.
- Sheet menu **Intent Collective**. **Send debate changes now** acts at once instead of within the hour. **Catch up notices and reminders** queues anything missing, after a row was added by hand or the Outbox was cleared. If the menu is missing, open the sheet in a window signed in to one Google account, or run `onOpen` in the script editor.
- The Join link shows on the card from one hour before the start until one hour after, when the debate leaves Upcoming. In the last hour the card label counts down ("Starts in 40 min"), then reads "Live now". It is never emailed, but it is in the published sheet.
- Public calendar: `DEBATE_CALENDAR_ID` in the script, kept in step every hour. Run `syncDebateCalendar` to sync at once.

## Email

- Sent from the account that deploys the script, intentcollectivedesign@gmail.com.
- Order: Principal Design Fellows, Design Fellows, Subscribers. A notice when a debate is scheduled, a reminder 24 hours before, an email for a new date or a cancellation.
- Gmail allows about 100 recipients a day. Up to 40 go at once and the rest wait in the Outbox, up to 90 per hourly run, with 10 a day kept for confirmations. Run `installNoticeTrigger` once to switch on the hourly run.
- Outbox status: `queued`, `sent`, `skipped`, `expired`, `failed`, `replaced`, `cancelled`, `removed` (its debate row was deleted).
- Bounces: `flagBouncedFellows` reads Gmail failure notices and marks people `bounced`. Give it a daily trigger.

## Deploying a script

1. Edit in the Apps Script editor and save.
2. **Deploy > Manage deployments**, pencil, Version **New version**, **Deploy**. Execute as **Me**, access **Anyone**. Never **New deployment**, which changes the URL.
3. Copy the code into `apps-script/` and commit, so the repo matches what runs.

## Measurements

The Principles page states the rules. These are the exact values behind them, moved here on Dec 8 2026. Keep them in step with `css/style.css`.

- Grid: 12 columns on wide screens, 6 on tablets, 4 on phones. Wide screen columns 84px, gutters 12px. Spacing in 4px steps (4, 8, 12, 16, 24, 32, 48, 64, 96).
- Cards: 1px border plus padding = 24px. Next debate 2px red outline, 6px from one hour before, padding reduced by the same amount so content stays put.
- Leading: body 16/25.6 (1.6), pillar and company names 1.4, headings 1.12.
- Tracking: all caps +0.04em. Semibold headings -0.015em, bold hero headline -0.005em.
- Wordmark: header up to 32px tall, manifesto foot 28px. Logo mark matches the three-line headline from 1280px.
- Ties: paragraphs 480px and wider tie the last three words, narrower ones two.
- Triangle: equilateral, 0.5em sides. 12px between side-by-side action labels.
- Menu: on the smallest phones, where a column is barely wider than a label, the labels spread evenly.
- Contrast (WCAG AA needs 4.5:1 for small text), on paper #DEDAD1: ink 11.3:1, soft ink 6.3:1, red 4.7:1. Red on raised paper #EAE7E1: 5.4:1.

## Changing the site

- Check every change at 1280, 390, and the narrow widths in between, in DM Sans, never a fallback face.
- When a change touches a rule in `principles/`, update that line in the same push.

## Backups

`apps-script/backups.gs` runs as the standalone Apps Script project `db_backups` in the IC Drive. It copies every sheet nightly (kept 15 days) and saves a zip of this repository weekly (latest four kept), all in one private Drive folder.

## Troubleshooting

- **Old content after a push:** hard refresh. GitHub Pages caches for a few minutes, and published sheets refresh on a short delay.
- **"Incorrect password":** the Script Property is missing or differs from the Password tab.
- **"Couldn't reach the posting service":** the deployment is no longer Execute as Me, access Anyone.
- **Debates do not load:** check `DEBATE_CSV_URL` in `js/config.js` and that the Debate Schedule tab is published as CSV.
- **Wrong time:** the Date cell must be US Eastern, `2027-04-03 10:00`.
- **An email did not arrive:** check the address, that Status is empty or `confirmed`, and spam.
- **"Delivery incomplete" keeps arriving:** set the bad row's Status to `skip`, then run `flagBouncedFellows`.
