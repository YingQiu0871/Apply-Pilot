# Using Apply-Pilot from different agent harnesses

Apply-Pilot is a plain Node CLI with a JSON-in/JSON-out evaluation step, so any agent that can run shell commands can drive it. The rules in [AGENTS.md](../AGENTS.md) apply to all of them.

## Claude Code

```bash
git clone https://github.com/YingQiu0871/Apply-Pilot.git && cd Apply-Pilot && npm install && npm link
cp -r skills/apply-pilot ~/.claude/skills/
```

In the project where your data lives, add to `CLAUDE.md`:

```markdown
APPLY_PILOT_HOME is ./apply-data. Use the apply-pilot skill for anything about applications.
```

Claude evaluates postings itself (`eval prompt` → JSON → `eval score`), so no API key is needed.

## Codex CLI

Codex reads `AGENTS.md` from the working directory. Copy or link the package's `AGENTS.md` into your data project, or reference it from your own `AGENTS.md`. For unattended runs, use the non-interactive mode:

```bash
codex exec "Run apply-pilot followups and draft follow-ups for the due rows into output/followups.md. Do not send anything."
```

## DeepSeek (and other OpenAI-compatible models)

Direct API, no agent needed:

```bash
export DEEPSEEK_API_KEY=sk-...
apply-pilot eval run jd.txt --provider deepseek            # deepseek-chat
apply-pilot eval run jd.txt --provider deepseek --model deepseek-reasoner --add
```

Other providers work the same way:
- `--provider openai`, `openrouter` and `anthropic` read `OPENAI_API_KEY`, `OPENROUTER_API_KEY` and `ANTHROPIC_API_KEY`.
- `--provider ollama` needs no key.
- `--base-url` points the call at any OpenAI-compatible endpoint.

To use such an endpoint for the panel and `apply-pilot today`, set it once:

```bash
apply-pilot agent compatible --base-url http://localhost:11434/v1 --model qwen2.5:14b --test
```

If it needs a key, enter it in the panel under Settings › AI agent or put `APPLY_PILOT_AI_KEY` in the data folder's `.env`.

`apply-pilot agent compatible --models` lists the model names the address offers.

## opencode

As the background worker, with any provider you have set up in opencode:

```bash
apply-pilot agent opencode --model PROVIDER/MODEL --test
```

Apply-Pilot starts it with all tools and MCP servers switched off for that one call. Your own opencode settings are not changed.

To let opencode drive the CLI instead, give it `AGENTS.md` as its instructions file.

## Gemini, Kimi, Qwen and other services

Use their OpenAI-compatible API: choose the service in Settings › AI agent, or pass its address with `--base-url`. Command-line programs that cannot switch their tools off are not offered as background workers, because postings and mails are untrusted text.

## A backup

```bash
apply-pilot agent claude --backup deepseek
```

The backup is used when the first choice is signed out, over its limit or cannot be started. `--backup none` removes it.

## MCP: any agent that supports it

`apply-pilot mcp` is a local MCP server over standard input and output. It can list applications, postings and due follow-ups, hand out an evaluation or follow-up task, and take the result. A result goes to the review list on the Today page; the user decides. The server cannot send, submit or change the tracker.

```bash
claude mcp add apply-pilot -- apply-pilot mcp
```

For programs with a JSON configuration, such as Claude Desktop or Cursor:

```json
{ "mcpServers": { "apply-pilot": { "command": "apply-pilot", "args": ["mcp"] } } }
```

On Windows, a program that cannot start `.cmd` files needs `"command": "node", "args": ["C:/path/to/Apply-Pilot/bin/apply-pilot.mjs", "mcp"]`. The data folder is the one `apply-pilot home` shows; set `APPLY_PILOT_HOME` in the server's `env` to use another.

The agent and its model provider receive what these tools return, including your experience and notes.
