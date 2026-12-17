# vikalpa — product

## What it is
An MCP App server that lets a coding agent ask its person a question as an interactive card, inline in the agent's own thread, instead of a wall of prose. The answer goes back into the thread as the person's next message, so the agent simply continues.

## Who uses it
One developer running several coding agents (Claude Code, Codex) side by side in T3 Code, switching between threads. They read a card in seconds, often mid-context-switch, and want to answer with a click plus an optional note. Keyboard first.

## Jobs
- Decide between options with the agent's recommendation and the trade-off visible.
- Fill in several values at once (sliders, toggles, dates, dropdowns) instead of answering a chain of questions.
- Approve or send back a finished change with evidence: before/after, checks, risk.
- Pick between live prototypes.
- Approve a plan, dropping or flagging steps, commenting on any step.

## Constraints
- Lives inside a host's sandboxed frame: no network, no host chrome, the host's own theme and fonts.
- Never ask for secrets: everything typed reaches the agent.
- A card is answered once; reopening the thread shows it answered.
- Works where MCP Apps works (Claude Code 2.1.301+, Codex in T3 Code, Claude desktop, ChatGPT). Elsewhere the agent asks in plain text.

## Principles (from Infinitary's cards, which inspired this)
One card per decision. Always a recommendation. Evidence over trust. Selecting never submits: the person can always add a note before sending.
