// Inbox copy of a card left unanswered: after a while, the same card goes to
// the Plannotator Inbox so it can be answered away from the desk (a phone).
// The thread is the record of answers: before sending, and every minute after,
// the T3 thread is checked for the card's answer. Once the card is answered
// there, the Inbox copy is withdrawn; whichever answer comes first counts.
// Only runs inside T3 Code, where the thread can be read and the Inbox's
// `--t3` mode routes the reply back into the same thread.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import type { Card } from "../shared/cards.js";
import { toInbox, type InboxKind } from "./inbox.js";
import type { CardStore } from "./store.js";
import { findAnswerInThread, t3Available, t3ThreadId } from "./t3.js";

/** Minutes a card waits before its Inbox copy goes out. VIKALPA_INBOX_AFTER_MIN=0 turns copies off. */
export function inboxDelayMs(): number {
  const raw = process.env.VIKALPA_INBOX_AFTER_MIN;
  const minutes = raw === undefined || raw === "" ? 30 : Number(raw);
  return Number.isFinite(minutes) && minutes > 0 ? minutes * 60_000 : 0;
}

const POLL_MS = 60_000;
/** Stop watching a thread for an answer after this long; the Inbox copy then stays as it is. */
const WATCH_FOR_MS = 24 * 60 * 60_000;

function plannotatorCli(): string | undefined {
  const path = process.env.VIKALPA_PLANNOTATOR ?? join(homedir(), ".local", "bin", "plannotator");
  return existsSync(path) ? path : undefined;
}

/** Calls one tool on the Inbox MCP server, started for the call in T3 mode so replies wake this thread. */
async function inboxCall(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const cli = plannotatorCli();
  if (!cli) throw new Error("plannotator not found");
  const transport = new StdioClientTransport({
    command: cli,
    args: ["inbox", "mcp", "--t3"],
    env: process.env as Record<string, string>,
    stderr: "ignore",
  });
  const client = new Client({ name: "vikalpa", version: "0.2.0" });
  await client.connect(transport);
  try {
    const res = await client.callTool({ name, arguments: args });
    if (res.isError) throw new Error(JSON.stringify(res.content).slice(0, 300));
    const text = (res.content as { type: string; text?: string }[]).find((c) => c.type === "text")?.text ?? "{}";
    try {
      return (res.structuredContent as Record<string, unknown>) ?? (JSON.parse(text) as Record<string, unknown>);
    } catch {
      return { text };
    }
  } finally {
    await client.close().catch(() => undefined);
  }
}

/** Whether the person answered the Inbox copy: one of its questions carries their answer. */
export async function answeredInInbox(messageId: string): Promise<boolean> {
  try {
    const res = await inboxCall("read_thread", { message_id: messageId, format: "full" });
    type Q = { state?: string; answer?: unknown };
    const messages = (res.thread as { messages?: { questions?: Q[] }[] } | undefined)?.messages ?? [];
    // Only an answer counts: a set-aside or reopened question is not one.
    return messages.some((m) => (m.questions ?? []).some((q) => q.answer != null || q.state === "sent"));
  } catch (error) {
    console.error("vikalpa: inbox read:", (error as Error).message);
    return false;
  }
}

/** Tries for a failed send or withdrawal, a few minutes apart. */
const RETRIES = 3;
const RETRY_MS = 2 * 60_000;

export class InboxFollowUp {
  private readonly timers = new Set<NodeJS.Timeout>();

  constructor(
    private readonly store: CardStore,
    private readonly delayMs = inboxDelayMs(),
  ) {}

  get enabled(): boolean {
    return this.delayMs > 0 && t3Available() && Boolean(plannotatorCli());
  }

  /** Schedules the Inbox copy of a card just shown. */
  schedule(card: Card): void {
    if (!this.enabled) return;
    this.later(this.delayMs, () => this.sendIfOpen(card));
  }

  /** Runs `fn` after `ms`; a failure is tried again a few times (the send is idempotent by card id). */
  private later(ms: number, fn: () => Promise<void>, attempt = 1): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      fn().catch((error) => {
        console.error("vikalpa: inbox copy:", (error as Error).message);
        if (attempt < RETRIES) this.later(RETRY_MS * attempt, fn, attempt + 1);
      });
    }, ms);
    timer.unref();
    this.timers.add(timer);
  }

  private async sendIfOpen(card: Card): Promise<void> {
    const threadId = t3ThreadId();
    const stored = await this.store.get(card.cardId);
    if (!threadId || !stored || stored.answer || stored.replacedBy || stored.inbox || stored.input === undefined) return;
    if (await findAnswerInThread(threadId, card.cardId)) return;

    const message = await toInbox(card.kind as InboxKind, stored.input, card.cardId);
    const body =
      `This card has waited ${Math.round(this.delayMs / 60_000)} minutes in your T3 Code thread. Answer here or on the card; the first answer counts.\n\n` +
      message.body;
    const sent = await inboxCall("send_message", {
      subject: message.subject,
      body,
      attachments: message.attachments,
      project_path: process.cwd(),
      agent_name: "vikalpa",
      idempotency_key: `vikalpa-${card.cardId}`,
    });
    const messageId = typeof sent.message_id === "string" ? sent.message_id : undefined;
    if (!messageId) throw new Error("the Inbox did not return a message id");
    await this.store.update(card.cardId, (s) => ({ ...s, inbox: { messageId, sentAt: new Date().toISOString() } }));
    this.watch(card.cardId, threadId, Date.now());
  }

  /** Withdraws the Inbox copy once the card is answered in the thread. */
  private watch(cardId: string, threadId: string, since: number): void {
    this.later(POLL_MS, async () => {
      const stored = await this.store.get(cardId);
      if (!stored?.inbox || stored.inbox.resolved) return;
      // Withdraw it once the card is answered in the thread, or replaced by a newer card.
      if (stored.answer || stored.replacedBy || (await findAnswerInThread(threadId, cardId))) {
        await inboxCall("resolve_message", { message_id: stored.inbox.messageId });
        await this.store.update(cardId, (s) => (s.inbox ? { ...s, inbox: { ...s.inbox, resolved: true } } : undefined));
        return;
      }
      if (Date.now() - since < WATCH_FOR_MS) this.watch(cardId, threadId, since);
    });
  }
}
