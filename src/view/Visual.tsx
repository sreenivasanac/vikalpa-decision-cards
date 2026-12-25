// Draws a card visual from its data: comparison bars, a line over a range, a
// comparison table, a flow diagram, a timeline, what-if sliders or swatches.
// Plain SVG and HTML in the host's theme; series colours come from
// --v-series-N in a fixed order, and follow the option (the same option has the
// same colour in every visual of a card). Values are always printed as text
// too, so colour never carries meaning alone.
import { useMemo, useState } from "react";
import { evaluate, type Visual as VisualData } from "../shared/visuals.js";

/** Colour slot for a series: the option's position when the label is an option's, else its own position. */
export type ColorOf = (label: string, fallbackIndex: number) => number;
const series = (i: number) => `var(--v-series-${(i % 8) + 1})`;

const fmt = (n: number) =>
  Number.isFinite(n) ? (Math.abs(n) >= 1000 || Number.isInteger(n) ? Math.round(n).toLocaleString() : Math.abs(n) < 1
        ? n.toLocaleString(undefined, { maximumSignificantDigits: 3 })
        : n.toLocaleString(undefined, { maximumFractionDigits: 2 })) : "–";

export function Visual(props: { visual: VisualData; colorOf?: ColorOf; onInputs?: (values: Record<string, number>) => void }) {
  const colorOf: ColorOf = props.colorOf ?? ((_, i) => i);
  const v = props.visual;
  switch (v.type) {
    case "bars":
      return <Bars v={v} colorOf={colorOf} />;
    case "line":
      return <Line v={v} colorOf={colorOf} />;
    case "table":
      return <Table v={v} />;
    case "diagram":
      return <Diagram v={v} />;
    case "timeline":
      return <Timeline v={v} />;
    case "whatif":
      return <WhatIf v={v} colorOf={colorOf} onInputs={props.onInputs} />;
    case "swatches":
      return <Swatches v={v} />;
  }
}

type Of<T extends VisualData["type"]> = Extract<VisualData, { type: T }>;

/** One small bar chart per metric, each on its own scale: metrics in different units never share an axis. */
function Bars({ v, colorOf }: { v: Of<"bars">; colorOf: ColorOf }) {
  return (
    <div className="viz viz-bars">
      {v.metrics.map((m, mi) => {
        const values = v.series.map((s) => s.values[mi] ?? 0);
        const max = Math.max(...values.map(Math.abs), 1e-9);
        const best = m.better ? (m.better === "higher" ? Math.max(...values) : Math.min(...values)) : undefined;
        return (
          <figure key={m.label} className="viz-metric">
            <figcaption>
              {m.label}
              {m.unit ? <span className="muted"> ({m.unit})</span> : null}
              {m.better ? <span className="muted"> · {m.better} is better</span> : null}
            </figcaption>
            {v.series.map((s, si) => {
              const value = s.values[mi] ?? 0;
              return (
                <div key={s.label} className="viz-bar-row" title={`${s.label}: ${fmt(value)}${m.unit ? ` ${m.unit}` : ""}`}>
                  <span className="viz-bar-label">{s.label}</span>
                  <span className="viz-bar-track">
                    <span
                      className="viz-bar"
                      style={{ width: `${Math.max(1.5, (Math.abs(value) / max) * 100)}%`, background: series(colorOf(s.label, si)) }}
                    />
                  </span>
                  <span className="viz-bar-value">
                    {fmt(value)}
                    {best !== undefined && value === best ? <span className="viz-best"> best</span> : null}
                  </span>
                </div>
              );
            })}
          </figure>
        );
      })}
    </div>
  );
}

/** Ticks at round numbers across [min, max]. */
function ticks(min: number, max: number, count = 4): number[] {
  if (max <= min) return [min];
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  // Index loop with a cap: adding a tiny step to a huge number can stop advancing.
  const start = Math.ceil(min / step) * step;
  const out: number[] = [];
  for (let k = 0; k <= count * 3; k++) {
    const t = start + k * step;
    if (t > max + step * 1e-6) break;
    if (out.length && t <= out[out.length - 1]!) break;
    out.push(t);
  }
  return out.length ? out : [min];
}

function Line({ v, colorOf }: { v: Of<"line">; colorOf: ColorOf }) {
  const W = 520;
  const H = 240;
  const pad = { l: 48, r: 96, t: 26, b: 34 };
  const lines = useMemo(
    () =>
      v.series.map((s) => {
        if (s.points) return { label: s.label, pts: [...s.points].sort((a, b) => a[0] - b[0]) };
        const lo = v.x.min!;
        const hi = v.x.max!;
        const pts: [number, number][] = [];
        for (let k = 0; k <= 48; k++) {
          const x = lo + ((hi - lo) * k) / 48;
          pts.push([x, evaluate(s.formula!, { x })]);
        }
        return { label: s.label, pts: pts.filter((p) => Number.isFinite(p[1])) };
      }),
    [v],
  );
  const all = lines.flatMap((l) => l.pts);
  const xMin = v.x.min ?? Math.min(...all.map((p) => p[0]));
  const xMax = v.x.max ?? Math.max(...all.map((p) => p[0]));
  const yMin = Math.min(0, ...all.map((p) => p[1]));
  const yMax = Math.max(...all.map((p) => p[1]), yMin + 1e-9);
  const sx = (x: number) => pad.l + ((x - xMin) / (xMax - xMin || 1)) * (W - pad.l - pad.r);
  const sy = (y: number) => H - pad.b - ((y - yMin) / (yMax - yMin || 1)) * (H - pad.t - pad.b);
  // End labels, nudged apart so they don't overlap.
  const ends = lines
    .map((l, i) => ({ label: l.label, i, y: l.pts.length ? sy(l.pts[l.pts.length - 1]![1]) : 0 }))
    .sort((a, b) => a.y - b.y);
  for (let k = 1; k < ends.length; k++) ends[k]!.y = Math.max(ends[k]!.y, ends[k - 1]!.y + 14);
  return (
    <div className="viz">
      <svg className="viz-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${v.y.label} against ${v.x.label}`}>
        {ticks(yMin, yMax).map((t, k) => (
          <g key={`y${k}`}>
            <line className="viz-grid" x1={pad.l} x2={W - pad.r} y1={sy(t)} y2={sy(t)} />
            <text className="viz-tick" x={pad.l - 6} y={sy(t) + 4} textAnchor="end">
              {fmt(t)}
            </text>
          </g>
        ))}
        {ticks(xMin, xMax, 5).map((t, k) => (
          <text key={`x${k}`} className="viz-tick" x={sx(t)} y={H - pad.b + 16} textAnchor="middle">
            {fmt(t)}
          </text>
        ))}
        <line className="viz-axis" x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} />
        <text className="viz-axis-label" x={W - pad.r} y={H - 4} textAnchor="end">
          {v.x.label}
          {v.x.unit ? ` (${v.x.unit})` : ""} →
        </text>
        <text className="viz-axis-label" x={4} y={12}>
          {v.y.label}
          {v.y.unit ? ` (${v.y.unit})` : ""}
        </text>
        {lines.map((l, i) => (
          <polyline
            key={l.label}
            className="viz-line"
            points={l.pts.map((p) => `${sx(p[0])},${sy(p[1])}`).join(" ")}
            style={{ stroke: series(colorOf(l.label, i)) }}
          >
            <title>{`${l.label}: ${l.pts.map((p) => `${fmt(p[0])} → ${fmt(p[1])}`).filter((_, k, a) => k % Math.ceil(a.length / 6) === 0).join(", ")}`}</title>
          </polyline>
        ))}
        {ends.map((e) => (
          <g key={e.label}>
            <circle cx={W - pad.r + 6} cy={e.y - 4} r={4} style={{ fill: series(colorOf(e.label, e.i)) }} />
            <text className="viz-end" x={W - pad.r + 14} y={e.y}>
              {e.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

function Table({ v }: { v: Of<"table"> }) {
  const MARK = { yes: ["✓", "Yes", "is-yes"], no: ["✗", "No", "is-no"], partial: ["~", "Partly", "is-partial"] } as const;
  return (
    <div className="viz viz-table-wrap">
      <table className="viz-table">
        <thead>
          <tr>
            <th />
            {v.columns.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {v.rows.map((r) => {
            const nums = r.cells.filter((c): c is number => typeof c === "number");
            const best = r.better && nums.length > 1 ? (r.better === "higher" ? Math.max(...nums) : Math.min(...nums)) : undefined;
            const worst = r.better && nums.length > 1 ? (r.better === "higher" ? Math.min(...nums) : Math.max(...nums)) : undefined;
            return (
              <tr key={r.label}>
                <th scope="row">{r.label}</th>
                {r.cells.map((c, ci) => {
                  if (c === "yes" || c === "no" || c === "partial") {
                    const [sym, word, cls] = MARK[c];
                    return (
                      <td key={ci} className={`viz-cell ${cls}`}>
                        <span aria-hidden="true">{sym}</span>
                        <span className="sr-only">{word}</span>
                      </td>
                    );
                  }
                  const cls = typeof c === "number" ? (c === best ? " is-yes" : c === worst ? " is-no" : "") : "";
                  return (
                    <td key={ci} className={`viz-cell${cls}`}>
                      {typeof c === "number" ? fmt(c) : c}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Boxes and arrows in layers: each node sits one layer after its furthest upstream node. */
function Diagram({ v }: { v: Of<"diagram"> }) {
  const down = v.direction === "down";
  const layout = useMemo(() => {
    const layer = new Map(v.nodes.map((n) => [n.id, 0]));
    // Longest path from the sources; a cycle stops growing after one pass per node.
    for (let pass = 0; pass < v.nodes.length; pass++) {
      let changed = false;
      for (const e of v.edges) {
        const next = (layer.get(e.from) ?? 0) + 1;
        if (e.from !== e.to && next > (layer.get(e.to) ?? 0) && next < v.nodes.length) {
          layer.set(e.to, next);
          changed = true;
        }
      }
      if (!changed) break;
    }
    const layers: string[][] = [];
    for (const n of v.nodes) (layers[layer.get(n.id)!] ??= []).push(n.id);
    const NW = 132;
    const NH = 40;
    const GAP_MAIN = 56;
    const GAP_CROSS = 18;
    const pos = new Map<string, { x: number; y: number }>();
    // Array.from visits holes too: a cycle can leave a layer empty.
    const most = Math.max(1, ...Array.from(layers, (l) => l?.length ?? 0));
    layers.forEach((ids, li) =>
      (ids ?? []).forEach((id, k) => {
        const offset = ((most - ids.length) * (down ? NW + GAP_CROSS : NH + GAP_CROSS)) / 2;
        const main = li * ((down ? NH : NW) + GAP_MAIN);
        const cross = offset + k * ((down ? NW : NH) + GAP_CROSS);
        pos.set(id, down ? { x: cross, y: main } : { x: main, y: cross });
      }),
    );
    const w = Math.max(...[...pos.values()].map((p) => p.x)) + NW;
    const h = Math.max(...[...pos.values()].map((p) => p.y)) + NH;
    return { pos, w, h, NW, NH };
  }, [v, down]);
  const { pos, NW, NH } = layout;
  const pad = 8;
  return (
    <div className="viz">
      <svg
        className="viz-svg"
        viewBox={`${-pad} ${-pad} ${layout.w + pad * 2} ${layout.h + pad * 2}`}
        style={{ maxWidth: layout.w + pad * 2 }}
        role="img"
        aria-label={`Diagram: ${v.edges.map((e) => `${label(v, e.from)} to ${label(v, e.to)}`).join("; ")}`}
      >
        <defs>
          <marker id="viz-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0L10,5L0,10z" className="viz-arrowhead" />
          </marker>
        </defs>
        {v.edges.map((e, i) => {
          const a = pos.get(e.from)!;
          const b = pos.get(e.to)!;
          const [x1, y1] = down ? [a.x + NW / 2, a.y + NH] : [a.x + NW, a.y + NH / 2];
          const [x2, y2] = down ? [b.x + NW / 2, b.y] : [b.x, b.y + NH / 2];
          const back = down ? y2 <= y1 : x2 <= x1;
          const path = back
            ? `M${x1},${y1} C${x1 + 40},${y1 + 40} ${x2 - 40},${y2 + 40} ${x2},${y2}`
            : down
              ? `M${x1},${y1} C${x1},${(y1 + y2) / 2} ${x2},${(y1 + y2) / 2} ${x2},${y2 - 2}`
              : `M${x1},${y1} C${(x1 + x2) / 2},${y1} ${(x1 + x2) / 2},${y2} ${x2 - 2},${y2}`;
          return (
            <g key={i}>
              <path className="viz-edge" d={path} markerEnd="url(#viz-arrow)" />
              {e.label ? (
                <text className="viz-edge-label" x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 4} textAnchor="middle">
                  {e.label}
                </text>
              ) : null}
            </g>
          );
        })}
        {v.nodes.map((n) => {
          const p = pos.get(n.id)!;
          return (
            <g key={n.id} className={`viz-node is-${n.kind ?? "box"}`}>
              <rect x={p.x} y={p.y} width={NW} height={NH} rx={n.kind === "person" ? NH / 2 : n.kind === "store" ? 14 : 8} />
              <text x={p.x + NW / 2} y={p.y + NH / 2 + 4} textAnchor="middle">
                {n.label.length > 18 ? `${n.label.slice(0, 17)}…` : n.label}
                <title>{n.label}</title>
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

const label = (v: Of<"diagram">, id: string) => v.nodes.find((n) => n.id === id)?.label ?? id;

function Timeline({ v }: { v: Of<"timeline"> }) {
  const W = 520;
  const rowH = 26;
  const pad = { l: 132, r: 16, t: 6, b: 26 };
  const min = Math.min(...v.items.map((i) => i.start));
  const max = Math.max(...v.items.map((i) => i.end), min + 1);
  const H = pad.t + v.items.length * rowH + pad.b;
  const sx = (x: number) => pad.l + ((x - min) / (max - min)) * (W - pad.l - pad.r);
  const groups = [...new Set(v.items.map((i) => i.group ?? ""))];
  return (
    <div className="viz">
      <svg className="viz-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Timeline">
        {ticks(min, max, 6).map((t, k) => (
          <g key={k}>
            <line className="viz-grid" x1={sx(t)} x2={sx(t)} y1={pad.t} y2={H - pad.b} />
            <text className="viz-tick" x={sx(t)} y={H - 8} textAnchor="middle">
              {v.unit ? `${v.unit} ${fmt(t)}` : fmt(t)}
            </text>
          </g>
        ))}
        {v.items.map((item, i) => {
          const y = pad.t + i * rowH;
          const color = series(groups.indexOf(item.group ?? ""));
          const span = `${fmt(item.start)}–${fmt(item.end)}${v.unit ? ` ${v.unit}` : ""}`;
          return (
            <g key={`${item.label}${i}`}>
              <text className="viz-row-label" x={pad.l - 8} y={y + rowH / 2 + 4} textAnchor="end">
                {item.label.length > 20 ? `${item.label.slice(0, 19)}…` : item.label}
              </text>
              {item.milestone ? (
                <path d={`M${sx(item.start)},${y + 5} l8,8 l-8,8 l-8,-8z`} style={{ fill: color }}>
                  <title>{`${item.label}: ${v.unit ?? ""} ${fmt(item.start)}`}</title>
                </path>
              ) : (
                <rect x={sx(item.start)} y={y + 6} width={Math.max(4, sx(item.end) - sx(item.start))} height={rowH - 12} rx={4} style={{ fill: color }}>
                  <title>{`${item.label}: ${span}`}</title>
                </rect>
              )}
            </g>
          );
        })}
      </svg>
      {groups.length > 1 ? (
        <div className="viz-legend">
          {groups.map((g, i) => (
            <span key={g}>
              <i style={{ background: series(i) }} />
              {g || "Other"}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Sliders for the inputs and one live tile per output; the best tile is marked as values change. */
function WhatIf({ v, colorOf, onInputs }: { v: Of<"whatif">; colorOf: ColorOf; onInputs?: (values: Record<string, number>) => void }) {
  const [values, setValues] = useState<Record<string, number>>(() => Object.fromEntries(v.inputs.map((i) => [i.id, i.default ?? i.min])));
  const results = v.outputs.map((o) => evaluate(o.formula, values));
  const finite = results.filter(Number.isFinite);
  const best = v.better && finite.length > 1 ? (v.better === "higher" ? Math.max(...finite) : Math.min(...finite)) : undefined;
  const set = (id: string, value: number) => {
    const next = { ...values, [id]: value };
    setValues(next);
    onInputs?.(next);
  };
  return (
    <div className="viz viz-whatif">
      {v.inputs.map((i) => (
        <label key={i.id} className="viz-slider">
          <span>
            {i.label}: <b>{fmt(values[i.id]!)}</b>
            {i.unit ? ` ${i.unit}` : ""}
          </span>
          <input
            type="range"
            className="range"
            min={i.min}
            max={i.max}
            step={i.step ?? (i.max - i.min) / 100}
            value={values[i.id]}
            onChange={(e) => set(i.id, Number(e.target.value))}
          />
        </label>
      ))}
      <div className="viz-tiles">
        {v.outputs.map((o, k) => {
          const r = results[k]!;
          return (
            <div key={o.label} className={`viz-tile${r === best ? " is-best" : ""}`}>
              <span className="viz-tile-label">
                <i style={{ background: series(colorOf(o.label, k)) }} />
                {o.label}
              </span>
              <b>
                {o.prefix ?? ""}
                {fmt(r)}
                {o.unit ? ` ${o.unit}` : ""}
              </b>
              {r === best ? <span className="viz-best">best</span> : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Swatches({ v }: { v: Of<"swatches"> }) {
  return (
    <div className="viz viz-swatches">
      {v.colors?.length ? (
        <div className="viz-colors">
          {v.colors.map((c, i) => (
            <span key={`${c.value}${i}`} className="viz-color">
              <i style={{ background: c.value }} />
              <span>{c.name ?? c.value}</span>
              {c.name ? <span className="muted">{c.value}</span> : null}
            </span>
          ))}
        </div>
      ) : null}
      {v.fonts?.map((f, i) => (
        <div key={i} className="viz-font">
          {f.role ? <span className="muted">{f.role}</span> : null}
          <span style={{ fontFamily: f.family, fontSize: f.size ?? 18, fontWeight: f.weight ?? 400 }}>
            {f.sample ?? "The quick brown fox jumps over the lazy dog"}
          </span>
          <span className="muted">
            {f.family}
            {f.size ? ` · ${f.size}px` : ""}
            {f.weight ? ` · ${f.weight}` : ""}
          </span>
        </div>
      ))}
    </div>
  );
}
