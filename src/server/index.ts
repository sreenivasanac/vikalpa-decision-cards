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
  DecisionInput,
  FormInput,
  FreeCardInput,
  PlanInput,
  ProofInput,
  PrototypesInput,
  CARD_ID_PATTERN,
  RESOURCE_URI,
  type Card,
} from "../shared/cards.js";
import { summaryForAgent } from "./describe.js";
import { INBOX_SCHEMAS, toInbox, type InboxKind } from "./inbox.js";
import { resolveHtml, resolveMedia } from "./resolve.js";
import { CardStore } from "./store.js";

export const NAME = "vikalpa";
export const VERSION = "0.1.0";

const here = dirname(fileURLToPath(import.meta.url));
/** The bundled single-file view, built by `pnpm build:view` into dist/view (also when run from src in tests). */
const VIEW_PATH = here.endsWith(join("src", "server"))
  ? join(here, "..", "..", "dist", "view", "card.html")
  : join(here, "..", "view", "card.html");

const ENDING =
  " The card appears inline in the thread; after calling, end your turn and wait — the user's answer arrives as their next message.";

export function createServer(store = new CardStore()): McpServer {
  const server = new McpServer({ name: NAME, version: VERSION });

  const uiSupported = (): boolean => {
    if (process.env.VIKALPA_UI === "on") return true;
    if (process.env.VIKALPA_UI === "off") return false;
    const cap = getUiCapability(server.server.getClientCapabilities());
    return Boolean(cap?.mimeTypes?.includes(RESOURCE_MIME_TYPE));
  };

  registerAppResource(server, "vikalpa card", RESOURCE_URI, { description: "Interactive vikalpa card" }, async () => ({
    contents: [
      {
        uri: RESOURCE_URI,
        mimeType: RESOURCE_MIME_TYPE,
        text: await readFile(VIEW_PATH, "utf8"),
        _meta: { ui: { prefersBorder: false } },
      },
    ],
  }));

  /** Stores the card and returns the tool result the host renders. */
  const show = async (card: Card) => {
    await store.put(card);
    return {
      content: [{ type: "text" as const, text: summaryForAgent(card, uiSupported()) }],
      structuredContent: { cardId: card.cardId, kind: card.kind, title: card.data.title },
      _meta: { [CARD_META_KEY]: card },
    };
  };

  const base = (id: string | undefined) => ({
    cardId: id ?? randomUUID(),
    createdAt: new Date().toISOString(),
  });
  const ui = { ui: { resourceUri: RESOURCE_URI } };

  registerAppTool(
    server,
    "ask_decision",
    {
      title: "Ask a decision",
      description:
        "Ask the user one or more multiple-choice questions on a card: single or multi-select, a recommended option, optional pictures per option, an optional 2-D trade-off chart, a 'Something else' write-in and a note field. Use instead of asking choices in prose." +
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
      return show({ ...base(input.id), kind: "decision", data: { ...input, questions } });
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
    async (input) => show({ ...base(input.id), kind: "form", data: input }),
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
      return show({ ...base(input.id), kind: "proof", data: { ...input, before, after } });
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
      return show({ ...base(input.id), kind: "prototypes", data: { ...input, variants } });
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
    async (input) => show({ ...base(input.id), kind: "plan", data: input }),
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
    async (input) => show({ ...base(input.id), kind: "free", data: input }),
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

  registerAppTool(
    server,
    "vikalpa_card_state",
    {
      title: "Card state",
      description: "Used by the card view to load a card and any saved answer.",
      inputSchema: z.object({ cardId: z.string() }),
      _meta: appOnly,
    },
    async ({ cardId }) => {
      let stored;
      try {
        stored = await store.get(cardId);
      } catch (error) {
        console.error("vikalpa: could not read card", cardId, error);
        return { content: [{ type: "text" as const, text: `could not read card: ${(error as Error).message}` }], isError: true };
      }
      return {
        content: [{ type: "text" as const, text: stored ? (stored.answer ? "answered" : "open") : "unknown card" }],
        structuredContent: { found: Boolean(stored), card: stored?.card ?? null, answer: stored?.answer ?? null },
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
