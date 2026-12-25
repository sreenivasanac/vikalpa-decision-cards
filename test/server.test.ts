// End-to-end over MCP: a real client talks to the server in memory, calls the
// card tools, and checks results, persistence and the plain-text fallback.
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { createServer } from "../src/server/index.js";
import { CardStore } from "../src/server/store.js";
import { CardWeb } from "../src/server/web.js";
import { formatAnswer } from "../src/shared/answer.js";
import { CARD_META_KEY, RESOURCE_URI, type Card } from "../src/shared/cards.js";

// Tests never reach a real T3 Code thread or the Inbox, even when run inside one.
delete process.env.T3CODE_THREAD_ID;
process.env.VIKALPA_INBOX_AFTER_MIN = "0";

async function connect(withUi: boolean) {
  const dir = await mkdtemp(join(tmpdir(), "vikalpa-test-"));
  const server = createServer(new CardStore(dir));
  const client = new Client(
    { name: "test", version: "1" },
    { capabilities: withUi ? { extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } } } : {} },
  );
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, dir };
}

const decision = {
  title: "Storage",
  questions: [
    { prompt: "Where?", options: [{ label: "R2", recommended: true }, { label: "S3" }] },
    { prompt: "Extras?", multi: true, options: [{ label: "Scan" }, { label: "Thumbs" }] },
  ],
};

describe("vikalpa server", () => {
  it("lists the card tools with the UI resource", async () => {
    const { client } = await connect(true);
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["ask_decision", "ask_form", "show_proof", "show_prototypes", "show_plan", "show_card"]));
    const decisionTool = tools.find((t) => t.name === "ask_decision")!;
    expect((decisionTool._meta as { ui: { resourceUri: string } }).ui.resourceUri).toBe(RESOURCE_URI);
  });

  it("returns a card in _meta and tells a UI client to end its turn", async () => {
    const { client } = await connect(true);
    const res = await client.callTool({ name: "ask_decision", arguments: decision });
    const card = (res._meta as Record<string, Card>)[CARD_META_KEY]!;
    expect(card.kind).toBe("decision");
    expect((res.content as { text: string }[])[0]!.text).toMatch(/End your turn/);
  });

  it("gives a client without MCP Apps the questions as text", async () => {
    const { client } = await connect(false);
    const res = await client.callTool({ name: "ask_decision", arguments: decision });
    const text = (res.content as { text: string }[])[0]!.text;
    expect(text).toMatch(/cannot show interactive cards/);
    expect(text).toMatch(/a\) R2 \(recommended\)/);
  });

  it("records an answer once and reports it on reload", async () => {
    const { client } = await connect(true);
    const res = await client.callTool({ name: "ask_decision", arguments: decision });
    const cardId = (res.structuredContent as { cardId: string }).cardId;
    const first = await client.callTool({ name: "vikalpa_record_answer", arguments: { cardId, action: "submit", message: "hi" } });
    expect((first.structuredContent as { ok: boolean }).ok).toBe(true);
    const second = await client.callTool({ name: "vikalpa_record_answer", arguments: { cardId, action: "submit", message: "again" } });
    expect((second.structuredContent as { ok: boolean }).ok).toBe(false);
    const state = await client.callTool({ name: "vikalpa_card_state", arguments: { cardId } });
    expect((state.structuredContent as { answer: { message: string } }).answer.message).toBe("hi");
  });

  it("inlines a local image and an html prototype", async () => {
    const { client, dir } = await connect(true);
    const png = join(dir, "a.png");
    const page = join(dir, "v.html");
    await writeFile(png, Buffer.from("89504e470d0a1a0a", "hex"));
    await writeFile(page, "<h1>Hi</h1>");
    const proof = await client.callTool({ name: "show_proof", arguments: { title: "P", before: { path: png }, after: { path: "relative.png" } } });
    const card = (proof._meta as Record<string, Extract<Card, { kind: "proof" }>>)[CARD_META_KEY]!;
    expect(card.data.before).toMatchObject({ kind: "image" });
    expect(card.data.after).toMatchObject({ kind: "missing" });
    const protos = await client.callTool({
      name: "show_prototypes",
      arguments: { title: "T", variants: [{ label: "A", path: page }, { label: "B", html: "<p>b</p>" }] },
    });
    const pc = (protos._meta as Record<string, Extract<Card, { kind: "prototypes" }>>)[CARD_META_KEY]!;
    expect(pc.data.variants[0]!.html).toBe("<h1>Hi</h1>");
  });

  it("refuses secrets files and unknown file types", async () => {
    const { client, dir } = await connect(true);
    const key = join(dir, ".ssh", "id_ed25519");
    const bin = join(dir, "blob.bin");
    await writeFile(bin, "x");
    const proof = await client.callTool({ name: "show_proof", arguments: { title: "P", before: { path: key }, after: { path: bin } } });
    const card = (proof._meta as Record<string, Extract<Card, { kind: "proof" }>>)[CARD_META_KEY]!;
    expect(card.data.before).toMatchObject({ kind: "missing", reason: expect.stringContaining("secrets") });
    expect(card.data.after).toMatchObject({ kind: "missing", reason: expect.stringContaining(".bin") });
  });

  it("always makes a fresh card id, and marks a replaced card", async () => {
    const { client } = await connect(true);
    const first = await client.callTool({ name: "ask_decision", arguments: { ...decision, id: "same" } });
    const firstId = (first.structuredContent as { cardId: string }).cardId;
    expect(firstId).not.toBe("same");
    const second = await client.callTool({ name: "ask_decision", arguments: { ...decision, replaces: firstId } });
    const secondId = (second.structuredContent as { cardId: string }).cardId;
    expect(secondId).not.toBe(firstId);
    const state = await client.callTool({ name: "vikalpa_card_state", arguments: { cardId: firstId } });
    expect((state.structuredContent as { replacedBy: string }).replacedBy).toBe(secondId);
  });

  it("lets the card read its state without asking the person (read-only tool)", async () => {
    const { client } = await connect(true);
    const { tools } = await client.listTools();
    expect(tools.find((t) => t.name === "vikalpa_card_state")!.annotations?.readOnlyHint).toBe(true);
  });

  it("refuses a card over T3 Code's size limit and names the largest part", async () => {
    const { client } = await connect(true);
    const big = `<p>${"x".repeat(240 * 1024)}</p>`;
    const res = await client.callTool({
      name: "show_prototypes",
      arguments: { title: "Big", variants: [{ label: "Huge", html: big }, { label: "Small", html: "<p>s</p>" }] },
    });
    expect(res.isError).toBe(true);
    const text = (res.content as { text: string }[])[0]!.text;
    expect(text).toMatch(/over the 230 KB/);
    expect(text).toMatch(/variant "Huge" 240 KB/);
    expect(res._meta?.[CARD_META_KEY]).toBeUndefined();
  });

  it("leaves the earlier card open when its replacement is refused for size", async () => {
    const { client } = await connect(true);
    const first = await client.callTool({ name: "ask_decision", arguments: decision });
    const firstId = (first.structuredContent as { cardId: string }).cardId;
    const big = `<p>${"x".repeat(240 * 1024)}</p>`;
    const refused = await client.callTool({
      name: "show_prototypes",
      arguments: { title: "Big", replaces: firstId, variants: [{ label: "A", html: big }, { label: "B", html: "<p>b</p>" }] },
    });
    expect(refused.isError).toBe(true);
    const state = await client.callTool({ name: "vikalpa_card_state", arguments: { cardId: firstId } });
    expect((state.structuredContent as { replacedBy: string | null }).replacedBy).toBeNull();
  });

  it("records only one of two answers sent at once", async () => {
    const { client } = await connect(true);
    const res = await client.callTool({ name: "ask_decision", arguments: decision });
    const cardId = (res.structuredContent as { cardId: string }).cardId;
    const both = await Promise.all(
      ["a", "b"].map((message) => client.callTool({ name: "vikalpa_record_answer", arguments: { cardId, action: "submit", message } })),
    );
    expect(both.filter((r) => (r.structuredContent as { ok: boolean }).ok)).toHaveLength(1);
  });

  it("serves the view resource", async () => {
    const { client } = await connect(true);
    const res = await client.readResource({ uri: RESOURCE_URI });
    const html = (res.contents[0] as { text: string }).text;
    expect(html).toContain("<html");
    expect(html).not.toContain("main.tsx");
  });
});

describe("formatAnswer", () => {
  const card: Card = {
    cardId: "c1",
    createdAt: "",
    kind: "decision",
    data: { title: "Storage", questions: [{ id: "q1", prompt: "Where?", options: [{ label: "R2", recommended: true }, { label: "S3" }] }] },
  };
  it("keeps the picked option and the note together", () => {
    const text = formatAnswer(card, {
      action: "submit",
      actionLabel: "Send answer",
      values: { kind: "decision", value: { q1: { selected: ["R2"], other: "", note: "EU region" } } },
      note: "thanks",
    });
    expect(text).toContain('Card answer — "Storage"');
    expect(text).toContain("Where? → R2 (recommended)");
    expect(text).toContain("Note: EU region");
    expect(text).toContain("Note: thanks");
  });
  it("asks the agent to explain a question the person is not sure about", () => {
    const text = formatAnswer(card, {
      action: "submit",
      actionLabel: "Send answer",
      values: { kind: "decision", value: { q1: { selected: [], other: "", note: "", explain: true } } },
      note: "",
    });
    expect(text).toContain("Where? → not sure, explain this question more plainly");
  });
  it("formats a decline with its reason", () => {
    const text = formatAnswer(card, { action: "decline", actionLabel: "Declined", note: "Ask me later" });
    expect(text).toContain("Declined");
    expect(text).toContain("Reason: Ask me later");
  });
});

describe("inbox mode", () => {
  const callInbox = async (kind: string, card: unknown) => {
    const { client } = await connect(false);
    return client.callTool({ name: "card_for_inbox", arguments: { kind, card } });
  };

  it("turns a decision into question blocks with the recommendation", async () => {
    const res = await callInbox("decision", decision);
    const msg = res.structuredContent as { subject: string; body: string; attachments: string[] };
    expect(msg.subject).toBe("Storage");
    expect(msg.body).toContain(":::question\nWhere?");
    expect(msg.body).toContain("- [ ] R2\n");
    expect(msg.body).toContain("Recommended: R2");
    expect(msg.body).toContain(":::question-multi\nExtras?");
  });

  it("turns form fields into choice and text questions", async () => {
    const res = await callInbox("form", {
      title: "Page",
      fields: [
        { id: "plan", label: "Plan", type: "select", options: ["Free", "Pro"], default: "Pro" },
        { id: "seats", label: "Seats", type: "number", min: 1, max: 50, default: 5 },
        { id: "beta", label: "Beta?", type: "toggle", default: false },
      ],
    });
    const body = (res.structuredContent as { body: string }).body;
    expect(body).toContain(":::question\nPlan");
    expect(body).toContain("Recommended: Pro");
    expect(body).toContain(":::question-text\nSeats");
    expect(body).toContain("between 1 and 50");
    expect(body).toContain("Recommended: No");
  });

  it("writes inline prototypes to unique files and attaches them", async () => {
    const dir = await mkdtemp(join(tmpdir(), "vikalpa home "));
    process.env.VIKALPA_HOME = dir;
    try {
      const first = await callInbox("prototypes", {
        title: "Header",
        variants: [
          { label: "A", html: "<p>a1</p>", recommended: true },
          { label: "B", html: "<p>b1</p>" },
        ],
      });
      const second = await callInbox("prototypes", {
        title: "Header",
        variants: [
          { label: "A", html: "<p>a2</p>" },
          { label: "A!", html: "<p>a3</p>" },
        ],
      });
      const msg1 = first.structuredContent as { body: string; attachments: string[] };
      const msg2 = second.structuredContent as { body: string; attachments: string[] };
      const [a1, b1] = msg1.attachments;
      const [a2, a3] = msg2.attachments;
      expect(msg1.attachments).toHaveLength(2);
      expect(msg2.attachments).toHaveLength(2);
      expect(a1).toMatch(/\/inbox\/[0-9a-f-]{36}\/A-[0-9a-f]{8}\.html$/);
      expect(b1).toMatch(/\/inbox\/[0-9a-f-]{36}\/B-[0-9a-f]{8}\.html$/);
      expect(a2).toMatch(/\/inbox\/[0-9a-f-]{36}\/A-[0-9a-f]{8}\.html$/);
      expect(a3).toMatch(/\/inbox\/[0-9a-f-]{36}\/A-[0-9a-f]{8}\.html$/);
      expect(new Set([a1, a2, a3]).size).toBe(3);
      expect(await readFile(a1!, "utf8")).toBe("<p>a1</p>");
      expect(await readFile(a2!, "utf8")).toBe("<p>a2</p>");
      expect(await readFile(a3!, "utf8")).toBe("<p>a3</p>");
      expect(msg1.body).toContain(`    Prototype: ${a1!.replace(/ /g, "%20")}`);
      expect(msg1.body).not.toMatch(/Prototype: .* /);
    } finally {
      delete process.env.VIKALPA_HOME;
    }
  });

  it("turns a plan into a plan block, action items and an approval question", async () => {
    const res = await callInbox("plan", {
      title: "Ship it",
      steps: [
        { id: "a", title: "Build" },
        { id: "b", title: "Sign in to Stripe", userTask: true, dependsOn: ["a"] },
      ],
    });
    const body = (res.structuredContent as { body: string }).body;
    const planBlock = body.match(/:::plan\n([\s\S]*?)\n:::/)?.[1] ?? "";
    expect(planBlock).toContain("Ship it");
    expect(planBlock).toContain("1. **Build**");
    expect(planBlock).toContain("2. **Sign in to Stripe**");
    expect(planBlock).toContain("(after 1)");
    expect(body).toContain(":::action\nSign in to Stripe");
    expect(body).toContain("Go ahead with this plan");
  });

  it("refuses an invalid card", async () => {
    const res = await callInbox("decision", { title: "x", questions: [] });
    expect(res.isError).toBe(true);
  });
});

describe("browser mode page", () => {
  it("serves the card with its key, sends the answer once, and refuses other hosts", async () => {
    const dir = await mkdtemp(join(tmpdir(), "vikalpa-web-"));
    const store = new CardStore(dir);
    const card: Card = {
      cardId: "11111111-2222-3333-4444-555555555555",
      createdAt: new Date().toISOString(),
      kind: "decision",
      data: { title: "Pick </script><b>", questions: [{ id: "q1", prompt: "Which?", options: [{ label: "A" }] }] },
    };
    await store.put(card, {});
    const sent: string[] = [];
    const web = new CardWeb(
      store,
      async () => "<html><head></head><body></body></html>",
      async (text) => {
        sent.push(text);
      },
      async (id) => {
        const s = await store.get(id);
        return { found: Boolean(s), card: s?.card ?? null, answer: s?.answer ?? null, replacedBy: s?.replacedBy ?? null, inbox: null };
      },
    );
    try {
      const url = new URL(await web.urlFor(card.cardId));
      const page = await fetch(url);
      expect(page.status).toBe(200);
      const html = await page.text();
      expect(html).toContain("window.__VIKALPA__=");
      expect(html).not.toContain("</script><b>");

      const noKey = await fetch(`${url.origin}${url.pathname}`);
      expect(noKey.status).toBe(403);

      const answerUrl = `${url.origin}${url.pathname}/answer${url.search}`;
      const post = (message: string) =>
        fetch(answerUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "submit", message }) });
      expect((await post("first")).status).toBe(200);
      expect((await post("second")).status).toBe(409);
      expect(sent).toEqual(["first"]);
      expect((await store.get(card.cardId))?.answer?.message).toBe("first");

      const replaced: Card = { ...card, cardId: "99999999-2222-3333-4444-555555555555" };
      await store.put(replaced, {});
      await store.update(replaced.cardId, (s) => ({ ...s, replacedBy: card.cardId }));
      const replacedUrl = `${url.origin}/card/${replaced.cardId}/answer${url.search}`;
      const late = await fetch(replacedUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "submit", message: "late" }) });
      expect(late.status).toBe(409);
      expect(sent).toEqual(["first"]);
    } finally {
      web.close();
    }
  });
});
