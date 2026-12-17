// Demo gallery: every card kind with realistic content, rendered without a
// host. Opened by loading dist/view/card.html directly in a browser. Sending
// shows the message that would be posted to the thread.
import { useState } from "react";
import type { Answer, Card } from "../shared/cards.js";
import { formatAnswer, type Submission } from "../shared/answer.js";
import { CardView } from "./App.js";

const now = new Date().toISOString();

const svg = (fill: string, label: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"><rect width="800" height="400" fill="${fill}"/><rect x="40" y="40" width="300" height="28" rx="6" fill="#fff" opacity=".85"/><rect x="40" y="96" width="720" height="220" rx="12" fill="#fff" opacity=".35"/><text x="400" y="370" font-family="system-ui" font-size="22" fill="#fff" text-anchor="middle">${label}</text></svg>`,
  )}`;

const proto = (bg: string, accent: string, name: string) => `<!doctype html><html><body style="margin:0;font:15px system-ui;background:${bg};color:#111">
<div style="padding:28px"><h2 style="margin:0 0 8px">${name}</h2><p style="margin:0 0 16px;color:#555">Upload a file to start.</p>
<button onclick="this.textContent='Uploading…'" style="background:${accent};color:#fff;border:0;border-radius:8px;padding:10px 16px;font:inherit;cursor:pointer">Choose file</button></div></body></html>`;

export const DEMO_CARDS: Card[] = [
  {
    cardId: "demo-decision",
    createdAt: now,
    kind: "decision",
    data: {
      title: "Storage for user uploads",
      intro: "Uploads are capped at **25 MB**. All three work with the current `api/upload` route.",
      questions: [
        {
          id: "store",
          prompt: "Where should uploads live?",
          tradeoff: { x: "Cost", y: "Simplicity" },
          options: [
            { label: "Cloudflare R2", description: "No egress fees; S3-compatible API.", recommended: true, x: 2, y: 7 },
            { label: "AWS S3", description: "Most mature; egress billed.", x: 6, y: 6 },
            { label: "Local disk on the VPS", description: "Free, but backups are on us.", x: 1, y: 9 },
          ],
        },
        {
          id: "extras",
          prompt: "Which extras do you want in v1?",
          multi: true,
          options: [
            { label: "Virus scan", recommended: true },
            { label: "Image thumbnails" },
            { label: "Resumable uploads" },
          ],
        },
      ],
    },
  },
  {
    cardId: "demo-form",
    createdAt: now,
    kind: "form",
    data: {
      title: "Rate limits for the public API",
      fields: [
        { id: "rpm", label: "Requests per minute", type: "slider", min: 10, max: 600, step: 10, default: 120, unit: "req/min" },
        { id: "burst", label: "Allow short bursts", type: "toggle", default: true },
        { id: "tier", label: "Default tier", type: "select", options: ["Free", "Pro", "Team"], default: "Free" },
        { id: "start", label: "Start enforcing on", type: "date" },
        { id: "regions", label: "Regions", type: "multiselect", options: ["US", "EU", "India", "Japan"], default: ["US", "EU"] },
        { id: "brand", label: "Error page accent", type: "color", default: "#2563eb" },
        { id: "message", label: "Message shown when limited", type: "textarea", placeholder: "You're going a bit fast…" },
      ],
    },
  },
  {
    cardId: "demo-proof",
    createdAt: now,
    kind: "proof",
    data: {
      title: "Settings page redesign",
      why: "The old page hid the billing section below six panels; support gets three tickets a week about it.",
      changes: ["Billing moved to the second tab", "Danger zone grouped at the end", "Save bar sticks to the bottom"],
      before: { kind: "image", src: svg("#64748b", "Before"), caption: "Before" },
      after: { kind: "image", src: svg("#0f766e", "After"), caption: "After" },
      wording: [{ label: "Save button", before: "Submit changes to your account settings", after: "Save changes" }],
      checks: [
        { label: "Unit tests", status: "pass", detail: "212 passed" },
        { label: "Playwright at 390 px and 1440 px", status: "pass" },
        { label: "Axe accessibility scan", status: "warn", detail: "1 contrast warning on a disabled button" },
      ],
      risk: { blast: 2, behavior: 3, undo: 1, evidence: 1, sensitivity: 2, novelty: 1, deps: 0 },
      afterSteps: ["Open the PR", "Deploy to staging", "Check the live URL"],
    },
  },
  {
    cardId: "demo-prototypes",
    createdAt: now,
    kind: "prototypes",
    data: {
      title: "Empty state for the uploads page",
      variants: [
        { label: "Quiet", notes: "Plain text and one button.", html: proto("#fafafa", "#111827", "No files yet") },
        { label: "Guided", notes: "Adds the three file types we accept.", recommended: true, html: proto("#f0f9ff", "#0369a1", "Bring your first file") },
        { label: "Bold", notes: "Large drop zone.", html: proto("#fff7ed", "#c2410c", "Drop files anywhere") },
      ],
    },
  },
  {
    cardId: "demo-plan",
    createdAt: now,
    kind: "plan",
    data: {
      title: "Add Google sign-in",
      intro: "Six steps, about two hours. Step 2 needs you.",
      steps: [
        { id: "a", title: "Add the auth library and session table", detail: "Better Auth with the existing Postgres." },
        { id: "b", title: "Create the OAuth client in Google Cloud", userTask: true, detail: "I'll give you the exact redirect URL." },
        { id: "c", title: "Wire the sign-in button and callback", dependsOn: ["a", "b"] },
        { id: "d", title: "Migrate existing email accounts", dependsOn: ["a"], detail: "Link by verified email." },
        { id: "e", title: "Add a sign-out item to the menu", optional: true, dependsOn: ["c"] },
        { id: "f", title: "Test in a fresh browser profile", dependsOn: ["c", "d"] },
      ],
    },
  },
  {
    cardId: "demo-free",
    createdAt: now,
    kind: "free",
    data: {
      title: "Budget for the image model",
      html: `<p>Generating 40 hero images costs about <strong>$1.20</strong> on Nano Banana Pro.</p>
<label for="cap">Spending cap (USD)</label><input id="cap" name="cap" type="number" value="2" step="0.5">
<label><input type="checkbox" name="watermark" checked> Keep a watermark on drafts</label>`,
      actions: [
        { id: "cheaper", label: "Use a cheaper model" },
        { id: "go", label: "Go ahead", primary: true },
      ],
    },
  },
];

export function Demo() {
  const only = new URLSearchParams(location.search).get("card");
  const cards = only ? DEMO_CARDS.filter((c) => c.cardId === `demo-${only}`) : DEMO_CARDS;
  return (
    <main style={{ display: "grid", gap: 28, padding: 16 }}>
      {cards.map((c) => (
        <DemoCard key={c.cardId} card={c} />
      ))}
    </main>
  );
}

function DemoCard({ card }: { card: Card }) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const send = async (s: Submission) => {
    const message = formatAnswer(card, s);
    console.info(`[vikalpa demo] would post:\n${message}`);
    setAnswer({ action: s.action, message, answeredAt: new Date().toISOString() });
  };
  return <CardView card={card} answer={answer} onSend={send} />;
}
