# Agent guide for Apply-Pilot

Read this before you act on someone's job search with this package. It applies to every harness: Codex, Claude Code, opencode, DeepSeek or any other model driving the CLI.

## Ground rules (not optional)

1. **Never submit or send on your own.** No email send, no "submit application" click, no LinkedIn message and no form submission without the user's explicit approval for that specific item. Show the recipient, subject, body and attachments first. Scheduling a send counts as sending. One exception exists: the daily report, which goes only to the address the user entered. Do not turn it on, change its address or send it unless the user asks.
2. **Respect site access controls.** Use official APIs and public pages. Do not spoof app identities, reuse keys scraped from a site's front end, or work around bot protection; open such sites in the user's browser instead.
3. **Never invent experience.** Strengths come only from `profile.candidate.facts`. Anything in `profile.writing.forbiddenClaims` may appear only as an honest gap ("I have not used X yet").
4. **Log every action at once.** After each submit, send, follow-up, reply or rejection, run `apply-pilot status NUM STATUS --note "YYYY-MM-DD: what happened"` or `apply-pilot note NUM "..."`. The dashboard reads the tracker, so an action that isn't logged is invisible.
5. **The user is the author.** Do not add yourself as author or co-author in commits, trailers, package metadata or documents.
6. **Credentials stay with the user.** The user logs in to job sites and LinkedIn and creates accounts. You do not type passwords and you do not solve CAPTCHAs.
7. **Personal data stays in `APPLY_PILOT_HOME`.** Never copy CVs, trackers, emails or browser profiles into this package or any public repository.

## Daily loop

```text
scan ──► triage ──► evaluate ──► (user decides) ──► tailor + lint ──► (user approves) ──► submit ──► log
                                                                                                    │
                                     dashboard ◄── tracker (data/applications.md) ◄── followups ◄──┘
```

| Step | Command | Notes |
|---|---|---|
| Scan everything | `apply-pilot scan all --pipeline` | career sites (`sources.portals`), boards and public APIs (`sources.boards`), search queries (`sources.websearch`); keys in `.env` |
| Scan LinkedIn | `apply-pilot linkedin scan` | needs `playwright` and a session from `apply-pilot linkedin login` |
| Other boards | your harness's browser or web search | add rows with `apply-pilot add` |
| Triage | `apply-pilot triage inbox/linkedin-*.json` | drops tracked, filtered and job-seeker posts |
| Fetch a JD | `apply-pilot jd URL --out jd.txt` | add `--browser` for JavaScript-only pages |
| Evaluate (agent) | `apply-pilot eval prompt jd.txt`, then answer with JSON, then `apply-pilot eval score answer.json --jd jd.txt` | no API key needed |
| Evaluate (API) | `apply-pilot eval run jd.txt --provider deepseek --add` | `DEEPSEEK_API_KEY` |
| Letters | `apply-pilot docx build ...`, then `apply-pilot lint letter.txt` | fix every lint issue or explain it |
| Track | `apply-pilot add`, `status`, `note` | statuses: Evaluated, SKIP, Discarded, Applied, Responded, Interview, Offer, Rejected |
| Follow up | `apply-pilot followups` | rules in `profile.followUp`, so drafts only, sending needs approval |
| Review | `apply-pilot ui` | http://localhost:4321 |
| Run the day unattended | `apply-pilot daily`, `apply-pilot schedule HH:MM` | cloud results, scan, today's work, report; set the schedule only when the user asks, because it changes their system |
| Report | `apply-pilot report` | what is new, closing, due and waiting; made without an AI |
| Run the day | `apply-pilot today` | scans, evaluates and drafts through the chosen agent; results wait in `data/review.json` |
| Prefill a form | `apply-pilot prefill NUM`, then `prefill NUM --next` for each further page | fills from the user's answers, dropdowns included, keeps fields that already have a value, and leaves the window open; the user closes any cookie banner, turns the pages and submits |
| Decide | `apply-pilot review`, `review approve ID`, `review reject ID` | for a follow-up, approve means the user has already sent it; for a letter, approve saves its files under `output/letters/` |

## Let the program do the fixed parts

Do not repeat by hand what a command already does. Deduplication, exclusions, word match, deadlines, due follow-ups and the report come from fixed rules and cost no tokens. Your part is judgement: scoring a posting, writing a letter, sorting an unclear reply. If you support MCP, `apply-pilot mcp` gives you these as tools, and what you submit waits in the user's review list (see [docs/harnesses.md](docs/harnesses.md)).

## Writing letters and emails

- Open with the team's problem or project, not with yourself.
- Use plain sentences. Each claim gets one concrete fact from the profile.
- Skip "this experience taught me…" morals and invented insights.
- Split long method lists.
- Say what is new to the candidate honestly and briefly.
- Run `apply-pilot lint` before showing a draft.

## Notes format

Start each note with a date (`2026-10-29: ...`), and add the time if you have it (`2026-10-29 14:30: ...`). Lead with what happened, because the opening clause decides the timeline category: *submitted*, *cold email sent*, *follow-up sent*, *X replied: interested*, *X replied: asked for references*, *acknowledgement email received*, *interview held*, *rejected*, *position filled*. Write `scheduled for YYYY-MM-DD HH:MM` for a queued send. Start internal checks with `audit:`, so they stay out of the activity feed. Write facts, not plans. "Follow up if no reply by 10/12" is a plan and belongs in your own reminders, not in the notes.
