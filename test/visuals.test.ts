// Visuals and answer kinds: the formula evaluator, schema checks on visual
// data, how each answer kind reads to the agent, and the text fallbacks.
import { describe, expect, it } from "vitest";
import { formatAnswer, type QuestionAnswer } from "../src/shared/answer.js";
import { DecisionInput, type Card } from "../src/shared/cards.js";
import { answerHowTo, visualAsText } from "../src/shared/visualText.js";
import { evaluate, formulaProblem, Visual } from "../src/shared/visuals.js";
import { cardAsText } from "../src/server/describe.js";
import { toInbox } from "../src/server/inbox.js";

describe("formula evaluator", () => {
  it("follows precedence, powers and functions", () => {
    expect(evaluate("1 + 2 * 3", {})).toBe(7);
    expect(evaluate("(1 + 2) * 3", {})).toBe(9);
    expect(evaluate("2 ^ 3 ^ 2", {})).toBe(512);
    expect(evaluate("-2 ^ 2", {})).toBe(-4);
    expect(evaluate("max(5, users / 1000) * 0.015", { users: 12000 })).toBeCloseTo(0.18);
    expect(evaluate("round(sqrt(x))", { x: 10 })).toBe(3);
  });
  it("gives NaN for bad input instead of throwing", () => {
    expect(evaluate("1 +", {})).toBeNaN();
    expect(evaluate("y * 2", { x: 1 })).toBeNaN();
    expect(evaluate("alert(1)", {})).toBeNaN();
    expect(evaluate("constructor", {})).toBeNaN();
  });
  it("names the problem in a formula", () => {
    expect(formulaProblem("users * 2", ["users"])).toBeNull();
    expect(formulaProblem("seats * 2", ["users"])).toMatch(/seats/);
    expect(formulaProblem("2 +* 3", [])).toBeTruthy();
  });
});

describe("visual validation", () => {
  it("accepts each visual type", () => {
    const samples = [
      { type: "bars", metrics: [{ label: "Cost" }], series: [{ label: "A", values: [1] }] },
      { type: "line", x: { label: "Users", min: 0, max: 10 }, y: { label: "$" }, series: [{ label: "A", formula: "x * 2" }] },
      { type: "table", columns: ["A", "B"], rows: [{ label: "Fast", cells: ["yes", "partial"] }] },
      { type: "diagram", nodes: [{ id: "a", label: "App" }, { id: "b", label: "DB" }], edges: [{ from: "a", to: "b" }] },
      { type: "timeline", items: [{ label: "Build", start: 0, end: 2 }] },
      { type: "whatif", inputs: [{ id: "users", label: "Users", min: 0, max: 10 }], outputs: [{ label: "A", formula: "users * 2" }] },
      { type: "swatches", colors: [{ value: "#257de0" }] },
    ];
    for (const s of samples) expect(Visual.safeParse(s).success, s.type).toBe(true);
  });
  it("refuses data that would draw wrong", () => {
    const bad = [
      { type: "bars", metrics: [{ label: "Cost" }, { label: "Speed" }], series: [{ label: "A", values: [1] }] },
      { type: "table", columns: ["A", "B"], rows: [{ label: "Fast", cells: ["yes"] }] },
      { type: "diagram", nodes: [{ id: "a", label: "App" }], edges: [{ from: "a", to: "missing" }] },
      { type: "whatif", inputs: [{ id: "users", label: "Users", min: 0, max: 10 }], outputs: [{ label: "A", formula: "seats * 2" }] },
      { type: "line", x: { label: "Users" }, y: { label: "$" }, series: [{ label: "A", formula: "x * 2" }] },
    ];
    for (const s of bad) expect(Visual.safeParse(s).success, s.type).toBe(false);
  });
  it("checks that an answer kind fits its question", () => {
    const q = { prompt: "Where?", options: [{ label: "R2" }, { label: "S3" }] };
    expect(DecisionInput.safeParse({ title: "t", questions: [{ ...q, answer: "point" }] }).success).toBe(false);
    expect(DecisionInput.safeParse({ title: "t", questions: [{ ...q, answer: "rank" }] }).success).toBe(true);
    expect(DecisionInput.safeParse({ title: "t", questions: [{ ...q, options: [{ label: "R2" }], answer: "rank" }] }).success).toBe(false);
  });
});

describe("answer kinds in words", () => {
  const card = (question: object): Card => ({
    cardId: "c1",
    createdAt: "",
    kind: "decision",
    data: { title: "Storage", questions: [{ id: "q1", prompt: "Where?", options: [{ label: "R2", recommended: true, x: 2, y: 8 }, { label: "S3", x: 8, y: 3 }], ...question }] },
  } as Card);
  const say = (question: object, a: Partial<QuestionAnswer>) =>
    formatAnswer(card(question), {
      action: "submit",
      actionLabel: "Send answer",
      values: { kind: "decision", value: { q1: { selected: [], other: "", note: "", ...a } } },
      note: "",
    });

  it("reads rank, pairs, rate, budget and point", () => {
    expect(say({ answer: "rank" }, { order: ["S3", "R2"] })).toContain("Where? → ranked 1. S3, 2. R2 (recommended)");
    expect(say({ answer: "pairs" }, { order: ["R2", "S3"], pairs: [{ a: "R2", b: "S3", winner: "R2" }] })).toContain(
      "preferred order after 1 pairs: 1. R2 (recommended), 2. S3",
    );
    expect(say({ answer: "rate", scale: 10 }, { ratings: { R2: 9, S3: 4 } })).toContain("R2 (recommended) 9/10, S3 4/10");
    expect(say({ answer: "budget", budget: { total: 40, unit: "hours" } }, { shares: { R2: 30, S3: 10 } })).toContain(
      "R2 (recommended) 30, S3 10 (of 40 hours)",
    );
    expect(say({ answer: "point", tradeoff: { x: "Cost", y: "Ease" } }, { point: { x: 3, y: 7 } })).toContain(
      "point at Cost 3.0/10, Ease 7.0/10 (nearest: R2 (recommended))",
    );
  });
  it("adds where the what-if sliders were left", () => {
    const visual = { type: "whatif", inputs: [{ id: "users", label: "Users", min: 0, max: 50000, unit: "users" }], outputs: [{ label: "R2", formula: "users * 0.001" }] };
    expect(say({ visual }, { selected: ["R2"], inputs: { users: 12000 } })).toContain("  At: Users 12,000 users");
  });
  it("marks an unanswered rank as skipped", () => {
    expect(say({ answer: "rank" }, {})).toContain("Where? → (skipped)");
  });
});

describe("text fallbacks", () => {
  it("turns each visual into lines with its numbers", () => {
    expect(visualAsText({ type: "bars", metrics: [{ label: "Cost", unit: "$/mo", better: "lower" }], series: [{ label: "R2", values: [5] }, { label: "S3", values: [23] }] })).toEqual([
      "Cost ($/mo, lower is better): R2 5, S3 23",
    ]);
    expect(visualAsText({ type: "diagram", nodes: [{ id: "a", label: "App" }, { id: "b", label: "Bucket" }, { id: "c", label: "CDN" }], edges: [{ from: "a", to: "b", label: "upload" }] })).toEqual([
      "App → Bucket (upload)",
      "Also: CDN",
    ]);
    const whatif = visualAsText({
      type: "whatif",
      inputs: [{ id: "gb", label: "Storage", min: 0, max: 1000, default: 100, unit: "GB" }],
      outputs: [{ label: "R2", formula: "gb * 0.015", prefix: "$" }],
    });
    expect(whatif[1]).toBe("R2: $1.5, from gb * 0.015");
    expect(visualAsText({ type: "line", x: { label: "Users", min: 0, max: 100 }, y: { label: "Cost", unit: "$" }, series: [{ label: "R2", formula: "x * 2" }] })).toEqual([
      "R2: Cost 0 $ at 0 to 200 $ at 100",
    ]);
  });
  it("says how to answer a non-pick question", () => {
    const q = { prompt: "p", options: [{ label: "A" }, { label: "B" }] };
    expect(answerHowTo({ ...q, answer: "budget", budget: { total: 40, unit: "hours" } })).toBe("Share 40 hours between these.");
    expect(answerHowTo({ ...q, answer: "rate" })).toBe("Rate each from 1 to 5.");
    expect(answerHowTo(q)).toBeNull();
  });
  it("puts visuals and answer instructions in the chat text and the Inbox copy", async () => {
    const data = {
      title: "Storage",
      questions: [
        {
          prompt: "Rank these",
          answer: "rank" as const,
          visual: { type: "table" as const, columns: ["R2", "S3"], rows: [{ label: "Egress fees", cells: ["no", "yes"] as ["no", "yes"] }] },
          options: [{ label: "R2" }, { label: "S3" }],
        },
      ],
    };
    const text = cardAsText({ cardId: "c1", createdAt: "", kind: "decision", data } as Card);
    expect(text).toContain("1. Rank these Put these in order, best first.");
    expect(text).toContain("   Egress fees: no | yes");
    expect(text).not.toContain("or something else");
    const inbox = await toInbox("decision", data);
    expect(inbox.body).toContain(":::question-text\nRank these\n\nPut these in order, best first.");
    expect(inbox.body).toContain("Egress fees: no | yes");
    expect(inbox.body).toContain("- R2");
    expect(inbox.body).not.toContain("- [ ] R2");
  });
});

describe("review fixes", () => {
  it("refuses duplicate ids, out-of-range defaults, empty points and bad hex", () => {
    const bad = [
      { type: "diagram", nodes: [{ id: "a", label: "A" }, { id: "a", label: "B" }], edges: [] },
      { type: "whatif", inputs: [{ id: "u", label: "U", min: 0, max: 1 }, { id: "u", label: "V", min: 0, max: 1 }], outputs: [{ label: "A", formula: "u" }] },
      { type: "whatif", inputs: [{ id: "u", label: "U", min: 0, max: 10, default: 20 }], outputs: [{ label: "A", formula: "u" }] },
      { type: "line", x: { label: "x" }, y: { label: "y" }, series: [{ label: "A", points: [] }] },
      { type: "swatches", colors: [{ value: "#12345" }] },
    ];
    for (const s of bad) expect(Visual.safeParse(s).success, JSON.stringify(s)).toBe(false);
    expect(Visual.safeParse({ type: "swatches", colors: [{ value: "#1234" }, { value: "#11223344" }] }).success).toBe(true);
  });
  it("keeps small values and ignores inherited keys in answers", () => {
    const card = {
      cardId: "c1",
      createdAt: "",
      kind: "decision",
      data: { title: "T", questions: [{ id: "q1", prompt: "P", answer: "budget", budget: { total: 0.01 }, options: [{ label: "constructor" }, { label: "B" }] }] },
    } as Card;
    const text = formatAnswer(card, {
      action: "submit",
      actionLabel: "Send",
      values: { kind: "decision", value: { q1: { selected: [], other: "", note: "", shares: { B: 0.01 } } } },
      note: "",
    });
    expect(text).toContain("P → B 0.01 (of 0.01 points)");
    expect(visualAsText({ type: "bars", metrics: [{ label: "Cost" }], series: [{ label: "A", values: [0.0001] }] })).toEqual(["Cost: A 0.0001"]);
  });
});
