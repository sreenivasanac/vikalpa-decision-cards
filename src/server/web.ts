// Browser mode, for agents whose host cannot show MCP Apps (Antigravity and Grok
// in T3 Code). The card is served from 127.0.0.1 and opened in the thread's side
// browser; the answer is posted back here and sent into the thread as the user's
// next message with `t3 thread send`. One small HTTP server per vikalpa process,
// started on first use; each page and answer needs the process's secret key.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Card, CardState } from "../shared/cards.js";
import type { CardStore } from "./store.js";

/** Data the standalone page reads from `window.__VIKALPA__`. */
export type StandaloneBoot = { card: Card; state: CardState; answerUrl: string };

const MAX_BODY = 200_000;

export class CardWeb {
  private server: Server | undefined;
  private port = 0;
  private readonly key = randomBytes(24).toString("hex");
  private readonly inFlight = new Set<string>();

  constructor(
    private readonly store: CardStore,
    private readonly viewHtml: () => Promise<string>,
    /** Sends the answer into the thread (`t3 thread send` in T3 Code). */
    private readonly deliver: (text: string) => Promise<void>,
    private readonly stateOf: (cardId: string) => Promise<CardState>,
  ) {}

  /** The address of a card's page, starting the server if needed. */
  async urlFor(cardId: string): Promise<string> {
    await this.start();
    return `http://127.0.0.1:${this.port}/card/${encodeURIComponent(cardId)}?k=${this.key}`;
  }

  close(): void {
    this.server?.close();
  }

  private async start(): Promise<void> {
    if (this.server) return;
    const server = createServer((req, res) => {
      this.handle(req, res).catch((error) => {
        console.error("vikalpa: web:", error);
        if (!res.headersSent) send(res, 500, "text/plain", "Something went wrong.");
      });
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => resolve());
    });
    server.unref();
    this.port = (server.address() as AddressInfo).port;
    this.server = server;
  }

  private keyOk(given: string | null): boolean {
    if (!given) return false;
    const a = Buffer.from(given);
    const b = Buffer.from(this.key);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // Only this machine's own name for the server: stops DNS-rebinding pages from reaching it.
    const host = req.headers.host ?? "";
    if (host !== `127.0.0.1:${this.port}` && host !== `localhost:${this.port}`) return send(res, 403, "text/plain", "Forbidden");
    const url = new URL(req.url ?? "/", `http://${host}`);
    if (!this.keyOk(url.searchParams.get("k"))) return send(res, 403, "text/plain", "Forbidden");
    const match = /^\/card\/([A-Za-z0-9_-]{1,80})(\/answer)?$/.exec(url.pathname);
    if (!match) return send(res, 404, "text/plain", "Not found");
    const cardId = match[1]!;

    if (!match[2] && req.method === "GET") {
      const state = await this.stateOf(cardId);
      if (!state.card) return send(res, 404, "text/plain", "This card is no longer available.");
      const boot: StandaloneBoot = { card: state.card, state, answerUrl: `/card/${cardId}/answer?k=${this.key}` };
      // JSON inside a script tag: escape "<" so card text can never close the tag.
      const script = `<script>window.__VIKALPA__=${JSON.stringify(boot).replace(/</g, "\\u003c")}</script>`;
      const html = (await this.viewHtml()).replace("</head>", `${script}</head>`);
      return send(res, 200, "text/html; charset=utf-8", html);
    }

    if (match[2] && req.method === "POST") {
      const body = JSON.parse(await readBody(req)) as { action?: unknown; message?: unknown };
      if (typeof body.action !== "string" || typeof body.message !== "string" || !body.message.trim()) {
        return send(res, 400, "application/json", JSON.stringify({ error: "action and message are required" }));
      }
      // One answer per card at a time, so two open tabs can't both reach the thread.
      if (this.inFlight.has(cardId)) return send(res, 409, "application/json", JSON.stringify({ error: "an answer is already being sent" }));
      this.inFlight.add(cardId);
      try {
        // The current state, not the page's: the card may since be answered (here, in the thread or the Inbox) or replaced.
        const state = await this.stateOf(cardId);
        if (!state.found) return send(res, 404, "application/json", JSON.stringify({ error: "unknown card" }));
        if (state.answer) return send(res, 409, "application/json", JSON.stringify({ error: "already answered", answer: state.answer }));
        if (state.replacedBy) {
          return send(res, 409, "application/json", JSON.stringify({ error: "This card was replaced by a newer one. Answer that one instead." }));
        }
        // Send first: an answer is recorded only once it has reached the thread.
        await this.deliver(body.message);
        const answer = { action: body.action, message: body.message, answeredAt: new Date().toISOString() };
        const saved = await this.store.answer(cardId, answer);
        return send(res, 200, "application/json", JSON.stringify({ ok: true, answer: saved.existing ?? answer }));
      } finally {
        this.inFlight.delete(cardId);
      }
    }
    return send(res, 405, "text/plain", "Method not allowed");
  }
}

function send(res: ServerResponse, status: number, type: string, body: string): void {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff" });
  res.end(body);
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error("answer too large"));
        req.destroy();
      } else chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}
