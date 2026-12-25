// Formats what the person chose on a card into the message that is posted to
// the thread as their next turn. Short, human-readable lines the agent can act on.
import type { Card } from "./cards.js";

/** `explain`: the person is not sure and wants the question explained more plainly. */
export type DecisionAnswer = Record<string, { selected: string[]; other: string; note: string; explain?: boolean }>;
export type FormAnswer = Record<string, string | number | boolean | string[] | undefined>;
export type ProofAnswer = { comment: string };
export type PrototypesAnswer = { selected: string[]; comments: Record<string, string> };
export type PlanAnswer = { dropped: string[]; careful: string[]; comments: Record<string, string> };
export type FreeAnswer = Record<string, string | string[]>;

export type Values =
  | { kind: "decision"; value: DecisionAnswer }
  | { kind: "form"; value: FormAnswer; explain?: string[] }
  | { kind: "proof"; value: ProofAnswer }
  | { kind: "prototypes"; value: PrototypesAnswer }
  | { kind: "plan"; value: PlanAnswer }
  | { kind: "free"; value: FreeAnswer };

export type Submission = {
  /** The button pressed: e.g. "submit", "approve", "send_back", "careful", "critique", "decline", or a free card's action id. */
  action: string;
  actionLabel: string;
  values?: Values;
  /** "Anything to add?" — or the reason when declining. */
  note: string;
};

/** What the agent reads for a question the person did not understand. */
export const EXPLAIN_TEXT = "not sure, explain this question more plainly";

const quote = (text: string) => `"${text.replace(/\s+/g, " ").trim()}"`;
const indentNote = (text: string) => text.trim().split("\n").join("\n  ");

export function formatAnswer(card: Card, submission: Submission): string {
  const verb = submission.action === "submit" ? "" : `: ${submission.actionLabel}`;
  const lines: string[] = [`Card answer — ${quote(card.data.title)}${verb}`];

  if (submission.action === "decline") {
    lines.push(submission.note.trim() ? `Reason: ${indentNote(submission.note)}` : "No reason given.");
    return withFooter(lines, card, submission);
  }

  const values = submission.values;
  if (values?.kind === "decision" && card.kind === "decision") {
    card.data.questions.forEach((q, i) => {
      const a = values.value[q.id ?? `q${i + 1}`];
      const picks = (a?.selected ?? []).map((label) => {
        const option = q.options.find((o) => o.label === label);
        return option?.recommended ? `${label} (recommended)` : label;
      });
      if (a?.other.trim()) picks.push(`something else: ${quote(a.other)}`);
      const prefix = card.data.questions.length > 1 ? `${i + 1}. ${q.prompt} → ` : `${q.prompt} → `;
      // A question to explain is not answered yet: anything picked is only a leaning.
      const shown = a?.explain
        ? `${EXPLAIN_TEXT}${picks.length ? ` (leaning: ${picks.join("; ")})` : ""}`
        : picks.length
          ? picks.join("; ")
          : "(skipped)";
      lines.push(`${prefix}${shown}`);
      if (a?.note.trim()) lines.push(`  Note: ${indentNote(a.note)}`);
    });
  }

  if (values?.kind === "form" && card.kind === "form") {
    for (const f of card.data.fields) {
      const v = values.value[f.id];
      if (values.explain?.includes(f.id)) {
        lines.push(`- ${f.label}: ${EXPLAIN_TEXT}`);
        continue;
      }
      const shown =
        v === undefined || (typeof v === "string" && v.trim() === "") || (Array.isArray(v) && v.length === 0)
          ? "(blank)"
          : Array.isArray(v)
            ? v.join(", ")
            : typeof v === "boolean"
              ? v
                ? "yes"
                : "no"
              : `${v}${f.unit && typeof v === "number" ? ` ${f.unit}` : ""}`;
      lines.push(`- ${f.label}: ${shown}`);
    }
  }

  if (values?.kind === "proof" && values.value.comment.trim()) {
    lines.push(`Comment: ${indentNote(values.value.comment)}`);
  }

  if (values?.kind === "prototypes" && card.kind === "prototypes") {
    const picks = values.value.selected.map((label) => {
      const v = card.data.variants.find((x) => x.label === label);
      return v?.recommended ? `${label} (recommended)` : label;
    });
    lines.push(`Picked: ${picks.length ? picks.join(", ") : "none"}`);
    for (const [label, comment] of Object.entries(values.value.comments)) {
      if (comment.trim()) lines.push(`- On ${label}: ${indentNote(comment)}`);
    }
  }

  if (values?.kind === "plan" && card.kind === "plan") {
    const title = (id: string) => card.data.steps.find((s) => s.id === id)?.title ?? id;
    if (values.value.dropped.length) lines.push(`Drop: ${values.value.dropped.map(title).join("; ")}`);
    if (values.value.careful.length) lines.push(`Review carefully: ${values.value.careful.map(title).join("; ")}`);
    for (const step of card.data.steps) {
      const comment = values.value.comments[step.id];
      if (comment?.trim()) lines.push(`- On "${step.title}": ${indentNote(comment)}`);
    }
    if (!values.value.dropped.length && !values.value.careful.length) lines.push("All steps kept as planned.");
  }

  if (values?.kind === "free") {
    for (const [name, v] of Object.entries(values.value)) {
      const shown = Array.isArray(v) ? v.join(", ") : v;
      if (shown.trim()) lines.push(`- ${name}: ${shown}`);
    }
  }

  if (submission.note.trim()) lines.push(`Note: ${indentNote(submission.note)}`);
  return withFooter(lines, card, submission);
}

function withFooter(lines: string[], card: Card, submission: Submission): string {
  lines.push("", `(vikalpa card ${card.cardId}, action ${submission.action})`);
  return lines.join("\n");
}
