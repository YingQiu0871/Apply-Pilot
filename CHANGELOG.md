# Changelog

## 0.12.0 — 2026-12-27

Focus on jobs and internships, or on PhD positions:

- Choose the focus in step 2 of the setup guide, in Settings, or with `apply-pilot focus job|phd`. Profiles without a focus work as before. Your own scoring criteria are kept.
- PhD: scores topic, funding, eligibility, dates and supervisor. The review card lists deadline, funding, supervisor, requirements you may not meet and required documents. Positions that state they are unfunded can be excluded. Letters are motivation letters; a draft that claims to have read papers is rejected. Follow-ups are counted from the deadline.
- Jobs: the review card lists deadline, contract and pay. Countries and job-board keys can be set in the guide. Without a choice, Adzuna, Jooble and Careerjet search only France, as before. A board that covers none of the chosen countries is turned off, and the guide says so.
- Titles that clearly belong to the other focus are skipped.
- A deadline is used only if its day appears in the posting. A past date counts only if its year stands next to it. It is saved in the tracker notes. The Today page lists evaluated postings that close within 30 days, and letters are drafted for the nearest deadline first.

Panel:

- Four pages instead of ten: Today, Applications, Activity and Settings. Overview is part of Today, follow-ups are a tab of Applications, and everything to set up is a tab of Settings. Links to the old pages still work.
- Today shows what waits for your decision first. The run log is folded away; its last line and any error stay in view.
- Review cards show deadline, funding, contract, pay and requirements you may not meet. The rest opens under "Details". Ten postings are shown at first.
- AI agents and job sources are lists. Each one opens for its key, model or search terms, and sources that are on come first.
- Experience and preferences can be edited from Settings, and the application answers are grouped.
- On phones the four pages fit on one line.
- The to-do list has one line per application. Offers, interviews and requests come first, then what closes within two weeks. With nothing to review it takes the main column.
- Applications can be sorted by latest activity, deadline or score, and show the deadline of postings you have not decided on.
- More error messages appear in Chinese in the Chinese panel.

Notes and export:

- Deadlines are also read from notes such as `DDL: 2027-01-10` and `2027-01-17 23:59 CET 截止`. "No fixed deadline" and opening days are no longer taken for one.
- A posting you have not decided on no longer shows an application, interview or rejection because its description mentions one.
- The timeline is in date order even if the notes are not.
- The Excel export needs no extra package any more and has a Deadline column. `exceljs`, which had known vulnerabilities, is gone.

Less work for the AI:

- Choose how much to use an AI: rules first (default), all by AI, or none. By rules, postings are sorted by how well they match your search terms and experience, plainly worded rejections and receipts are sorted, and follow-ups are written from a fixed text in English, French, German or Chinese. Your own text goes in `writing.followup` in `profile.json`.
- Without an AI, each posting gets its match, deadline and exclusions, but no score. Any of them can be sent to an AI later.
- The best matches are evaluated first.

AI connections:

- New: opencode and the Claude API. Settings › AI agent has presets for common OpenAI-compatible services and can list their models.
- A backup is used when the chosen AI is signed out, over its limit or unavailable.
- `apply-pilot mcp` lets an agent read your applications and hand in evaluations and follow-ups for review.
- `eval run --provider anthropic` uses a current model and no longer sends settings that newer models refuse.

Automation (in Settings, everything is off until you turn it on):

- Daily report with new postings, close deadlines, due follow-ups and what waits for you. It is sent through your own mailbox to one address you enter, after a test message. It can be limited to numbers.
- Daily run at a set time through Task Scheduler, launchd or cron.
- Cloud search in a private GitHub repository or on your own server. Only sources and search terms go there. Sources read there in the last 36 hours are skipped locally.

Mail:

- Automatic mail from recruiting systems is read, including rejections and interview invitations from no-reply addresses. It must be about an application and name an employer you had already applied to, or come from its domain. If it could belong to several applications, you choose; it is not sent to the AI. No reply is drafted for no-reply addresses. Mail from before the last check is not read again.
- Mail recognised as sign-in codes, password mail, adverts or mailing lists is not sent to the AI; the log says how many were left out. If a person mentions a code or password, you sort the message yourself. A meeting passcode does not hide an invitation.
- When several applications share a contact or a domain, the first or best guess was taken before. Now you choose unless the message names one role.
- When the AI gives no usable answer, the message waits for you to sort. Before, it was lost.
- Mail from systems shared by many employers, such as SmartRecruiters or Workday, is no longer matched by the system's address alone.
- Automatic messages are sorted by content, except out-of-office replies. All were logged as "auto-reply" before.

Scans:

- Up to six sites are read at the same time. Sources on the same site are read one after another.
- A job feed that returns a web page is reported as an error instead of "0 found". The same check covers Teamtailor, Personio, Euraxess and Institut Pasteur.
- Job sources shows when each board was last read and what it found. Sources that failed are listed on the Today page.

Other:

- `apply-pilot home PATH` refuses a folder whose tracker cannot be saved safely, as the panel does.
- Saving a letter no longer overwrites tracker changes made while the PDF was being written.
- Different PhD projects at one university are no longer treated as one posting.
- A tracker file that is empty or has only a title can be used.
- Choosing "Other IMAP server" shows the server field, and keys or mailbox details being typed are kept when the page refreshes.
- Small grey text and dark-mode buttons have more contrast, and applications can be opened from the keyboard.
- Interface texts, README and privacy policy are shorter. Corrected: the policy said that forms are never filled and passwords never stored, but prefill fills forms when you start it, and the mailbox app password is kept in `.env`.

## 0.11.0 — 2026-12-27

Connecting an AI agent:

- Claude Code, Codex, opencode and DeepSeek Harness are found when they are installed outside PATH: npm's global folder, `~/.local/bin`, and the folders their own installers use. The AI page shows the full path of what was found.
- The current DeepSeek Harness works again. Its launcher and its tool registry had changed.
- Codex runs with its shell, plugins and MCP servers switched off. Before, only its read-only sandbox was on, and an MCP server from the user's own Codex settings could still read files. When the list of servers cannot be read, Codex is not started.
- New: any OpenAI-compatible API, such as Ollama, LM Studio or OpenRouter. Enter the address and the model name; the key is optional. http:// is accepted only for this computer and the local network.
- A model name can be set for Claude Code, Codex and DeepSeek.
- One press on "Use and test" chooses an agent and tests it. An agent that has been removed, or whose sign-in has run out, no longer counts as set up.
- API calls have a time limit, and are tried once more when the server is busy. A wrong model name is reported as such.
- "Open in terminal" on Windows starts the agent inside the new window, in the data folder.

First run and layout:

- A guide of eight steps opens for a new user: installation check and data folder, application tracker, AI and its connection test, CV, personal details, likes and dislikes, job sources, first search. It can be left and resumed, any step can be reopened, and it runs in Chinese and English.
- The CV is read from a PDF, Word or text file on your computer. Contact details found in it are filled into the personal details for you to check, and the file is kept in the data folder for upload fields.
- Likes, dislikes and preferred places are weighed in the score. Employers, places and title words can be ruled out, and the weight of each point can be set in the panel.
- The AI step shows how to install and sign in to Claude Code and Codex. It does not open by itself for someone who already has applications.
- Before a CV goes to the AI, the computer takes out email addresses, phone numbers, links, and lines labelled as address, birth date, nationality or ID number. The guide says how many were removed. Names and unlabelled addresses are not recognised. The full CV stays in the data folder.
- The panel adapts to its window, from 320 pixels to very wide screens. The side bar shrinks to icons, then becomes a top bar, and the language and theme buttons stay visible. The desktop window can be made narrower and fits small screens.
- The example languages in a new profile are no longer offered as the user's own.
- Examples and tests use neutral companies and experience, and a test checks the repository for real email addresses, phone numbers and user folders.

Your own application table:

- Import works with tables of any layout. Columns are recognised by name in more languages, then by content, and the panel lets you correct every column, status and date format before anything is written. The correction is remembered for the same layout. On the command line: `import PATH --map "company=Firma,role=Titel"`.
- Tables that were not recognised are shown instead of being passed over. Columns with no place in the tracker, and dates or links that cannot be read, go into the notes instead of being dropped. A row without a readable date keeps an empty date; it used to get today's.
- CSV files saved by Excel in GBK, UTF-16 or Western encodings are read. More date formats are understood, and month-first dates are told apart where the column shows it.
- Statuses that negate or wait ("not applied", "awaiting reply", 待投递, 待回复) were read as their opposite. Fixed. The preview shows how every status is read.
- Chinese and Japanese company names and roles take part in the duplicate check. They were ignored before.
- An import no longer counts as contact with the employer, which had put off follow-ups.
- An import leaves out only rows that are certainly there already, and names them; you can import them anyway. Rows that only look alike are imported and listed. The tracker is backed up first.
- "University of Oslo" and "University of Bergen" no longer count as the same employer.
- A tracker with exactly the Apply-Pilot columns can be used where it is. Files with other columns or encodings are refused there, because saving would damage them. The same check applies when a data folder is chosen and on every save, and changing a status touches only the status and the notes of that row.

Also fixed:

- Contact details are taken out of a CV in more forms (US and labelled phone numbers, table layouts, passport numbers), periods such as 09.2024 - 06.2025 stay, and you can see the text before it is sent.
- Switching the data folder no longer carries over keys, mailbox settings or a chosen CV from the previous folder.
- A malformed address opened by another web page could stop the panel.
- "In the future" or "no doubt" in a sentence no longer excuses a claim on the never-claim list.
- A decision made in the panel during a run was undone when the run saved its next result.
- When more mail was waiting than one check reads, the older messages were passed over for good. They are now read in order.
- Postings that differ only by a number in the query (`?gh_jid=1`, `?p203551`) were taken for the same posting.
- Accents and Chinese characters could break in long answers and pasted text.
- `--url=https://…?a=b` lost everything after the second `=`.
- The panel's data can no longer be read by a web page that points its own domain at this computer.
- When the port is taken by a panel for another data folder, `ui` opens the right folder on a free port.
- Letter check: "pharmacodynamics" and "dynamic light scattering" are not stock phrases, a curly apostrophe in "haven’t" is understood, and claims written in Chinese are checked.
- Accents written as HTML entities in postings are read. A job board that does not answer is given up after 30 seconds. France Travail with no results is no longer an error.
- Silent rejections: a note with "ghosted" or 默拒 gets its own label and stage under Rejected.

## 0.10.1 — 2026-11-18

- Offers have a place of their own: an "Offers" tile on the Overview and an "Offers" filter on the Applications page. They were counted under "Replies / interviews" before, where an offer was easy to miss. An offer also leads the "Needs you" list.
- The six Overview tiles stand in two rows of three in a narrower window.
- Chinese label for the Offer status: 录取.

## 0.10.0 — 2026-11-16

Form prefill was checked against live application pages on Greenhouse, Lever, Ashby, Workable and Recruitee, read-only or with dummy values, and never submitted. What that turned up is fixed here.

- Dropdowns drawn by the page, which are not real select fields, are filled: the list is opened, read, and the option that matches your prepared answer is chosen. This covers the dropdowns of Greenhouse and Workable, and button dropdowns of the kind Workday uses. With no matching option the dropdown is closed again and listed for you. A consent dropdown with a single option takes it when you prepared "agree to terms".
- When a cookie banner or another layer covers the form, nothing under it is pressed. The panel says so: close the banner in the browser window, then press "Fill the current page".
- Filling a page again keeps what is already there. A field that has a value, typed by you or filled before, is not overwritten.
- Questions are read correctly on more pages: Lever questions that have no label element, upload boxes whose button only says "Attach" or "Upload", labels that contain icons, and the required mark is no longer taken for the question.
- Several checkboxes under one question count as one field. They are left for you and listed once, instead of once per box.
- A résumé is not attached to a box that offers to autofill the form from it.
- Fields inside web components (open shadow roots) are found and filled.
- The panel lists the fields that were planned but did not take, next to the ones still yours to fill.
- A form that sits in a frame from another site is named as such instead of "no form fields".

Not checked: SmartRecruiters shows a CAPTCHA to automated checks, and Workday needs an account, so neither was tested on the live site.

## 0.9.0 — 2026-11-16

- Applications page: log progress from the panel. Open an application, choose a status, write a note and press Log; the note gets today's date. "Add application" records one you found or sent yourself, with the same duplicate check as the command line.
- Form prefill fills groups of radio buttons. A Yes / No question takes the side your prepared answer starts with, in English, French, German, Spanish or Chinese.
- Form prefill works page by page: turn the page in the browser window, then press "Fill the current page" on the Today page (or `prefill NUM --next`). Nothing presses Next or Submit for you.
- A second prefill no longer needs the first window closed: it opens a new tab in the window that is already open.
- Two applications at the same company with identically worded roles now count as duplicates, also when the wording is all common words such as "Intern".

## 0.8.0 — 2026-11-16

- The panel opens on the Overview, which is now the first page. A line at the top says what to do next: finish setup, watch a run in progress, review waiting results, or start today's work.
- New Settings page: the mailbox, application answers, site sign-ins and the data folder moved there from Job sources and Tools. Job sources now holds only job sources; Tools holds import, scans, checks and export.
- A tracked application without a link is no longer offered for a cover letter and then listed as an unreadable page. The posting link is read the same way everywhere, also when a remark follows it in the tracker.
- Removed: the `careerops` bridge command and `eval pipeline`. `today` evaluates pending postings through the chosen AI and puts the results in the review queue; `eval run` still scores one file through a model API.
- Cleanup: unused code, strings and exports removed; the Tools page descriptions match the current sources.

## 0.7.2 — 2026-11-02

- Today page: a new "Evaluate specific postings" box takes job links you found yourself, one per line, up to 20. Each page is read, scored by the AI and listed for your decision like a scanned posting. A link evaluated, skipped or queued before is evaluated again and replaces its earlier pending result.
- "Evaluate only" keeps handling postings the scan found. With none left, the run says so and points to the paste box instead of ending with "0 of 0".
- Command line: `apply-pilot today URL...` evaluates those links only.

## 0.7.1 — 2026-11-02

- Today page: a decision made with the mouse now updates the list at once. The list skipped re-rendering while the clicked button still had focus, so an approved or ignored card stayed on screen until focus moved; the decision itself was recorded.
- The same fix applies to the Job sources, mailbox and answers cards.

## 0.7.0 — 2026-10-31

- Form prefill: open an application from the Applications page and press "Prefill the application form". Apply-Pilot opens the page in a visible window on the sign-in profile, reads the form, asks the AI which prepared answer belongs in each field, and fills those. The window stays open for you to check, finish and submit. Nothing is clicked: no submit, no next, no send.
- Application answers: a card on the Job sources page holds the answers a form may use (name, contact, nationality, dates, work authorization, CV and cover letter files, consent). The AI sees only answer names and field texts, never your values, and cannot invent an answer. A consent box is ticked only when "agree to terms" is set. Fields it cannot map are listed for you.
- Uses the Chrome or Edge on your computer through its own debugging protocol; no extra download. New command: `prefill NUM`.

## 0.6.0 — 2026-10-31

- Mailbox: set up Gmail, Yahoo, iCloud or another IMAP server with an app password on the Job sources page. Today's work then reads new mail read-only, matches each message to a tracked application by contact, sender domain or subject, and hands only matched messages to the AI. The AI sorts them (positive, interview, asked for more, rejected, auto-reply, other), writes a one-line summary and a reply draft when one is needed.
- Replies wait on the Today page. "Log in the tracker" records the message and moves the status forward (Responded, Interview, Rejected), never back. Copy the reply or open it in your mail app, then "I replied, log it". Nothing is sent, marked read, moved or deleted.
- Each message is looked at once. Mail-list and robot mail is skipped before matching. Personal Outlook.com and Hotmail accounts need OAuth and are not supported yet.
- New: "Check mail only" on the Today page, `today --only mail`, `mail`, `mail test`. New dependencies: imapflow and mailparser.

## 0.5.6 — 2026-10-30

- New users no longer get Euraxess by default, because its robots.txt disallows automated reading of its search pages. Their search terms now become a jobRxiv source. Euraxess stays available on the Job sources page with a note, and existing setups are not changed.

## 0.5.5 — 2026-10-30

- Apply-Pilot is now a desktop app with its own window on Windows, macOS and Linux, built with Electron. The panel is the same, without a browser tab or address bar. Packages: `.msi` (upgrades earlier versions), `.dmg` for Apple silicon and Intel, `.AppImage` and `.deb`.
- The window page has no Node access, links open in your normal browser, and only one copy runs at a time. It uses port 4321, or a free port if that is taken. Quitting asks first while a task runs.
- On macOS and Linux the app reads your login shell's `PATH`, so it finds agents installed from a terminal.
- The Windows installer no longer includes a separate Node.js: `apply-pilot.cmd` runs through the app. `apply-pilot ui` still works in a browser.
- DeepSeek Harness no longer fails with "Cannot find package" after installing: the installer now starts the app through Explorer, because Windows passes the installer's Redirection Trust protection to programs it starts, and that protection blocks the junctions dsh uses. If it still happens, the AI page says to reopen the app.
- The installer grows to about 100 MB. macOS packages are ad-hoc signed and not notarized.

## 0.5.4 — 2026-10-30

- Sign in to a site: on the Job sources page, open a site in a separate browser profile and sign in once. Opening a site adds it to the list, and Apply-Pilot then reads that site signed in. Other sites still use an empty throwaway profile.
- The profile is in `browser/` in your data folder and is added to `.gitignore`. Known mail sites and local addresses are refused. Remove a site, or delete all sign-ins, on the same page.
- New command: `login URL`, `login list`, `login remove SITE`, `login clear`.

## 0.5.3 — 2026-10-30

- Pages that need JavaScript are now read in the Chrome or Edge on your computer, without extra downloads. It runs headless with an empty throwaway profile, so it has none of your sign-ins, and it only reads: no clicks, no typing. Turn it off with `profile.daily.browser: false`.
- It opens public web pages only, never local addresses. A page asking for a human check is left for you to open.
- "Try again next run" on postings Apply-Pilot could not read. `doctor` shows which browser it found. Set `APPLY_PILOT_BROWSER` to choose one.
- `jd --browser` no longer needs Playwright. LinkedIn scanning still does.

## 0.5.2 — 2026-10-30

- Academic sources on the Job sources page: DAAD PhDGermany, jobRxiv, PhDFinder and Institut Pasteur. None needs a key. They are off until you turn them on.
- Academic sources skip the internship title rule, which would drop PhD positions. Their search terms decide instead, and the location rule still applies.
- Mojeek and SearXNG are on the Job sources page. Web search now uses any engine that has its key.
- Overview: the follow-up card lines up with the other cards.
- Job descriptions: Apply-Pilot now identifies itself instead of posing as a browser, reads the page when structured data holds only a teaser, and no longer stops at a small `<article>` or `<main>`.

## 0.5.1 — 2026-10-30

- New Job sources page: enter keys for France Travail, Adzuna, Jooble, Careerjet and Brave Search, turn sources on or off, edit search terms and send one small test request. No more editing `.env` or `profile.json` by hand for this. The old `profile.json` is kept as a backup.
- New command: `sources`, and `sources test ID`.

## 0.5.0 — 2026-10-30

- Cover letters: today's work drafts one for each tracked application with status Evaluated and a score at or above the Apply threshold (default 80/100), up to `profile.daily.letters` per run (default 3).
- Letters wait in the review queue. Edit one on the Today page, then save it. Saving writes `Cover_Letter.txt`, `.docx` and, with Word or LibreOffice, `.pdf` to a new folder under `output/letters/`, and logs it in the tracker. Nothing is sent and the status does not change.
- Answers are checked: forbidden claims and square-bracket placeholders are refused, also after you edit. Stock phrases and other writing issues are shown on the card.
- Optional `writing.letterTemplate` (`{ "file": "...", "first": 3, "last": 16 }`) fills your own .docx template, keeping its photo and styles. `writing.letterLanguage` sets the language (default English).
- New: `today --only letters`, and `review approve ID` saves a letter.

## 0.4.2 — 2026-10-30

- AI page: cards keep their layout when you choose an AI or run a test. Status labels have their own row, the result has a reserved place, and a long error is folded under "Details".
- A failed dsh start now shows the missing module first.

## 0.4.1 — 2026-10-30

- DeepSeek Harness (`dsh`) is a new AI choice. It uses your signed-in Harness, so no separate API key is needed.
- It runs like the other workers, without tools, in an empty temporary folder. Apply-Pilot reads the plugin list of your dsh at run time and disables every tool plugin, also ones a later dsh adds. Sessions stay in the temporary folder and are removed after each answer.
- dsh 0.1.5 takes its task only as a command-line argument, so a request is limited to 28,000 characters. It is started through its own Node, without a shell.

## 0.4.0 — 2026-10-30

Apply-Pilot now runs the daily work itself. You choose an AI once, then press one button and decide what comes back.

**Today page**
- New first page with "Start today's work": scan, evaluate pending postings, draft due email follow-ups. Limits are in `profile.daily` (default 10 evaluations and 5 drafts per run).
- First-run steps on the same page: choose an AI and pass a connection test, paste your CV, then check and confirm the experience, languages and search terms the AI lists. Search terms become a keyless Euraxess source if you have no sources yet. The old `profile.json` is kept as a backup.
- Review queue (`data/review.json`): nothing reaches the tracker until you decide. Add an evaluation to the tracker or ignore it. Edit a follow-up, copy it or open it in your mail app, then log it as sent. Pages Apply-Pilot cannot read are listed once for you to open.
- New commands: `today`, `review`, `agent --test`.

**AI connection**
- Test connection on the AI page, with a clear message for sign-in, quota and network problems.
- Enter the DeepSeek key on the AI page. It is stored in `.env` in the data folder.

**Safety**
- Background AI work now runs without tools. It starts in an empty temporary folder and gets one prompt through stdin. Claude Code runs with its tools off, Codex in its read-only sandbox, and DeepSeek is a plain API call. Apply-Pilot does the reading, fetching and writing itself.
- Answers are checked before they enter the queue. Forbidden claims are refused, also after you edit a draft. Companies and links come from the scan, and a recipient is kept only if it appears in your own notes.

**Changed**
- The old agent tasks that wrote to `output/` are gone. opencode is no longer used for background work; the DeepSeek agent now needs `DEEPSEEK_API_KEY`. Opening an agent in a terminal works as before.

## 0.3.3 — 2026-10-30

- Follow-ups: audit notes and bracketed tags such as `[mailbox audit 2026-10-29]` no longer reset the days of silence, so these applications are not hidden from the follow-up list.

## 0.3.2 — 2026-10-30

**Timeline**
- The application drawer now has a progress bar (evaluated, applied, reply, interview, outcome) and a rail with an icon per event, the time of day, scheduled send times and the gap between events. Long entries expand, and the full notes fold away.
- The Activity page has a stacked daily chart. Hover a bar for the counts and click it to filter by day.
- Category and status names appear in English and Chinese side by side, whichever language the panel uses. Notes keep the language they were written in.

**Finer categories**
- Events now carry a finer `type` under the broad `kind`: application, outreach, documents sent, my reply, follow-up, acknowledgement, auto-reply, positive reply, asked for more, under review, interview invite and held, position filled, rejected after interview, preparation, evaluation, audit.
- Applications get a stage inside their status. To decide: materials ready, recommended, consider, weak fit, not scored. Applied: queued, followed up, acknowledged, by email, outreach, via portal. Replied: meeting, positive, asked for more, under review, answered. Rejected: after interview, position filled, other.
- The applications list can filter by stage, and the overview cards show the largest stages.

**Fixes**
- "Not applied", "not yet submitted" and "already applied" no longer count as an application being sent.
- Rejections that only say "position filled" or "cannot host" are now rejections, not replies.
- Audit notes that mention an interview no longer show up as interviews. "asked whether..." in an outgoing email is no longer a reply.
- Timeline entries are no longer cut at 240 characters, and trailing `Link:` fields are dropped from them.
- Dated entries labelled `Note:` now reach the timeline.
- On narrow screens the navigation runs in one row. The closed drawer no longer casts a shadow on the page edge.

## 0.3.1 — 2026-10-29

- The installer no longer sets `APPLY_PILOT_HOME`. In 0.3.0 it pointed users who had no such variable at a new, empty `Documents\Apply-Pilot`, so existing data seemed to vanish.
- First-run screen: when the data folder holds no data, the panel asks for one. You can create a new folder or pick an existing one, and it shows how many applications it found there.
- Tools → Data folder switches folders while the panel runs.
- The choice is saved in a per-user settings file (`%APPDATA%\Apply-Pilot\settings.json`, `~/Library/Application Support/Apply-Pilot/settings.json`, `~/.config/apply-pilot/settings.json`).
- The data folder is looked up in this order: `APPLY_PILOT_HOME`, the settings file, then `./apply-data`.
- New `apply-pilot home [PATH] [--init]` shows or saves the data folder.
- Fixed: the panel process crashed when a task finished.
- Upgrading from 0.3.0: Windows removes the variable that 0.3.0 set. If the panel then asks for a folder, choose your existing one: it shows the number of tracked applications before you confirm.

## 0.3.0 — 2026-10-29

- Windows installer: per-user `.msi` in English and Chinese, built by `npm run build:msi` (WiX Toolset 3.14) and attached to each GitHub release by the `msi` workflow. It needs no administrator rights and bundles Node.js, JSZip and ExcelJS. It adds Start-menu and desktop icons, puts `apply-pilot` on `PATH`, and sets `APPLY_PILOT_HOME` to `Documents\Apply-Pilot` unless one is already set. The first launch creates the data folder. Uninstalling keeps the data.
- New icon (`assets/icon.svg`, `assets/apply-pilot.ico`), used by the panel, the desktop launcher and the installer. `npm run build:icons` re-renders it.
- `PRIVACY.md`: what is stored, where, and when data leaves your computer.

## 0.2.1 — 2026-10-29

- Project name is now written **Apply-Pilot** (repository `YingQiu0871/Apply-Pilot`; the old URL redirects). The command, npm package and file names stay lowercase `apply-pilot`.
- README is bilingual, English and Chinese side by side; `README.zh-CN.md` is merged into it.
- New `INSTALL_FOR_AI.md`: step-by-step installation and setup for AI agents, with a check after each step.
- Desktop launchers are named `Apply-Pilot.lnk`, `Apply-Pilot.command` and `Apply-Pilot.desktop`.

## 0.2.0 — 2026-10-29

**Import**
- `apply-pilot import PATH` reads an existing application database from a file or a folder. Supported sources:
  - Apply-Pilot / career-ops `applications.md`, other Markdown tables;
  - Excel `.xlsx` (built-in reader, no extra dependency), CSV/TSV, JSON;
  - SQLite `.db` (Node 22.5+).
- Column names are recognised in English, French, German and Chinese, and statuses map to the tracker states.
- `import` previews first. `--write` appends only rows that are not tracked yet, and source files are never changed.
- The control panel has the same import card.

**Sources**
- 12 career-site systems: Workday, SuccessFactors, Phenom, Eightfold, SmartRecruiters, Personio, Greenhouse, Lever, Ashby, Teamtailor, Recruitee, Workable.
- `scan boards`: JobTech (Sweden) and Euraxess without a key; France Travail, Adzuna, Jooble and Careerjet with free keys in `APPLY_PILOT_HOME/.env` (template in `config/env.example`).
- `scan websearch`: multilingual queries through Brave Search API, Mojeek API or a self-hosted SearXNG.
- `scan all` runs all three.
- Each scan records found/kept per source, so a board that went silent stands out.
- Unsupported providers are reported instead of being skipped silently.

**Panel and agents**
- Redesigned control panel with pages: overview, applications (detail drawer), follow-ups grouped by channel, activity timeline, AI agent, tools.
- Light and dark themes; Chinese and English.
- AI agent picker: pair with Claude Code, Codex CLI or DeepSeek. Each can open in a terminal on your data folder or run delegated tasks (evaluate new postings, draft follow-ups) that only write to `output/`.
- `apply-pilot shortcut` puts a double-click launcher on the desktop: `.lnk` on Windows, `.command` on macOS, `.desktop` on Linux.
- `eval pipeline` scores pending `data/pipeline.md` postings through a model API.
- `jd` fetches job descriptions; `keywords` checks CV keyword coverage; `merge-additions` merges batch TSV tracker additions.

**Fixes**
- Hard filters match whole words (an excluded "ABC" no longer hits "Abcelon") and look at titles, not full descriptions.
- Dates no longer shift by a day across time zones.
- Follow-up channel detection treats applications made through a portal as portal applications.

**Platforms**
- CI runs the test suite and a CLI smoke test on Windows, macOS and Linux with Node 20, 22 and 24.

## 0.1.0 — 2026-10-29

First release: tracker, scoring, follow-ups, letter lint, DOCX templates, LinkedIn scan, dashboard.
