// Text versions of visuals and answer kinds, for places that cannot draw the
// card: the chat fallback for clients without MCP Apps and Plannotator Inbox
// copies. Each visual becomes a few short lines that carry the same numbers.
import type { z } from "zod";
import type { Question } from "./cards.js";
import { evaluate, type Visual } from "./visuals.js";

type V = z.infer<typeof Visual>;
type Q = z.infer<typeof Question>;

const n = (x: number) =>
  !Number.isFinite(x)
    ? "?"
    : Math.abs(x) >= 1000
      ? Math.round(x).toLocaleString("en-US")
      : x.toLocaleString("en-US", { maximumSignificantDigits: 4 });
const u = (unit?: string) => (unit ? ` ${unit}` : "");

/** A visual as plain lines, without leading indentation. */
export function visualAsText(v: V): string[] {
  switch (v.type) {
    case "bars":
      return v.metrics.map((m, i) => {
        const hint = m.better ? `, ${m.better} is better` : "";
        const values = v.series.map((s) => `${s.label} ${n(s.values[i] ?? 0)}`).join(", ");
        return `${m.label}${m.unit ? ` (${m.unit}${hint})` : hint ? ` (${hint.slice(2)})` : ""}: ${values}`;
      });
    case "line": {
      const lo = v.x.min;
      const hi = v.x.max;
      return v.series.map((s) => {
        let a: [number, number] | undefined;
        let b: [number, number] | undefined;
        if (s.points?.length) {
          const pts = [...s.points].sort((p, q) => p[0] - q[0]);
          a = pts[0];
          b = pts[pts.length - 1];
        } else if (s.formula && lo !== undefined && hi !== undefined) {
          a = [lo, evaluate(s.formula, { x: lo })];
          b = [hi, evaluate(s.formula, { x: hi })];
        }
        const ends = a && b ? `${n(a[1])}${u(v.y.unit)} at ${n(a[0])} to ${n(b[1])}${u(v.y.unit)} at ${n(b[0])}${u(v.x.unit)}` : "";
        return `${s.label}: ${v.y.label} ${ends}`.trim();
      });
    }
    case "table": {
      const cell = (c: string | number) => (c === "partial" ? "partly" : String(typeof c === "number" ? n(c) : c));
      return [
        `Compared: ${v.columns.join(" | ")}`,
        ...v.rows.map((r) => `${r.label}: ${r.cells.map(cell).join(" | ")}`),
      ];
    }
    case "diagram": {
      const name = (id: string) => v.nodes.find((x) => x.id === id)?.label ?? id;
      const lines = v.edges.map((e) => `${name(e.from)} → ${name(e.to)}${e.label ? ` (${e.label})` : ""}`);
      const linked = new Set(v.edges.flatMap((e) => [e.from, e.to]));
      const alone = v.nodes.filter((x) => !linked.has(x.id)).map((x) => x.label);
      if (alone.length) lines.push(`Also: ${alone.join(", ")}`);
      return lines;
    }
    case "timeline":
      return v.items.map((i) =>
        i.milestone
          ? `${i.label}: at ${n(i.start)}${u(v.unit)}`
          : `${i.label}: ${n(i.start)} to ${n(i.end)}${u(v.unit)}${i.group ? ` (${i.group})` : ""}`,
      );
    case "whatif": {
      const vars = Object.fromEntries(v.inputs.map((i) => [i.id, i.default ?? i.min]));
      return [
        `With ${v.inputs.map((i) => `${i.label} ${n(vars[i.id]!)}${u(i.unit)} (range ${n(i.min)} to ${n(i.max)})`).join(", ")}:`,
        ...v.outputs.map((o) => `${o.label}: ${o.prefix ?? ""}${n(evaluate(o.formula, vars))}${u(o.unit)}, from ${o.formula}`),
      ];
    }
    case "swatches":
      return [
        ...(v.colors?.length ? [`Colours: ${v.colors.map((c) => (c.name ? `${c.name} ${c.value}` : c.value)).join(", ")}`] : []),
        ...(v.fonts ?? []).map((f) => `${f.role ? `${f.role}: ` : "Font: "}${f.family}${f.size ? ` ${f.size}px` : ""}${f.weight ? ` weight ${f.weight}` : ""}`),
      ];
  }
}

/** How to answer a question that is not a plain pick, in words; null for pick. */
export function answerHowTo(q: Q): string | null {
  switch (q.answer ?? "pick") {
    case "pick":
      return null;
    case "rank":
    case "pairs":
      return "Put these in order, best first.";
    case "rate":
      return `Rate each from 1 to ${q.scale ?? 5}.`;
    case "budget":
      return `Share ${n(q.budget?.total ?? 100)} ${q.budget?.unit ?? "points"} between these.`;
    case "point":
      return q.tradeoff
        ? `Say where you want to sit: ${q.tradeoff.x} and ${q.tradeoff.y}, each 0 to 10.`
        : "Say where you want to sit on the chart.";
  }
}
