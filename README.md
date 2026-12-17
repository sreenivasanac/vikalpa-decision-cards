# vikalpa

Interactive decision cards for coding agents. When an agent needs a decision from you, it shows a card inline in its own thread (choices with its recommendation, a form, before/after proof of a change, live prototypes, a plan) instead of a wall of questions in prose. Your answer goes back into the thread as your next message, and the agent carries on.

vikalpa is an [MCP App](https://modelcontextprotocol.io/docs/extensions/apps) server, so it works in any host that renders MCP Apps: T3 Code (Claude and Codex threads), Claude Code 2.1.301+, Claude desktop and ChatGPT. *Vikalpa* (विकल्प) is Sanskrit for "option" or "alternative".

## Screenshots

| Decision | Form | Proof of a change |
|---|---|---|
| ![Decision card: two questions, a cost against simplicity chart, a recommended option, a "Something else" field and a note per question](docs/screenshots/decision-dark.webp) | ![Form card: slider, toggle, dropdown, date, multi-select chips, colour and long text](docs/screenshots/form-dark.webp) | ![Proof card: why, what changed, before/after drag slider, word diff, checks and a seven-axis risk view](docs/screenshots/proof-dark.webp) |

| Prototype picker | Plan | Free-form card |
|---|---|---|
| ![Prototype picker: three live HTML variants in tabs, one recommended, a comment field per variant](docs/screenshots/prototypes-dark.webp) | ![Plan card: six steps with dependencies, a step only the user can do, flag, comment and drop buttons per step](docs/screenshots/plan-dark.webp) | ![Free-form card: the agent's own HTML with a number field and a checkbox, and two action buttons](docs/screenshots/free-dark.webp) |

Cards take the host's colours and fonts; these are the built-in dark fallbacks. Light theme and phone width: [plan, light](docs/screenshots/plan-light.webp), [decision, phone](docs/screenshots/decision-light-phone.webp).

## Cards

- **Decision** (`ask_decision`): one or more questions, single or multi-select, with a recommended option, an optional picture per option and an optional 2-D trade-off chart you can click. Every question has a "Something else" field and an optional note. Picking an option never submits or jumps ahead: you pick, add a note if you like, and send once.
- **Form** (`ask_form`): several values at once: text, long text, number, slider, toggle, dropdown, multi-select chips, date and colour, with the agent's defaults filled in.
- **Proof** (`show_proof`): evidence for a finished change: why, what changed, before/after images (drag to compare) or pages side by side, a word diff of changed text, check results, and a seven-axis risk view with no overall score. Approve, send back with a comment, or ask for a careful review.
- **Prototype picker** (`show_prototypes`): two to four live, self-contained HTML variants in a sandbox, in tabs or side by side. Pick one (or several) and comment on each.
- **Plan** (`show_plan`): steps with dependencies and steps only you can do. Drop a step (dependants get a warning), flag one for careful review, comment on any step, then approve or send a critique.
- **Free-form** (`show_card`): the agent's own HTML body with ordinary form fields and up to four buttons, for anything the others don't cover. Scripts and event handlers are stripped.

Every card has "Anything to add?", Decline with a reason, and keyboard shortcuts: number keys pick options in the current question, and Cmd+Enter (Ctrl+Enter) sends.

The answer arrives in the thread as plain text, for example:

```text
Card answer — "Storage for user uploads"
1. Where should uploads live? → Cloudflare R2 (recommended)
  Note: Use the EU bucket
2. Which extras do you want in v1? → Virus scan (recommended); Resumable uploads

(vikalpa card 3e9a5d53-…, action submit)
```

## Status

- Verified in T3 Code 0.1.16 with a Claude Opus 5.5 thread: the card rendered inline, the answer posted as the next user message, and the agent continued from it.
- Verified in a browser (Chromium, light and dark, 760 px and 390 px) through the demo gallery; 8 server tests pass.
- **Not yet verified in a Codex thread.** On the machine this was built on, every Codex thread in T3 Code failed to start for an unrelated config reason, so the Codex path is untested.
- Agents whose host has no MCP Apps support (in T3 Code: Antigravity, Grok Build, Cursor, OpenCode and other ACP agents) get the same questions as plain text to ask in chat.
- A card stays answered when you reopen the thread as long as the host keeps the card frame's local storage. T3 Code asks for approval on each call a card makes to its own server, so the card makes none in normal use.
- Secrets: never use a card to ask for a password or key. Everything typed into a card reaches the agent.

## Quick start

Requires Node 22.12+ and pnpm.

```bash
git clone https://github.com/sreenivasanac/vikalpa.git
cd vikalpa
pnpm install
pnpm build
```

Add it to Claude Code (all projects):

```bash
claude mcp add -s user vikalpa -- node "$PWD/dist/server/index.js"
```

Add it to Codex, in `~/.codex/config.toml`:

```toml
[mcp_servers.vikalpa]
command = "node"
args = ["/absolute/path/to/vikalpa/dist/server/index.js"]
```

Then ask the agent for a decision, for example "Use vikalpa to ask me which database to use". Tool descriptions tell the agent to end its turn after showing a card.

See every card without a host:

```bash
pnpm exec vite preview --port 4317
# open http://localhost:4317/card.html  (add ?card=plan for one card)
```

Settings, as environment variables on the server:

- `VIKALPA_HOME`: where cards are stored (default `~/.vikalpa`).
- `VIKALPA_UI=on|off`: force interactive cards on or off when the host's capability report is wrong.

## Layout

```text
src/server/   MCP server: tool registration, file inlining, card store, text fallback
src/shared/   card schemas (zod) and the answer formatter, shared by server and view
src/view/     React card view, built to one self-contained HTML file (dist/view/card.html)
test/         server tests over an in-memory MCP connection
docs/         plan, screenshots
```

## Data

vikalpa runs locally over stdio and makes no network requests. Each card is saved as JSON in `~/.vikalpa/cards/` (mode 600). Pictures and HTML files you point it at are read from disk (absolute paths, up to 4 MB each) and embedded in the card. Your answer goes only to the host, as your next message in the thread.

## Credits

The card ideas come from [Infinitary](https://github.com/infinitary-labs/infinitary-apps) by Kun Chen: one card per decision, always a recommendation, evidence over trust, the seven risk axes and the "Something else" write-in. Built on the [MCP Apps SDK](https://github.com/modelcontextprotocol/ext-apps). Icons: [Lucide](https://lucide.dev).

MIT licence.
