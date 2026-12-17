# Plan: interactive cards for coding agents in T3 Code (prototype)

Working name: **vikalpa** (Sanskrit for "flag": the agent raises a flag, you answer it). See decision 1.

## What it is

A small MCP server. A coding agent in a T3 Code thread calls one of its tools, and a card appears inline under the tool call. The card is a real interactive page, not text. You answer on the card. The card posts your answer into the thread as your next message, and the agent carries on from there. One card belongs to one thread. There is no cross-thread inbox.

Built on the MCP Apps standard, so the same server also works in Claude's desktop app, ChatGPT and other apps that show MCP Apps.

## What I checked

- Installed T3 Code 0.1.16 has MCP Apps support. It accepts `ui/message`, which is how a card posts your answer as a user message.
- In 0.1.16 only the **Claude** and **Codex** adapters have MCP Apps. Antigravity, Cursor, OpenCode, Kiro, Pi and the ACP agents (Grok Build runs through ACP) have none yet. See decision 3.
- Claude Code here is 2.1.348. T3 Code needs 2.1.301 or newer.
- SDK: `@modelcontextprotocol/ext-apps` 2.2.0 with `@modelcontextprotocol/server` 2.x, and the view built into one HTML file with Vite.

## Cards in v1

The ideas come from Infinitary's cards (video, website and docs).

| Card | What it shows | What you do |
|---|---|---|
| **Decision** | One or more questions, each with 2–4 options. Each option has a short explanation and an optional picture. One option is marked Recommended. An optional 2-axis trade-off chart places each option on it. | Pick per question, or "Something else" with free text. A counter shows what's left. |
| **Form** | Fields the agent asks for: text, long text, number, slider, toggle, dropdown, multi-select, date, colour. | Fill in and send. |
| **Proof** | What changed and why. Before/after screenshots with a drag slider. Checks that passed or failed. A risk view (blast radius, undo, evidence and others, each low/medium/high with its reason). "After merging, you need to…" steps. | Approve, Send back with a comment, or Ask for a careful review. |
| **Prototype picker** | 2–3 live HTML variants. Tabs, or side by side on wide screens, each sandboxed. Optional knobs (style choice, slider) for the variant you're looking at. | Click through, pick one (or several to take forward), comment. |
| **Plan** | Steps with what each waits for, plus "steps only you can do". | Untick steps to drop them, mark steps for careful review, Approve & build, or Critique. |

On every card:
- an "Anything to add?" field;
- Decline, with a reason;
- keyboard: ⌘1–4 picks an option, Enter sends;
- after you send, the card locks and shows what was sent. It stays answered when you reopen the thread: the server keeps answers in a small local JSON file, keyed by card id.

The look follows T3 Code's own theme colours and fonts (MCP Apps passes them to the card), so cards match light and dark mode.

Not in v1:
- **secret entry:** anything typed into a card reaches the agent, so secrets stay in the T3 Tots and 1Password flows;
- **drawing on screenshots:** next version;
- **memory cards.**

## How the agent uses it

- Tools: `show_decision`, `show_form`, `show_proof`, `show_prototypes`, `show_plan`. Each returns at once with a short text summary. The tool description tells the agent to end its turn and wait for the answer message.
- Pictures and prototype HTML can be file paths. The server reads them and inlines them, so the agent doesn't paste megabytes into the call.
- A short skill (`~/.agents/skills/vikalpa`) says when to use a card: a consequential or unclear choice, comparing variants, or showing proof before a merge. It also says to give a recommendation and to avoid a card for trivial questions.
- The answer message reads like: `Card answer — "Storage choice": D1 (recommended). Note: keep costs under $5/month.` It also carries a short machine-readable block so the agent can parse it.

## Setup

- Folder `~/SoftwareProjects/vikalpa`. Public repo `sreenivasanac/vikalpa`, MIT, README.
- TypeScript and pnpm. React for the card views, built to one HTML file. Tests with vitest for the schemas and the answer format.
- Registered at user level for Claude Code (`claude mcp add -s user`) and Codex (`~/.codex/config.toml`). I'll back up each config file first.
- No deploy: it's a local tool. I'll mark the project no-deploy. I won't publish to npm yet.

## How I'll test it

1. Develop against the MCP Apps `basic-host` from the ext-apps repo.
2. Run it for real in T3 Code: one Claude thread and one Codex thread. Show each card type, answer it, and confirm the agent gets the answer and carries on. Desktop and narrow width, light and dark.
3. Screenshots of each card in T3 Code for you.
4. CodeRabbit review, then commit and push.

## Decisions for you

1. **Name:**
   - **vikalpa** (flag, free everywhere);
   - **vikalpa** (option, the literal fit for choosing);
   - **helmcard** (English: you take the helm through a card).
2. **Plan card in v1:** include it, or start with the other four only.
3. **Agents without MCP Apps** (Antigravity, Grok Build and others):
   - (a) the tool returns the same question as plain text, so the agent asks it in chat; or
   - (b) also open the card as a local page in T3 Code's side browser. When you submit, the server posts your answer into that thread through T3 Code's own CLI. This is more work, and I'd check it works first.

   Recommended: (a) now, (b) as a follow-up.
