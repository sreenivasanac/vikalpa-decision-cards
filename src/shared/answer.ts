// Formats what the person chose on a card into the message that is posted to
// the thread as their next turn. Short, human-readable lines the agent can act on.
import type { Card, ResolvedDecision } from "./cards.js";
import type { Visual } from "./visuals.js";

/**
 * One question's answer. `explain`: the person is not sure and wants the question explained.
 * The other fields belong to answer kinds: `order` (rank, pairs), `ratings` (rate),
 * `shares` (budget), `point` (point), `pairs` (each pair's winner), `inputs` (what-if slider values).
 */
export type QuestionAnswer = {
  selected: string[];
  other: string;
  note: string;
  explain?: boolean;
  order?: string[];
  ratings?: Record<string, number>;
  shares?: Record<string, number>;
  point?: { x: number; y: number };
  pairs?: { a: string; b: string; winner: string }[];
  inputs?: Record<string, number>;
};
export type DecisionAnswer = Record<string, QuestionAnswer>;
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
      const picks = a ? answerParts(q, a) : [];
      if (a?.other.trim()) picks.push(`something else: ${quote(a.other)}`);
      const prefix = card.data.questions.length > 1 ? `${i + 1}. ${q.prompt} → ` : `${q.prompt} → `;
      // A question to explain is not answered yet: anything picked is only a leaning.
      const shown = a?.explain
        ? `${EXPLAIN_TEXT}${picks.length ? ` (leaning: ${picks.join("; ")})` : ""}`
        : picks.length
          ? picks.join("; ")
          : "(skipped)";
      lines.push(`${prefix}${shown}`);
      const inputs = a?.inputs && q.visual?.type === "whatif" ? whatIfLine(q.visual, a.inputs) : "";
      if (inputs) lines.push(`  ${inputs}`);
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

type Q = ResolvedDecision["questions"][number];

/** A value from a map keyed by option label, ignoring inherited keys ("constructor", "__proto__"). */
export function own<T>(map: Record<string, T> | undefined, key: string): T | undefined {
  return map && Object.hasOwn(map, key) ? map[key] : undefined;
}

/** A copy of a label-keyed map with one key set (or removed when value is undefined), as plain data. */
export function withKey<T>(map: Record<string, T>, key: string, value: T | undefined): Record<string, T> {
  const entries = Object.entries(map).filter(([k]) => k !== key);
  if (value !== undefined) entries.push([key, value]);
  return Object.fromEntries(entries);
}
// Whole numbers as they are; small values keep their significant digits so 0.001 never reads as 0.
const fmt = (n: number) =>
  Number.isInteger(n)
    ? n.toLocaleString("en-US")
    : Math.abs(n) < 1
      ? n.toLocaleString("en-US", { maximumSignificantDigits: 3 })
      : n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const marked = (q: Q, label: string) => (q.options.find((o) => o.label === label)?.recommended ? `${label} (recommended)` : label);

/** The answer to one question in words, by its answer kind. */
function answerParts(q: Q, a: QuestionAnswer): string[] {
  switch (q.answer ?? "pick") {
    case "rank":
      return a.order?.length ? [`ranked ${a.order.map((l, i) => `${i + 1}. ${marked(q, l)}`).join(", ")}`] : [];
    case "pairs": {
      if (!a.pairs?.length) return [];
      const order = a.order ?? [];
      return [`preferred order after ${a.pairs.length} pairs: ${order.map((l, i) => `${i + 1}. ${marked(q, l)}`).join(", ")}`];
    }
    case "rate": {
      const scale = q.scale ?? 5;
      const rated = q.options.filter((o) => typeof own(a.ratings, o.label) === "number");
      return rated.length ? [rated.map((o) => `${marked(q, o.label)} ${own(a.ratings, o.label)}/${scale}`).join(", ")] : [];
    }
    case "budget": {
      const total = q.budget?.total ?? 100;
      const unit = q.budget?.unit ?? "points";
      const share = (label: string) => {
        const v = own(a.shares, label);
        return typeof v === "number" ? v : 0;
      };
      const given = q.options.filter((o) => share(o.label) > 0);
      return given.length ? [`${given.map((o) => `${marked(q, o.label)} ${fmt(share(o.label))}`).join(", ")} (of ${fmt(total)} ${unit})`] : [];
    }
    case "point": {
      if (!a.point || !q.tradeoff) return [];
      const near = nearestOption(q, a.point);
      return [`point at ${q.tradeoff.x} ${a.point.x.toFixed(1)}/10, ${q.tradeoff.y} ${a.point.y.toFixed(1)}/10${near ? ` (nearest: ${marked(q, near)})` : ""}`];
    }
    default:
      return a.selected.map((label) => marked(q, label));
  }
}

/** The option on the trade-off chart closest to a picked point. */
export function nearestOption(q: Q, p: { x: number; y: number }): string | undefined {
  let best: { label: string; d: number } | undefined;
  for (const o of q.options) {
    if (o.x === undefined || o.y === undefined) continue;
    const d = (o.x - p.x) ** 2 + (o.y - p.y) ** 2;
    if (!best || d < best.d) best = { label: o.label, d };
  }
  return best?.label;
}

/** "At users 12,000, storage 50 GB": where the person left the what-if sliders. */
function whatIfLine(v: Extract<Visual, { type: "whatif" }>, inputs: Record<string, number>): string {
  const parts = v.inputs.map((i) => `${i.label} ${fmt(inputs[i.id] ?? i.default ?? i.min)}${i.unit ? ` ${i.unit}` : ""}`);
  return parts.length ? `At: ${parts.join(", ")}` : "";
}
