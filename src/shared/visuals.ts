// Visuals the card draws itself from a few lines of data: comparison bars, a
// line over a range, a comparison table, a flow diagram, a timeline, what-if
// sliders and colour/type swatches. The agent sends data, never markup or
// script, so cards stay small (a visual is ~1 KB), follow the host's theme,
// and are validated before they are shown. What-if values come from small
// arithmetic formulas, worked out by the evaluator below (no eval).
import { z } from "zod";

const num = z.number().finite();

const Bars = z.object({
  type: z.literal("bars"),
  metrics: z
    .array(
      z.object({
        label: z.string(),
        unit: z.string().optional(),
        better: z.enum(["higher", "lower"]).optional().describe("Which way is good, shown as a hint"),
      }),
    )
    .min(1)
    .max(6),
  series: z
    .array(z.object({ label: z.string(), values: z.array(num).describe("One value per metric, in order") }))
    .min(1)
    .max(8)
    .describe("Usually one per option, with the option's label"),
});

const Line = z.object({
  type: z.literal("line"),
  x: z.object({ label: z.string(), unit: z.string().optional(), min: num.optional(), max: num.optional() }),
  y: z.object({ label: z.string(), unit: z.string().optional() }),
  series: z
    .array(
      z.object({
        label: z.string(),
        points: z.array(z.tuple([num, num])).min(1).max(200).optional().describe("[x, y] pairs"),
        formula: z.string().max(300).optional().describe("y as a formula of x, e.g. '0.015 * x + 5'; needs x.min and x.max"),
      }),
    )
    .min(1)
    .max(8),
});

const Cell = z.union([z.enum(["yes", "no", "partial"]), z.string(), num]);
const Table = z.object({
  type: z.literal("table"),
  columns: z.array(z.string()).min(1).max(8).describe("Usually the option labels"),
  rows: z
    .array(
      z.object({
        label: z.string(),
        cells: z.array(Cell).describe("One per column; 'yes', 'no' and 'partial' show as marks"),
        better: z.enum(["higher", "lower"]).optional().describe("For a row of numbers: shade the best and worst"),
      }),
    )
    .min(1)
    .max(20),
});

const Diagram = z.object({
  type: z.literal("diagram"),
  direction: z.enum(["right", "down"]).optional(),
  nodes: z
    .array(z.object({ id: z.string(), label: z.string(), kind: z.enum(["box", "store", "person", "external"]).optional() }))
    .min(1)
    .max(16),
  edges: z.array(z.object({ from: z.string(), to: z.string(), label: z.string().optional() })).max(30),
});

const Timeline = z.object({
  type: z.literal("timeline"),
  unit: z.string().optional().describe("What the numbers count, e.g. 'week' or 'day'"),
  items: z
    .array(
      z.object({
        label: z.string(),
        start: num,
        end: num,
        group: z.string().optional().describe("Items with the same group share a colour"),
        milestone: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(20),
});

const WhatIf = z.object({
  type: z.literal("whatif"),
  inputs: z
    .array(
      z.object({
        id: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "Use a name like users or gb_stored"),
        label: z.string(),
        min: num,
        max: num,
        step: num.optional(),
        default: num.optional(),
        unit: z.string().optional(),
      }),
    )
    .min(1)
    .max(4),
  outputs: z
    .array(
      z.object({
        label: z.string().describe("Usually an option's label"),
        formula: z.string().max(300).describe("Arithmetic on the input ids: + - * / ^, ( ), min, max, round, ceil, floor, abs, sqrt, log"),
        unit: z.string().optional(),
        prefix: z.string().optional().describe("e.g. '$'"),
      }),
    )
    .min(1)
    .max(8),
  better: z.enum(["higher", "lower"]).optional().describe("Marks the best output as the sliders move"),
});

const Swatches = z.object({
  type: z.literal("swatches"),
  colors: z
    .array(z.object({ value: z.string().regex(/^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/), name: z.string().optional() }))
    .max(12)
    .optional(),
  fonts: z
    .array(
      z.object({
        family: z.string().describe("A CSS font stack; only fonts already on the machine show"),
        sample: z.string().optional(),
        size: num.optional(),
        weight: num.optional(),
        role: z.string().optional().describe("e.g. 'Heading' or 'Body'"),
      }),
    )
    .max(6)
    .optional(),
});

export const Visual = z
  .discriminatedUnion("type", [Bars, Line, Table, Diagram, Timeline, WhatIf, Swatches])
  .superRefine((v, ctx) => {
    const issue = visualProblem(v);
    if (issue) ctx.addIssue({ code: "custom", message: issue });
  })
  .describe(
    "A chart, table, diagram, timeline, what-if calculator or swatches the card draws from data. Prefer this to pictures for numbers and flows.",
  );
export type Visual = z.infer<typeof Visual>;

/** Checks that go beyond shapes: lengths that must match, ids that must exist, formulas that must parse. */
function visualProblem(v: Visual): string | null {
  switch (v.type) {
    case "bars": {
      const bad = v.series.find((s) => s.values.length !== v.metrics.length);
      return bad ? `bars: "${bad.label}" has ${bad.values.length} values for ${v.metrics.length} metrics` : null;
    }
    case "line":
      for (const s of v.series) {
        if (!s.points && !s.formula) return `line: "${s.label}" needs points or a formula`;
        if (s.formula) {
          if (v.x.min === undefined || v.x.max === undefined) return "line: a formula needs x.min and x.max";
          const err = formulaProblem(s.formula, ["x"]);
          if (err) return `line: "${s.label}": ${err}`;
        }
      }
      return null;
    case "table": {
      const bad = v.rows.find((r) => r.cells.length !== v.columns.length);
      return bad ? `table: row "${bad.label}" has ${bad.cells.length} cells for ${v.columns.length} columns` : null;
    }
    case "diagram": {
      const ids = new Set(v.nodes.map((n) => n.id));
      if (ids.size !== v.nodes.length) return "diagram: node ids must be unique";
      const bad = v.edges.find((e) => !ids.has(e.from) || !ids.has(e.to));
      return bad ? `diagram: edge ${bad.from} → ${bad.to} names a node that doesn't exist` : null;
    }
    case "timeline": {
      const bad = v.items.find((i) => i.end < i.start);
      return bad ? `timeline: "${bad.label}" ends before it starts` : null;
    }
    case "whatif": {
      const ids = v.inputs.map((i) => i.id);
      if (new Set(ids).size !== ids.length) return "whatif: input ids must be unique";
      for (const i of v.inputs) {
        if (i.max <= i.min) return `whatif: input "${i.id}" needs max above min`;
        if (i.default !== undefined && (i.default < i.min || i.default > i.max)) return `whatif: input "${i.id}" default is outside min..max`;
      }
      for (const o of v.outputs) {
        const err = formulaProblem(o.formula, ids);
        if (err) return `whatif: "${o.label}": ${err}`;
      }
      return null;
    }
    case "swatches":
      return !v.colors?.length && !v.fonts?.length ? "swatches: give colors or fonts" : null;
  }
}

// ---------- Formulas ----------
// A small recursive-descent parser for arithmetic. Grammar:
//   expr := term (('+' | '-') term)*      term := unary (('*' | '/') unary)*
//   unary := '-' unary | power            power := atom ('^' unary)?
// so -2^2 is -(2^2) and 2^-1 works, as in ordinary maths.
//   atom := number | name | name '(' expr (',' expr)* ')' | '(' expr ')'

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  min: Math.min,
  max: Math.max,
  round: (x, digits = 0) => Math.round(x * 10 ** digits) / 10 ** digits,
  ceil: Math.ceil,
  floor: Math.floor,
  abs: Math.abs,
  sqrt: Math.sqrt,
  log: Math.log10,
  ln: Math.log,
};

type Node =
  | { t: "num"; v: number }
  | { t: "var"; name: string }
  | { t: "neg"; a: Node }
  | { t: "bin"; op: string; a: Node; b: Node }
  | { t: "call"; fn: string; args: Node[] };

function tokenize(src: string): string[] {
  const tokens = src.match(/\s*(\d+(?:\.\d+)?(?:e[+-]?\d+)?|[A-Za-z_][A-Za-z0-9_]*|[-+*/^(),])/gy);
  const joined = (tokens ?? []).join("");
  if (joined.replace(/\s+/g, "") !== src.replace(/\s+/g, "")) throw new Error(`can't read "${src}"`);
  return (tokens ?? []).map((t) => t.trim());
}

function parse(src: string): Node {
  const tokens = tokenize(src);
  let i = 0;
  const peek = () => tokens[i];
  const take = (expected?: string) => {
    const t = tokens[i++];
    if (t === undefined || (expected && t !== expected)) throw new Error(`expected ${expected ?? "more"} in "${src}"`);
    return t;
  };
  const expr = (): Node => {
    let a = term();
    while (peek() === "+" || peek() === "-") a = { t: "bin", op: take(), a, b: term() };
    return a;
  };
  const term = (): Node => {
    let a = unary();
    while (peek() === "*" || peek() === "/") a = { t: "bin", op: take(), a, b: unary() };
    return a;
  };
  const unary = (): Node => (peek() === "-" ? (take(), { t: "neg", a: unary() }) : power());
  const power = (): Node => {
    const a = atom();
    return peek() === "^" ? (take(), { t: "bin", op: "^", a, b: unary() }) : a;
  };
  const atom = (): Node => {
    const t = take();
    if (t === "(") {
      const e = expr();
      take(")");
      return e;
    }
    if (/^\d/.test(t)) return { t: "num", v: Number(t) };
    if (/^[A-Za-z_]/.test(t)) {
      if (peek() !== "(") return { t: "var", name: t };
      if (!Object.hasOwn(FUNCTIONS, t)) throw new Error(`unknown function ${t}`);
      take("(");
      const args = [expr()];
      while (peek() === ",") {
        take();
        args.push(expr());
      }
      take(")");
      return { t: "call", fn: t, args };
    }
    throw new Error(`unexpected "${t}" in "${src}"`);
  };
  const tree = expr();
  if (i < tokens.length) throw new Error(`unexpected "${tokens[i]}" in "${src}"`);
  return tree;
}

function run(node: Node, vars: Record<string, number>): number {
  switch (node.t) {
    case "num":
      return node.v;
    case "var": {
      // Own keys only, so a name like "constructor" can't reach Object.prototype.
      const v = Object.hasOwn(vars, node.name) ? vars[node.name] : undefined;
      if (typeof v !== "number") throw new Error(`unknown name ${node.name}`);
      return v;
    }
    case "neg":
      return -run(node.a, vars);
    case "call":
      return FUNCTIONS[node.fn]!(...node.args.map((a) => run(a, vars)));
    case "bin": {
      const a = run(node.a, vars);
      const b = run(node.b, vars);
      return node.op === "+" ? a + b : node.op === "-" ? a - b : node.op === "*" ? a * b : node.op === "/" ? a / b : a ** b;
    }
  }
}

const cache = new Map<string, Node>();

/** Works out a formula with the given values; NaN when it can't. */
export function evaluate(formula: string, vars: Record<string, number>): number {
  try {
    let tree = cache.get(formula);
    if (!tree) {
      tree = parse(formula);
      if (cache.size > 500) cache.clear();
      cache.set(formula, tree);
    }
    return run(tree, vars);
  } catch {
    return Number.NaN;
  }
}

/** Why a formula can't be used with these names, or null. */
export function formulaProblem(formula: string, names: string[]): string | null {
  try {
    const tree = parse(formula);
    const unknown = new Set<string>();
    const walk = (n: Node): void => {
      if (n.t === "var" && !names.includes(n.name)) unknown.add(n.name);
      if (n.t === "neg") walk(n.a);
      if (n.t === "bin") (walk(n.a), walk(n.b));
      if (n.t === "call") n.args.forEach(walk);
    };
    walk(tree);
    return unknown.size ? `unknown name ${[...unknown].join(", ")} (inputs are ${names.join(", ")})` : null;
  } catch (error) {
    return (error as Error).message;
  }
}
