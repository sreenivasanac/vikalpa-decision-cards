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

| Bars, table and star ratings | Line chart, ranking and what-if sliders | Flow diagram, budget split, timeline and pairs |
|---|---|---|
| ![Decision card with comparison bars on three metrics, a recommended option, then a yes/no/partly feature table with star ratings per option](docs/screenshots/visuals-bars-table-dark.webp) | ![A cost-over-users line chart above a drag-to-rank list, then two what-if sliders with live monthly cost tiles and the cheapest marked best](docs/screenshots/visuals-line-whatif-dark.webp) | ![An upload flow diagram above a 100-point budget split 34/33/33, then a rollout timeline and a this-or-that pair of options](docs/screenshots/visuals-diagram-timeline-dark.webp) |

Cards take the host's colours and fonts; these are the built-in dark fallbacks. Light theme and phone width: [plan, light](docs/screenshots/plan-light.webp), [decision, phone](docs/screenshots/decision-light-phone.webp).

## Cards

- **Decision** (`ask_decision`): one or more questions, single or multi-select, with a recommended option, an optional picture per option and an optional 2-D trade-off chart you can click. Every question has a "Something else" field, an optional note and "Not sure, explain", which asks the agent to rephrase. Picking an option never submits or jumps ahead: you pick, add a note if you like, and send once. A question can also carry a visual and a different way to answer (below).
- **Form** (`ask_form`): several values at once: text, long text, number, slider, toggle, dropdown, multi-select chips, date and colour, with the agent's defaults filled in.
- **Proof** (`show_proof`): evidence for a finished change: why, what changed, before/after images (drag to compare) or pages side by side, a word diff of changed text, check results, and a seven-axis risk view with no overall score. Approve, send back with a comment, or ask for a careful review.
- **Prototype picker** (`show_prototypes`): two to four live, self-contained HTML variants in a sandbox, in tabs or side by side. Pick one (or several) and comment on each.
- **Plan** (`show_plan`): steps with dependencies and steps only you can do. Drop a step (dependants get a warning), flag one for careful review, comment on any step, then approve or send a critique.
- **Free-form** (`show_card`): the agent's own HTML body with ordinary form fields and up to four buttons, for anything the others don't cover. Scripts and event handlers are stripped.

### Visuals and answer kinds

The agent sends a few lines of data and the card draws the chart in the host's theme, with each option keeping one colour across every chart. The data is checked before the card is shown, so a mistake comes back to the agent as an error instead of a broken card.

- `bars`: options compared on up to six metrics, each on its own scale, with the best marked.
- `line`: values over a range, from points or a formula such as `x/1000*0.9 + 2`.
- `table`: a feature grid with yes, no and partly marks, or numbers with the best and worst shaded.
- `diagram`: boxes and arrows for a flow or an architecture, laid out automatically.
- `timeline`: phases and milestones, coloured by group.
- `whatif`: sliders that feed small formulas, for example monthly cost per option as users grow. Formulas go through a small arithmetic parser (no `eval`); where you left the sliders goes back with the answer.
- `swatches`: colours and font samples.

Besides picking, a question can be answered by ranking (drag, or the arrow buttons), rating each option, splitting a budget such as 100 points or 40 hours, clicking where you want to sit on the trade-off chart, or choosing one of two, pair by pair, which builds a ranking. Each kind reaches the agent as one line, for example `ranked 1. Cloudflare R2 (recommended), 2. Local disk, 3. AWS S3` or `Cloudflare R2 34, AWS S3 33, Local disk 33 (of 100 points)`.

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
- Verified in a browser (Chromium, light and dark, 760 px and 390 px) through the demo gallery and a sample card with every visual and answer kind; 35 tests pass (server, formulas, visual checks, answer text and fallbacks).
- **Not yet verified in a Codex thread.** On the machine this was built on, every Codex thread in T3 Code failed to start for an unrelated config reason, so the Codex path is untested.
- In T3 Code, agents whose adapter has no MCP Apps support (Antigravity, Grok Build and other ACP agents) get the card in the thread's side browser instead: vikalpa serves it on a local port and posts the answer to the thread with the `t3` CLI. The page rendered and posted correctly in a test; a full Antigravity thread has not been run end to end yet. Outside T3 Code those agents get the questions as plain text, charts included as numbers.
- A card left unanswered for 30 minutes is copied to the [Plannotator](https://github.com/backnotprop/plannotator) Inbox, if it is installed, so you can answer later or from your phone; the copy is withdrawn once the card is answered or replaced. `card_for_inbox` turns any card into Inbox blocks on request.
- Each call makes a new card id. To revise a card, the agent passes `replaces` with the old id and the old card locks with a pointer to the new one.
- Cards over 230 KB are refused with a list of the largest parts, because T3 Code drops tool results over 256 KB.
- A card stays answered when you reopen the thread: it asks the server for its state through a read-only tool, which T3 Code runs without an approval prompt.
- After you press Send, T3 Code shows a second "Send this message?" confirmation. A patch that skips it for a click inside the card is written for T3 Code but not yet submitted upstream.
- Secrets: never use a card to ask for a password or key. Everything typed into a card reaches the agent.

## Quick start

Requires Node 22.12+ and pnpm.

```bash
git clone https://github.com/sreenivasanac/vikalpa-decision-cards.git
cd vikalpa-decision-cards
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
- `VIKALPA_BROWSER=off`: turn off the side-browser mode for agents without MCP Apps in T3 Code.
- `VIKALPA_INBOX_AFTER_MIN`: minutes before an unanswered card is copied to the Plannotator Inbox (default 30, `0` turns it off).

## Layout

```text
src/server/   MCP server: tools, card store, text and Inbox fallbacks, side-browser page, T3 CLI calls
src/shared/   card and visual schemas (zod), formula parser, answer formatter, shared by server and view
src/view/     React card view, built to one self-contained HTML file (dist/view/card.html)
test/         server tests over an in-memory MCP connection
docs/         plan, screenshots
```

## Data

vikalpa runs locally over stdio and sends nothing to the internet. Each card is saved as JSON in `~/.vikalpa/cards/` (mode 600). Pictures and HTML files you point it at are read from disk (absolute paths, up to 4 MB each) and embedded in the card. Your answer goes only to the host, as your next message in the thread.

In T3 Code it also talks to local programs: the side-browser page is served on `127.0.0.1` with a random key per run and checks the `Host` header, answers from that page reach the thread through the `t3` CLI, and Inbox copies go to the local Plannotator app.

## Credits

The card ideas come from [Infinitary](https://github.com/infinitary-labs/infinitary-apps) by Kun Chen: one card per decision, always a recommendation, evidence over trust, the seven risk axes and the "Something else" write-in. Built on the [MCP Apps SDK](https://github.com/modelcontextprotocol/ext-apps). Icons: [Lucide](https://lucide.dev).

MIT licence.
