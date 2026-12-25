// Inbox mode: turns a vikalpa card into Plannotator Inbox blocks (:::question,
// :::question-multi, :::question-text, :::plan, :::action), so the same card can
// be answered in the Plannotator Inbox (also from a phone) by any agent that has
// the Inbox tool. vikalpa does not send the message itself: only the agent's own
// Inbox tool knows which session the reply should wake.
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { answerHowTo, visualAsText } from "../shared/visualText.js";
import {
  DecisionInput,
  FormInput,
  FreeCardInput,
  PlanInput,
  ProofInput,
  PrototypesInput,
  type MediaInput,
} from "../shared/cards.js";

export const INBOX_SCHEMAS = {
  decision: DecisionInput,
  form: FormInput,
  proof: ProofInput,
  prototypes: PrototypesInput,
  plan: PlanInput,
  free: FreeCardInput,
} as const;
export type InboxKind = keyof typeof INBOX_SCHEMAS;

export type InboxMessage = { subject: string; body: string; attachments: string[] };

/** Where inline HTML is written so the Inbox can open it as a file. */
function inboxDir(): string {
  return process.env.VIKALPA_HOME ? join(process.env.VIKALPA_HOME, "inbox") : join(homedir(), ".vikalpa", "inbox");
}

/** One line of card text: block syntax is line-based, so a stray newline would break the card. */
const line = (s: string | undefined): string => (s ?? "").replace(/\s*\n\s*/g, " ").trim();

/** Builds one message; collects the files it writes or points to. */
class Builder {
  readonly attachments: string[] = [];
  private dir: string | undefined;
  constructor(private readonly cardId: string) {}

  /** Writes inline HTML to a file the Inbox can open, and attaches it. */
  async htmlFile(name: string, html: string): Promise<string> {
    this.dir ??= join(inboxDir(), this.cardId);
    await mkdir(this.dir, { recursive: true });
    const safe = name.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "page";
    // Append a short UUID so colliding labels never overwrite each other's HTML.
    const path = join(this.dir, `${safe}-${randomUUID().slice(0, 8)}.html`);
    await writeFile(path, html, "utf8");
    this.attach(path);
    return path;
  }

  attach(path: string): void {
    if (!this.attachments.includes(path)) this.attachments.push(path);
  }

  /** Markdown for a picture or page: an inline image, or a link to an attached page. */
  async media(media: MediaInput | undefined, alt: string): Promise<string> {
    if (!media) return "";
    if (media.url) return `![${line(alt)}](${media.url})`;
    if (media.path) {
      if (/\.html?$/i.test(media.path)) {
        this.attach(media.path);
        return `[${line(alt)}](${media.path})`;
      }
      return `![${line(alt)}](${media.path})`;
    }
    if (media.html !== undefined) return `[${line(alt)}](${await this.htmlFile(alt, media.html)})`;
    return media.text ? `\`${line(media.text)}\`` : "";
  }
}

/** Converts a card input of the given kind to an Inbox message. Throws on invalid input. */
export async function toInbox(kind: InboxKind, raw: unknown, cardId: string = randomUUID()): Promise<InboxMessage> {
  const parsed = INBOX_SCHEMAS[kind].safeParse(raw);
  if (!parsed.success) throw new Error(parsed.error.issues.map((i) => `${i.path.join(".") || "card"}: ${i.message}`).join("; "));
  const card = parsed.data as { title: string; intro?: string };
  const b = new Builder(cardId);
  const parts: string[] = [];
  if (card.intro) parts.push(card.intro.trim());

  switch (kind) {
    case "decision":
      for (const q of (parsed.data as z.infer<typeof DecisionInput>).questions) parts.push(await decisionBlock(b, q));
      break;
    case "form":
      for (const f of (parsed.data as z.infer<typeof FormInput>).fields) parts.push(formBlock(f));
      break;
    case "proof":
      parts.push(...(await proofBlocks(b, parsed.data as z.infer<typeof ProofInput>)));
      break;
    case "prototypes":
      parts.push(await prototypesBlock(b, parsed.data as z.infer<typeof PrototypesInput>));
      break;
    case "plan":
      parts.push(...planBlocks(parsed.data as z.infer<typeof PlanInput>));
      break;
    case "free":
      parts.push(await freeBlock(b, parsed.data as z.infer<typeof FreeCardInput>));
      break;
  }
  return { subject: line(card.title), body: parts.filter(Boolean).join("\n\n") + "\n", attachments: b.attachments };
}

type DecisionQuestion = z.infer<typeof DecisionInput>["questions"][number];

async function decisionBlock(b: Builder, q: DecisionQuestion): Promise<string> {
  // Ranking, rating, budgets and points have no Inbox control, so those become
  // a text question that says how to answer and lists the options.
  const how = answerHowTo(q);
  const out = [how ? ":::question-text" : q.multi ? ":::question-multi" : ":::question", line(q.prompt)];
  if (how) out.push("", how);
  if (q.tradeoff) out.push("", `Each choice notes where it sits on ${line(q.tradeoff.x)} and ${line(q.tradeoff.y)} (0-10).`);
  if (q.visual) out.push("", ...visualAsText(q.visual).map((l) => line(l)));
  out.push("");
  for (const o of q.options) {
    const picture = o.image ? await b.media(o.image, o.label) : "";
    const place =
      q.tradeoff && o.x !== undefined && o.y !== undefined ? `${line(q.tradeoff.x)} ${o.x}, ${line(q.tradeoff.y)} ${o.y}` : "";
    const shown = o.visual ? visualAsText(o.visual).map((l) => line(l)).join("; ") : "";
    const after = [picture, line(o.description), place, shown].filter(Boolean).join(" ");
    out.push(`${how ? "-" : "- [ ]"} ${line(o.label)}${after ? ` — ${after}` : ""}`);
  }
  const recommended = q.options.filter((o) => o.recommended).map((o) => line(o.label));
  if (recommended.length) out.push("", `Recommended: ${recommended.join(", ")}`);
  out.push(":::");
  return out.join("\n");
}

type FormField = z.infer<typeof FormInput>["fields"][number];

/** A form field becomes one question: choices where the field has them, free text otherwise. */
function formBlock(f: FormField): string {
  const context = [line(f.help)];
  const def = f.default;
  if (f.type === "select" || f.type === "multiselect") {
    const out = [f.type === "multiselect" ? ":::question-multi" : ":::question", line(f.label)];
    if (context[0]) out.push("", context[0]);
    out.push("", ...(f.options ?? []).map((o) => `- [ ] ${line(o)}`));
    const picks = Array.isArray(def) ? def : typeof def === "string" ? [def] : [];
    if (picks.length) out.push("", `Recommended: ${picks.map(line).join(", ")}`);
    out.push(":::");
    return out.join("\n");
  }
  if (f.type === "toggle") {
    const out = [":::question", line(f.label)];
    if (context[0]) out.push("", context[0]);
    out.push("", "- [ ] Yes", "- [ ] No");
    if (typeof def === "boolean") out.push("", `Recommended: ${def ? "Yes" : "No"}`);
    out.push(":::");
    return out.join("\n");
  }
  // Text-like fields carry their constraints as context, since the Inbox has no typed inputs.
  const unit = f.unit ? ` ${line(f.unit)}` : "";
  if (f.type === "number" || f.type === "slider") {
    const range =
      f.min !== undefined && f.max !== undefined
        ? `between ${f.min} and ${f.max}${unit}`
        : f.min !== undefined
          ? `at least ${f.min}${unit}`
          : f.max !== undefined
            ? `at most ${f.max}${unit}`
            : unit ? `in${unit}` : "";
    context.push(`A number${range ? ` ${range}` : ""}.`);
  }
  if (f.type === "date") context.push("A date, YYYY-MM-DD.");
  if (f.type === "color") context.push("A hex colour such as #3b82f6.");
  if (def !== undefined && def !== "") context.push(`Default: ${Array.isArray(def) ? def.join(", ") : String(def)}${unit}.`);
  if (f.required === false) context.push("Optional: skip it to leave it empty.");
  const out = [":::question-text", line(f.label)];
  const ctx = context.filter(Boolean).join(" ");
  if (ctx) out.push("", ctx);
  if (def !== undefined && def !== "" && !Array.isArray(def)) out.push("", `Recommended: ${String(def)}${unit}`);
  out.push(":::");
  return out.join("\n");
}

const CHECK_MARK = { pass: "pass", fail: "FAIL", warn: "warn", skip: "skipped" } as const;
const RISK_LABELS: Record<string, string> = {
  blast: "Blast radius",
  behavior: "Behaviour change",
  undo: "Hard to undo",
  evidence: "Thin evidence",
  sensitivity: "Sensitive data",
  novelty: "New territory",
  deps: "Dependencies",
};

async function proofBlocks(b: Builder, p: z.infer<typeof ProofInput>): Promise<string[]> {
  const parts: string[] = [];
  if (p.why) parts.push(`**Why:** ${p.why.trim()}`);
  if (p.changes?.length) parts.push(["**What changed**", ...p.changes.map((c) => `- ${line(c)}`)].join("\n"));
  if (p.checks?.length)
    parts.push(
      ["| Check | Result | Detail |", "| - | - | - |", ...p.checks.map((c) => `| ${line(c.label)} | ${CHECK_MARK[c.status]} | ${line(c.detail)} |`)].join("\n"),
    );
  if (p.risk)
    parts.push(
      [
        "**Risk** (0 none, 5 high; no overall score)",
        "",
        "| Axis | Score |",
        "| - | - |",
        ...Object.entries(p.risk).map(([k, v]) => `| ${RISK_LABELS[k] ?? k} | ${v} |`),
      ].join("\n"),
    );
  if (p.afterSteps?.length) parts.push(["**Once approved**", ...p.afterSteps.map((s, i) => `${i + 1}. ${line(s)}`)].join("\n"));

  const q = [":::question", `Approve this change: ${line(p.title)}?`, ""];
  const before = await b.media(p.before, "Before");
  const after = await b.media(p.after, "After");
  if (before) q.push(`Shows: ${before} before the change`);
  if (after) q.push(`Shows: ${after} after the change`);
  for (const w of p.wording ?? []) {
    q.push(`Where: ${line(w.label) || "Changed text"}`, `Before: ${line(w.before)}`, `After: ${line(w.after)}`);
  }
  q.push("", "- [ ] Approve", "- [ ] Send it back — say what to change in a note", "- [ ] Review carefully first — I'll look closer before deciding", ":::");
  parts.push(q.join("\n"));
  return parts;
}

// Plannotator's Prototype: parser rejects whitespace and strips ?/# before decoding against attachment paths.
const prototypeTarget = (path: string): string => path.replace(/[\s%#?]/g, (c) => encodeURIComponent(c));

async function prototypesBlock(b: Builder, p: z.infer<typeof PrototypesInput>): Promise<string> {
  const out = [p.multi ? ":::question-multi" : ":::question", `Which prototype should go ahead? ${line(p.title)}`, ""];
  for (const v of p.variants) {
    const page = v.path ? (b.attach(v.path), v.path) : v.html !== undefined ? await b.htmlFile(v.label, v.html) : undefined;
    out.push(`- [ ] ${line(v.label)}${v.notes ? ` — ${line(v.notes)}` : ""}`);
    if (page) out.push(`    Prototype: ${prototypeTarget(page)}`);
  }
  const recommended = p.variants.filter((v) => v.recommended).map((v) => line(v.label));
  if (recommended.length) out.push("", `Recommended: ${recommended.join(", ")}`);
  out.push(":::");
  return out.join("\n");
}

function planBlocks(p: z.infer<typeof PlanInput>): string[] {
  const titles = new Map(p.steps.map((s, i) => [s.id, `${i + 1}`]));
  const list = p.steps.map((s, i) => {
    const deps = s.dependsOn?.length ? ` (after ${s.dependsOn.map((d) => titles.get(d) ?? d).join(", ")})` : "";
    const marks = [s.optional ? "optional" : "", s.userTask ? "you do this" : ""].filter(Boolean).join(", ");
    return `${i + 1}. **${line(s.title)}**${marks ? ` _(${marks})_` : ""}${deps}${s.detail ? ` — ${line(s.detail)}` : ""}`;
  });
  // Steps must sit inside :::plan ... ::: so Plannotator parses the block as a plan card.
  const parts = [[":::plan", line(p.title), ...list, ":::"].join("\n")];
  const optional = p.steps.filter((s) => s.optional);
  if (optional.length)
    parts.push([":::question-multi", "Which optional steps should stay in?", "", ...optional.map((s) => `- [ ] ${line(s.title)}`), ":::"].join("\n"));
  for (const s of p.steps.filter((x) => x.userTask)) {
    parts.push([":::action", line(s.title), line(s.detail) || "This step needs you; the plan waits on it.", ":::"].join("\n"));
  }
  parts.push(
    [":::question", `Go ahead with this plan: ${line(p.title)}?`, "", "- [ ] Approve and build", "- [ ] Send it back — say what to change in a note", "", "Recommended: Approve and build", ":::"].join("\n"),
  );
  return parts;
}

async function freeBlock(b: Builder, f: z.infer<typeof FreeCardInput>): Promise<string> {
  const page = await b.htmlFile(f.title, `<!doctype html><meta charset="utf-8"><title>${f.title.replace(/[<&]/g, (c) => (c === "<" ? "&lt;" : "&amp;"))}</title>${f.html}`);
  const out = [":::question", line(f.title), "", `Shows: [the card](${page}) the details to read before answering`, ""];
  out.push(...f.actions.map((a) => `- [ ] ${line(a.label)}`));
  const primary = f.actions.find((a) => a.primary);
  if (primary) out.push("", `Recommended: ${line(primary.label)}`);
  out.push(":::");
  return out.join("\n");
}
