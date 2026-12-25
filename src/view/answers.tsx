// The ways to answer a decision question besides picking: rank by dragging,
// rate each option, split a budget, choose pair by pair, and pick a point on
// the trade-off chart. Each is keyboard-usable as well as pointer-usable.
import { useMemo, useRef, useState } from "react";
import type { ResolvedDecision } from "../shared/cards.js";
import type { QuestionAnswer } from "../shared/answer.js";
import { nearestOption, own, withKey } from "../shared/answer.js";

type Q = ResolvedDecision["questions"][number];
type Props = { q: Q; answer: QuestionAnswer; onChange: (patch: Partial<QuestionAnswer>) => void };

/** Drag rows into order, or move them with the arrow buttons. */
export function Rank({ q, answer, onChange }: Props) {
  const order = answer.order ?? q.options.map((o) => o.label);
  const dragging = useRef<string | null>(null);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= order.length || from === to) return;
    const next = [...order];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    onChange({ order: next });
  };
  return (
    <div className="rank">
      <ol className="rank-list">
        {order.map((label, i) => {
          const o = q.options.find((x) => x.label === label);
          return (
            <li
              key={label}
              className={`rank-item${answer.order ? "" : " is-untouched"}`}
              draggable
              onDragStart={(e) => {
                dragging.current = label;
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(e) => {
                e.preventDefault();
                const from = dragging.current ? order.indexOf(dragging.current) : -1;
                if (from >= 0 && from !== i) move(from, i);
              }}
              onDragEnd={() => {
                dragging.current = null;
              }}
            >
              <span className="rank-handle" aria-hidden="true">
                ⋮⋮
              </span>
              <span className="rank-pos">{i + 1}.</span>
              <span className="rank-label">
                {label}
                {o?.recommended ? <span className="tag tag-rec">Recommended</span> : null}
                {o?.description ? <span className="option-desc">{o.description}</span> : null}
              </span>
              <span className="rank-buttons">
                <button type="button" className="icon-btn" aria-label={`Move ${label} up`} disabled={i === 0} onClick={() => move(i, i - 1)}>
                  ↑
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Move ${label} down`}
                  disabled={i === order.length - 1}
                  onClick={() => move(i, i + 1)}
                >
                  ↓
                </button>
              </span>
            </li>
          );
        })}
      </ol>
      {answer.order ? null : (
        <button type="button" className="note-toggle" onClick={() => onChange({ order })}>
          Keep this order
        </button>
      )}
    </div>
  );
}

/** A score from 1 to `scale` on every option; clicking the same score again clears it. */
export function Rate({ q, answer, onChange }: Props) {
  const scale = q.scale ?? 5;
  const ratings = answer.ratings ?? {};
  const set = (label: string, n: number) => onChange({ ratings: withKey(ratings, label, own(ratings, label) === n ? undefined : n) });
  return (
    <div className="rate">
      {q.options.map((o) => (
        <div key={o.label} className="rate-row" role="radiogroup" aria-label={`Rate ${o.label}`}>
          <span className="rate-label">
            {o.label}
            {o.recommended ? <span className="tag tag-rec">Recommended</span> : null}
            {o.description ? <span className="option-desc">{o.description}</span> : null}
          </span>
          <span className="rate-stars">
            {Array.from({ length: scale }, (_, k) => k + 1).map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={own(ratings, o.label) === n}
                aria-label={`${n} of ${scale}`}
                className={`star${(own(ratings, o.label) ?? 0) >= n ? " is-on" : ""}`}
                onClick={() => set(o.label, n)}
              >
                {scale <= 5 ? "★" : n}
              </button>
            ))}
          </span>
          <span className="rate-value">{own(ratings, o.label) ? `${own(ratings, o.label)}/${scale}` : ""}</span>
        </div>
      ))}
    </div>
  );
}

/** Share a total between the options; the bar shows the split and what is left. */
export function Budget({ q, answer, onChange, colorOf }: Props & { colorOf: (label: string, i: number) => number }) {
  const total = q.budget?.total ?? 100;
  const unit = q.budget?.unit ?? "points";
  const shares = answer.shares ?? {};
  const used = Object.values(shares).reduce((a, b) => a + b, 0);
  // Relative tolerance, so tiny budgets (0.005) and float noise both read correctly.
  const rawLeft = total - used;
  const left = Math.abs(rawLeft) <= total * 1e-9 ? 0 : Number(rawLeft.toPrecision(6));
  const step = total >= 20 ? 1 : total / 20;
  const set = (label: string, n: number) => {
    const others = used - (own(shares, label) ?? 0);
    onChange({ shares: withKey(shares, label, Math.max(0, Math.min(n, total - others))) });
  };
  const even = () => {
    // Whole units when the total is whole (34/33/33), else cents; the first option takes the remainder.
    const unit = Number.isInteger(total) ? 1 : 100;
    const each = Math.floor((total / q.options.length) * unit) / unit;
    // The first option takes the exact remainder (toPrecision only trims float noise), so the split adds up to total.
    const first = Number((total - each * (q.options.length - 1)).toPrecision(12));
    onChange({ shares: Object.fromEntries(q.options.map((o, i) => [o.label, i === 0 ? first : each])) });
  };
  return (
    <div className="budget">
      <div className="budget-bar" aria-hidden="true">
        {q.options.map((o, i) =>
          own(shares, o.label) ? (
            <span key={o.label} style={{ width: `${(own(shares, o.label)! / total) * 100}%`, background: `var(--v-series-${(colorOf(o.label, i) % 8) + 1})` }} />
          ) : null,
        )}
      </div>
      {q.options.map((o, i) => (
        <label key={o.label} className="budget-row">
          <span className="rate-label">
            <i className="dot" style={{ background: `var(--v-series-${(colorOf(o.label, i) % 8) + 1})` }} />
            {o.label}
            {o.recommended ? <span className="tag tag-rec">Recommended</span> : null}
          </span>
          <input
            type="range"
            className="range"
            min={0}
            max={total}
            step={step}
            value={own(shares, o.label) ?? 0}
            aria-label={`${o.label} share`}
            onChange={(e) => set(o.label, Number(e.target.value))}
          />
          <input
            type="number"
            className="input budget-num"
            min={0}
            max={total}
            step={step}
            value={own(shares, o.label) ?? 0}
            aria-label={`${o.label} amount`}
            onChange={(e) => set(o.label, Number(e.target.value) || 0)}
          />
        </label>
      ))}
      <div className="budget-foot">
        <span className={left === 0 ? "ok" : "muted"}>
          {left === 0 ? `All ${total} ${unit} shared out` : `${left} of ${total} ${unit} left`}
        </span>
        <button type="button" className="note-toggle" onClick={even}>
          Split evenly
        </button>
      </div>
    </div>
  );
}

/** Every pair once (at most 10, spread across the options); wins make the ranking. */
function makePairs(labels: string[]): [string, string][] {
  const all: [string, string][] = [];
  for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) all.push([labels[i]!, labels[j]!]);
  if (all.length <= 10) return all;
  // Round-robin order spreads the first ten pairs across all options.
  const spread = [...all].sort((a, b) => Math.abs(labels.indexOf(a[0]) - labels.indexOf(a[1])) - Math.abs(labels.indexOf(b[0]) - labels.indexOf(b[1])));
  return spread.slice(0, 10);
}

export function orderFromPairs(labels: string[], pairs: { winner: string }[]): string[] {
  const wins = new Map(labels.map((l) => [l, 0]));
  for (const p of pairs) wins.set(p.winner, (wins.get(p.winner) ?? 0) + 1);
  return [...labels].sort((a, b) => wins.get(b)! - wins.get(a)! || labels.indexOf(a) - labels.indexOf(b));
}

export function Pairs({ q, answer, onChange }: Props) {
  const labels = q.options.map((o) => o.label);
  const all = useMemo(() => makePairs(labels), [labels.join("\u0000")]); // eslint-disable-line react-hooks/exhaustive-deps
  const done = answer.pairs ?? [];
  const current = all[done.length];
  const choose = (winner: string) => {
    if (!current) return;
    const next = [...done, { a: current[0], b: current[1], winner }];
    onChange({ pairs: next, order: next.length === all.length ? orderFromPairs(labels, next) : undefined });
  };
  if (!current) {
    const order = answer.order ?? orderFromPairs(labels, done);
    return (
      <div className="pairs-done">
        <p className="muted">Your order from {done.length} pairs:</p>
        <ol>
          {order.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ol>
        <button type="button" className="note-toggle" onClick={() => onChange({ pairs: [], order: undefined })}>
          Start the pairs again
        </button>
      </div>
    );
  }
  const card = (label: string, key: string) => {
    const o = q.options.find((x) => x.label === label);
    return (
      <button type="button" className="pair-card" onClick={() => choose(label)}>
        <span className="pair-key">{key}</span>
        <span className="option-label">{label}</span>
        {o?.recommended ? <span className="tag tag-rec">Recommended</span> : null}
        {o?.description ? <span className="option-desc">{o.description}</span> : null}
      </button>
    );
  };
  return (
    <div
      className="pairs"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") (e.preventDefault(), choose(current[0]));
        if (e.key === "ArrowRight") (e.preventDefault(), choose(current[1]));
      }}
    >
      <p className="muted">
        Pair {done.length + 1} of {all.length}: which do you prefer? (← or →)
      </p>
      <div className="pair-row">
        {card(current[0], "←")}
        <span className="muted">or</span>
        {card(current[1], "→")}
      </div>
      {done.length ? (
        <button type="button" className="note-toggle" onClick={() => onChange({ pairs: done.slice(0, -1), order: undefined })}>
          Undo last pair
        </button>
      ) : null}
    </div>
  );
}

/** Click anywhere on the trade-off chart to say where you want to sit; arrow keys nudge the point. */
export function PointPick({ q, answer, onChange }: Props) {
  const W = 400;
  const H = 300;
  const pad = { l: 34, r: 16, t: 14, b: 30 };
  const svgRef = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const sx = (x: number) => pad.l + (x / 10) * (W - pad.l - pad.r);
  const sy = (y: number) => H - pad.b - (y / 10) * (H - pad.t - pad.b);
  const fromEvent = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = svgRef.current!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const py = ((e.clientY - r.top) / r.height) * H;
    const clamp = (n: number) => Math.round(Math.min(10, Math.max(0, n)) * 10) / 10;
    return { x: clamp(((px - pad.l) / (W - pad.l - pad.r)) * 10), y: clamp(((H - pad.b - py) / (H - pad.t - pad.b)) * 10) };
  };
  const p = answer.point;
  const near = p ? nearestOption(q, p) : undefined;
  return (
    <div className="point-pick">
      <svg
        ref={svgRef}
        className="tradeoff is-pickable"
        viewBox={`0 0 ${W} ${H}`}
        role="application"
        tabIndex={0}
        aria-label={`Pick a point: ${q.tradeoff!.x} across, ${q.tradeoff!.y} up. Arrow keys move it.`}
        onPointerMove={(e) => setHover(fromEvent(e))}
        onPointerLeave={() => setHover(null)}
        onPointerDown={(e) => onChange({ point: fromEvent(e) })}
        onKeyDown={(e) => {
          const d = { ArrowLeft: [-0.5, 0], ArrowRight: [0.5, 0], ArrowUp: [0, 0.5], ArrowDown: [0, -0.5] }[e.key];
          if (!d) return;
          e.preventDefault();
          const base = p ?? { x: 5, y: 5 };
          onChange({ point: { x: Math.min(10, Math.max(0, base.x + d[0]!)), y: Math.min(10, Math.max(0, base.y + d[1]!)) } });
        }}
      >
        <line className="axis" x1={pad.l} y1={H - pad.b} x2={W - pad.r} y2={H - pad.b} />
        <line className="axis" x1={pad.l} y1={pad.t} x2={pad.l} y2={H - pad.b} />
        <text x={W - pad.r} y={H - 8} textAnchor="end">
          {q.tradeoff!.x} →
        </text>
        <text x={12} y={pad.t} transform={`rotate(-90 12 ${pad.t})`} textAnchor="end">
          {q.tradeoff!.y} →
        </text>
        {q.options
          .filter((o) => o.x !== undefined && o.y !== undefined)
          .map((o) => (
            <g key={o.label}>
              <circle className={`pt${o.label === near ? " is-selected" : ""}`} cx={sx(o.x!)} cy={sy(o.y!)} r={6} />
              <text className="pt-label" x={sx(o.x!) + 10} y={sy(o.y!) + 4}>
                {o.label}
              </text>
            </g>
          ))}
        {hover && !p ? <circle className="pick-ghost" cx={sx(hover.x)} cy={sy(hover.y)} r={8} /> : null}
        {p ? (
          <g>
            <circle className="pick-mark" cx={sx(p.x)} cy={sy(p.y)} r={9} />
            <text className="pick-label" x={sx(p.x) + 13} y={sy(p.y) - 8}>
              You
            </text>
          </g>
        ) : null}
      </svg>
      <p className="muted">
        {p
          ? `${q.tradeoff!.x} ${p.x}/10, ${q.tradeoff!.y} ${p.y}/10${near ? `. Nearest option: ${near}` : ""}`
          : "Click where you want to sit between these two."}
      </p>
    </div>
  );
}
