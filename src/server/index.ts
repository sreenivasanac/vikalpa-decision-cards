#!/usr/bin/env node
// vikalpa MCP server: tools that show an interactive card inline in the agent's
// thread (MCP Apps). The card posts the user's answer back as their next message.
import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import {
  getUiCapability,
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import { z } from "zod";
import {
  CARD_META_KEY,
  MAX_CARD_RESULT_BYTES,
  DecisionInput,
  FormInput,
  FreeCardInput,
  PlanInput,
  ProofInput,
  PrototypesInput,
  RESOURCE_URI,
  type Card,
  type CardState,
} from "../shared/cards.js";
import { summaryForAgent, summaryForBrowser } from "./describe.js";
import { answeredInInbox, InboxFollowUp } from "./followup.js";
import { INBOX_SCHEMAS, toInbox, type InboxKind } from "./inbox.js";
import { resolveHtml, resolveMedia } from "./resolve.js";
import { CardStore } from "./store.js";
import { findAnswerInThread, openInThreadBrowser, sendToThread, t3Available, t3ThreadId } from "./t3.js";
import { CardWeb } from "./web.js";

export const NAME = "vikalpa";
export const VERSION = "0.2.0";

const here = dirname(fileURLToPath(import.meta.url));
/** The bundled single-file view, built by `pnpm build:view` into dist/view (also when run from src in tests). */
const VIEW_PATH = here.endsWith(join("src", "server"))
  ? join(here, "..", "..", "dist", "view", "card.html")
  : join(here, "..", "view", "card.html");

const ENDING =
  " The card appears inline in the thread; after calling, end your turn and wait — the user's answer arrives as their next message.";

export function createServer(store = new CardStore(), followUp = new InboxFollowUp(store)): McpServer {
  const server = new McpServer({ name: NAME, version: VERSION });

  const uiSupported = (): boolean => {
    if (process.env.VIKALPA_UI === "on") return true;
    if (process.env.VIKALPA_UI === "off") return false;
    const cap = getUiCapability(server.server.getClientCapabilities());
    return Boolean(cap?.mimeTypes?.includes(RESOURCE_MIME_TYPE));
  };

  const viewHtml = () => readFile(VIEW_PATH, "utf8");

  registerAppResource(server, "vikalpa card", RESOURCE_URI, { description: "Interactive vikalpa card" }, async () => ({
    contents: [
      {
        uri: RESOURCE_URI,
        mimeType: RESOURCE_MIME_TYPE,
        text: await viewHtml(),
        _meta: { ui: { prefersBorder: false } },
      },
    ],
  }));

  /** Everything the card view needs to know about a card when it opens. The thread is checked for an answer the store missed. */
  const stateOf = async (cardId: string): Promise<CardState> => {
    const stored = await store.get(cardId);
    if (!stored) return { found: false, card: null, answer: null, replacedBy: null, inbox: null };
    let answer = stored.answer ?? null;
    const threadId = t3ThreadId();
    if (!answer && threadId) {
      const text = await findAnswerInThread(threadId, cardId);
      if (text) answer = { action: /, action ([^)]+)\)\s*$/.exec(text)?.[1] ?? "submit", message: text, answeredAt: "" };
    }
    // First answer counts: an answer in the Inbox copy locks the card too.
    if (!answer && stored.inbox && !stored.inbox.resolved && (await answeredInInbox(stored.inbox.messageId))) {
      answer = { action: "inbox", message: "Answered in the Plannotator Inbox.", answeredAt: "" };
    }
    return {
      found: true,
      card: stored.card,
      answer,
      replacedBy: stored.replacedBy ?? null,
      inbox: stored.inbox && !stored.inbox.resolved ? { sentAt: stored.inbox.sentAt } : null,
    };
  };

  // Browser mode: only inside T3 Code, where the answer can be sent into the thread.
  let web: CardWeb | undefined;
  const browserMode = () => !uiSupported() && t3Available() && process.env.VIKALPA_BROWSER !== "off";

  /** Stores the card, then shows it inline, in T3's side browser, or as plain text, depending on the host. */
  const show = async (card: Card, input: { replaces?: string }) => {
    const structuredContent = { cardId: card.cardId, kind: card.kind, title: card.data.title };
    const inline = uiSupported()
      ? { content: [{ type: "text" as const, text: summaryForAgent(card, true) }], structuredContent, _meta: { [CARD_META_KEY]: card } }
      : undefined;
    // Checked before anything is stored, so a refused replacement leaves the earlier card open.
    const tooBig = inline && sizeProblem(card, inline);
    if (tooBig) return { content: [{ type: "text" as const, text: tooBig }], isError: true };

    await store.put(card, input);
    if (input.replaces) {
      await store.update(input.replaces, (s) => ({ ...s, replacedBy: card.cardId })).catch(() => undefined);
    }

    if (inline) {
      followUp.schedule(card);
      return inline;
    }

    if (browserMode()) {
      const threadId = t3ThreadId()!;
      web ??= new CardWeb(store, viewHtml, (text) => sendToThread(threadId, text), stateOf);
      const url = await web.urlFor(card.cardId);
      const opened = await openInThreadBrowser(url);
      followUp.schedule(card);
      return { content: [{ type: "text" as const, text: summaryForBrowser(card, url, opened) }], structuredContent };
    }

    return { content: [{ type: "text" as const, text: summaryForAgent(card, false) }], structuredContent };
  };

  const base = () => ({ cardId: randomUUID(), createdAt: new Date().toISOString() });
  const ui = { ui: { resourceUri: RESOURCE_URI } };

  registerAppTool(
    server,
    "ask_decision",
    {
      title: "Ask a decision",
      description:
        "Ask the user one or more questions on a card: single or multi-select, a recommended option, optional pictures per option, an optional 2-D trade-off chart, a 'Something else' write-in and a note field. Use instead of asking choices in prose. " +
        "Show the numbers behind a choice with `visual` on the question (or on one option): bars (compare options on a few metrics), line (cost or speed over a range), table (feature yes/no/partial grid), diagram (boxes and arrows of a flow or architecture), timeline (phases, milestones), whatif (sliders feeding small formulas, e.g. monthly cost by users per option) or swatches (colours and fonts). Send data only; the card draws it in the host's theme. " +
        "Pick how the user answers with `answer`: pick (default), rank (drag into order), rate (score each option), budget (share a total, e.g. 100 points or hours), pairs (one-of-two comparisons that build a ranking) or point (click where to sit on the trade-off chart). For a screen or layout choice use show_prototypes with HTML mockups instead." +
        ENDING,
      inputSchema: DecisionInput,
      _meta: ui,
    },
    async (input) => {
      const questions = await Promise.all(
        input.questions.map(async (q, i) => ({
          ...q,
          id: q.id ?? `q${i + 1}`,
          options: await Promise.all(q.options.map(async (o) => ({ ...o, image: await resolveMedia(o.image) }))),
        })),
      );
      return show({ ...base(), kind: "decision", data: { ...input, questions } }, input);
    },
  );

  registerAppTool(
    server,
    "ask_form",
    {
      title: "Ask for details",
      description:
        "Collect several values at once on a form card: text, long text, number, slider, toggle, dropdown, multi-select, date and colour fields, with defaults. Never use it for passwords or secrets: everything typed reaches the agent." +
        ENDING,
      inputSchema: FormInput,
      _meta: ui,
    },
    async (input) => show({ ...base(), kind: "form", data: input }, input),
  );

  registerAppTool(
    server,
    "show_proof",
    {
      title: "Show proof of a change",
      description:
        "Ask the user to approve a finished change with evidence: why, what changed, before/after pictures or pages (drag to compare), word diffs of changed text, check results, and a 7-axis risk view (no overall score). The user approves, sends it back with a comment, or asks for a careful review." +
        ENDING,
      inputSchema: ProofInput,
      _meta: ui,
    },
    async (input) => {
      const [before, after] = await Promise.all([resolveMedia(input.before), resolveMedia(input.after)]);
      return show({ ...base(), kind: "proof", data: { ...input, before, after } }, input);
    },
  );

  registerAppTool(
    server,
    "show_prototypes",
    {
      title: "Show prototypes to pick from",
      description:
        "Show 2–4 live, self-contained HTML prototypes (inline html or absolute .html paths) in a sandbox, side by side or in tabs, and let the user pick one (or several) and comment. Scripts in a prototype run in the sandbox without network access." +
        ENDING,
      inputSchema: PrototypesInput,
      _meta: ui,
    },
    async (input) => {
      const variants = await Promise.all(
        input.variants.map(async (v) => ({ label: v.label, notes: v.notes, recommended: v.recommended, html: await resolveHtml(v) })),
      );
      return show({ ...base(), kind: "prototypes", data: { ...input, variants } }, input);
    },
  );

  registerAppTool(
    server,
    "show_plan",
    {
      title: "Show a plan for approval",
      description:
        "Show a step-by-step plan with dependencies and steps only the user can do. The user can drop steps, flag steps for careful review, comment on any step, then approve and build, or send a critique." +
        ENDING,
      inputSchema: PlanInput,
      _meta: ui,
    },
    async (input) => show({ ...base(), kind: "plan", data: input }, input),
  );

  registerAppTool(
    server,
    "show_card",
    {
      title: "Show a custom card",
      description:
        "Free-form card for anything the other tools do not cover: your own HTML body (no scripts) with ordinary form controls whose `name` becomes the answer key, plus up to 4 action buttons." +
        ENDING,
      inputSchema: FreeCardInput,
      _meta: ui,
    },
    async (input) => show({ ...base(), kind: "free", data: input }, input),
  );

  // Inbox mode: the same card as Plannotator Inbox blocks, for answering away from the desk or from an
  // agent whose host does not show MCP Apps. A plain tool with no view: the agent sends the result itself.
  server.registerTool(
    "card_for_inbox",
    {
      title: "Card for the Plannotator Inbox",
      description:
        "Turn a card into Plannotator Inbox blocks instead of showing it inline. Use when the user may answer later or from their phone, or when this host cannot show cards. Give `kind` (decision, form, proof, prototypes, plan or free) and `card`, the same input that kind's tool takes. Then send the returned body and attachments with your Plannotator Inbox tool (send_message: subject, body, attachments). Form fields become text questions, so check typed values yourself; a free card's form controls are shown but not read back.",
      inputSchema: z.object({
        kind: z.enum(Object.keys(INBOX_SCHEMAS) as [InboxKind, ...InboxKind[]]),
        card: z.record(z.string(), z.unknown()).describe("The input the matching card tool takes"),
      }),
    },
    async ({ kind, card }) => {
      try {
        const message = await toInbox(kind, card);
        return {
          content: [
            {
              type: "text" as const,
              text:
                `Send this with your Plannotator Inbox tool (send_message), subject "${message.subject}"` +
                (message.attachments.length ? `, attachments ${JSON.stringify(message.attachments)}` : "") +
                `. Body:\n\n${message.body}`,
            },
          ],
          structuredContent: message,
        };
      } catch (error) {
        return { content: [{ type: "text" as const, text: `invalid card: ${(error as Error).message}` }], isError: true };
      }
    },
  );

  // App-only tools: the card view calls these; the model never sees them.
  const appOnly = { ui: { resourceUri: RESOURCE_URI, visibility: ["app"] } };

  // Read-only, so hosts such as T3 Code let the card call it without asking the person.
  registerAppTool(
    server,
    "vikalpa_card_state",
    {
      title: "Card state",
      description: "Used by the card view to load a card, its answer, and whether it was replaced or copied to the Inbox.",
      inputSchema: z.object({ cardId: z.string() }),
      annotations: { readOnlyHint: true },
      _meta: appOnly,
    },
    async ({ cardId }) => {
      let state: CardState;
      try {
        state = await stateOf(cardId);
      } catch (error) {
        console.error("vikalpa: could not read card", cardId, error);
        return { content: [{ type: "text" as const, text: `could not read card: ${(error as Error).message}` }], isError: true };
      }
      return {
        content: [{ type: "text" as const, text: state.found ? (state.answer ? "answered" : "open") : "unknown card" }],
        structuredContent: state,
      };
    },
  );

  registerAppTool(
    server,
    "vikalpa_record_answer",
    {
      title: "Record card answer",
      description: "Used by the card view to save the user's answer so the card stays answered.",
      inputSchema: z.object({ cardId: z.string(), action: z.string(), message: z.string().max(100_000) }),
      _meta: appOnly,
    },
    async ({ cardId, action, message }) => {
      let result;
      try {
        result = await store.answer(cardId, { action, message, answeredAt: new Date().toISOString() });
      } catch (error) {
        console.error("vikalpa: could not save answer", cardId, error);
        return { content: [{ type: "text" as const, text: `could not save answer: ${(error as Error).message}` }], isError: true };
      }
      return {
        content: [{ type: "text" as const, text: result.ok ? "saved" : "not saved" }],
        structuredContent: { ok: result.ok, existing: result.existing ?? null },
      };
    },
  );

  return server;
}

/**
 * Says what to shrink when a card's tool result is over T3 Code's size limit
 * (pictures and pages travel inside the result), or returns null when it fits.
 */
export function sizeProblem(card: Card, result: unknown): string | null {
  const total = Buffer.byteLength(JSON.stringify(result));
  if (total <= MAX_CARD_RESULT_BYTES) return null;
  const kb = (n: number) => `${Math.round(n / 1024)} KB`;
  const parts: [string, number][] = [];
  const size = (value: unknown) => Buffer.byteLength(JSON.stringify(value ?? ""));
  switch (card.kind) {
    case "prototypes":
      card.data.variants.forEach((v) => parts.push([`variant "${v.label}"`, size(v.html)]));
      break;
    case "decision":
      card.data.questions.forEach((q) => q.options.forEach((o) => o.image && parts.push([`picture for "${o.label}"`, size(o.image)])));
      break;
    case "proof":
      parts.push(["before", size(card.data.before)], ["after", size(card.data.after)]);
      break;
    case "free":
      parts.push(["html body", size(card.data.html)]);
      break;
    default:
      break;
  }
  const biggest = parts
    .filter(([, n]) => n > 1024)
    .sort((a, b) => b[1] - a[1])
    .map(([name, n]) => `${name} ${kb(n)}`)
    .join(", ");
  return (
    `Card not shown: it is ${kb(total)}, over the ${kb(MAX_CARD_RESULT_BYTES)} a card may be (T3 Code replaces bigger ones with an error).` +
    (biggest ? ` Largest parts: ${biggest}.` : "") +
    " Shrink it and call again: inline CSS instead of embedded fonts, SVG or small JPEG/WebP pictures instead of large PNGs, no base64 images inside prototypes, fewer variants per card, or split it into two cards."
  );
}

async function main(): Promise<void> {
  const server = createServer();
  await server.connect(new StdioServerTransport());
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
