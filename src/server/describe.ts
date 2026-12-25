// Plain-text versions of a card. The agent always gets a short summary; an
// agent whose client cannot show MCP Apps gets the full questions as text so it
// can ask the user in chat instead.
import type { Card } from "../shared/cards.js";
import { answerHowTo, visualAsText } from "../shared/visualText.js";

export function cardAsText(card: Card): string {
  const lines: string[] = [`${card.data.title}`];
  if (card.data.intro) lines.push(card.data.intro);
  switch (card.kind) {
    case "decision":
      card.data.questions.forEach((q, i) => {
        const how = answerHowTo(q);
        lines.push("", `${i + 1}. ${q.prompt}${how ? ` ${how}` : q.multi ? " (pick any)" : ""}`);
        if (q.visual) lines.push(...visualAsText(q.visual).map((l) => `   ${l}`));
        q.options.forEach((o, j) => {
          const letter = String.fromCharCode(97 + j);
          lines.push(`   ${letter}) ${o.label}${o.recommended ? " (recommended)" : ""}${o.description ? ` — ${o.description}` : ""}`);
          if (o.visual) lines.push(...visualAsText(o.visual).map((l) => `      ${l}`));
        });
        if (q.allowOther !== false && !how) lines.push("   or something else");
      });
      break;
    case "form":
      card.data.fields.forEach((f) => {
        const range = f.min !== undefined || f.max !== undefined ? ` [${f.min ?? ""}–${f.max ?? ""}${f.unit ?? ""}]` : "";
        const opts = f.options ? `: ${f.options.join(" / ")}` : "";
        const def = f.default !== undefined ? ` (default ${JSON.stringify(f.default)})` : "";
        lines.push(`- ${f.label}${range}${opts}${def}`);
      });
      break;
    case "proof":
      if (card.data.why) lines.push("", `Why: ${card.data.why}`);
      card.data.changes?.forEach((c) => lines.push(`- ${c}`));
      card.data.checks?.forEach((c) => lines.push(`[${c.status}] ${c.label}${c.detail ? ` — ${c.detail}` : ""}`));
      lines.push("", "Approve, send back with a comment, or ask for a careful review?");
      break;
    case "prototypes":
      card.data.variants.forEach((v, i) => lines.push(`${i + 1}. ${v.label}${v.recommended ? " (recommended)" : ""}${v.notes ? ` — ${v.notes}` : ""}`));
      lines.push("", card.data.multi ? "Which ones should I keep?" : "Which one should I go with?");
      break;
    case "plan":
      card.data.steps.forEach((s, i) => lines.push(`${i + 1}. ${s.title}${s.userTask ? " (you do this)" : ""}${s.optional ? " (optional)" : ""}`));
      lines.push("", "Approve and build, drop or change steps, or critique?");
      break;
    case "free":
      lines.push("", `Choices: ${card.data.actions.map((a) => a.label).join(" / ")}`);
      break;
  }
  return lines.join("\n");
}

export function summaryForAgent(card: Card, uiSupported: boolean): string {
  if (uiSupported) {
    return [
      `Showed the user an interactive ${card.kind} card "${card.data.title}" (card id ${card.cardId}).`,
      "End your turn now and wait. The user's answer arrives as their next message, starting with \"Card answer\".",
      "Do not repeat the card's questions in chat.",
      `To revise it later, call again with replaces: "${card.cardId}".`,
    ].join(" ");
  }
  return [
    "This client cannot show interactive cards. Ask the user these questions in plain text in your reply, then end your turn:",
    "",
    cardAsText(card),
  ].join("\n");
}

/** For browser mode: the card opened in T3 Code's side browser instead of inline. */
export function summaryForBrowser(card: Card, url: string, opened: boolean): string {
  return [
    opened
      ? `Opened an interactive ${card.kind} card "${card.data.title}" (card id ${card.cardId}) in the T3 Code browser beside this thread. If the user can't see it, give them this link: ${url}`
      : `Made an interactive ${card.kind} card "${card.data.title}" (card id ${card.cardId}), but could not open it in the T3 Code browser. Give the user this link in your reply: ${url}`,
    "End your turn now and wait. The user's answer arrives as their next message, starting with \"Card answer\".",
    "Do not repeat the card's questions in chat.",
    `To revise it later, call again with replaces: "${card.cardId}".`,
  ].join(" ");
}
