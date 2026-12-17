// Proof card: evidence for a finished change — why, what changed, a
// before/after comparison, word diffs, checks and a 7-axis risk view.
import { useState } from "react";
import { AlertTriangle, Check, MinusCircle, X } from "lucide-react";
import type { Card, ProofCard, ResolvedMedia } from "../../shared/cards.js";
import type { Submission } from "../../shared/answer.js";
import { wordDiff } from "../lib.js";
import { Media } from "../Media.js";
import { Shell } from "../Shell.js";

const RISK_LABELS: Record<keyof NonNullable<ProofCard["risk"]>, string> = {
  blast: "Blast radius",
  behavior: "Behaviour change",
  undo: "Hard to undo",
  evidence: "Thin evidence",
  sensitivity: "Sensitive",
  novelty: "Novel",
  deps: "Dependencies",
};

export function Proof({ card, onSend, disabled }: { card: Extract<Card, { kind: "proof" }>; onSend: (s: Submission) => Promise<void>; disabled: boolean }) {
  const d = card.data;
  const failing = d.checks?.filter((c) => c.status === "fail").length ?? 0;
  return (
    <Shell
      card={card}
      disabled={disabled}
      onSend={onSend}
      noteLabel="Comment"
      values={() => ({ kind: "proof", value: { comment: "" } })}
      status={d.checks?.length ? `${d.checks.filter((c) => c.status === "pass").length} of ${d.checks.length} checks pass` : undefined}
      actions={[
        { id: "careful", label: "Review carefully" },
        { id: "send_back", label: "Send back" },
        { id: "approve", label: failing ? "Approve anyway" : "Approve", primary: true },
      ]}
    >
      {d.why ? (
        <section className="section">
          <p className="section-label">Why</p>
          <p style={{ margin: 0, maxWidth: "72ch" }}>{d.why}</p>
        </section>
      ) : null}
      {d.changes?.length ? (
        <section className="section">
          <p className="section-label">What changed</p>
          <ul className="list">
            {d.changes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {d.before || d.after ? (
        <section className="section">
          <p className="section-label">Before and after</p>
          <BeforeAfter before={d.before} after={d.after} />
        </section>
      ) : null}
      {d.wording?.length ? (
        <section className="section">
          <p className="section-label">Wording</p>
          <div style={{ display: "grid", gap: 8 }}>
            {d.wording.map((w, i) => (
              <div key={i}>
                {w.label ? <div className="pane-label">{w.label}</div> : null}
                <div className="diff">
                  {wordDiff(w.before, w.after).map((run, j) =>
                    run.type === "same" ? <span key={j}>{run.text}</span> : run.type === "del" ? <del key={j}>{run.text}</del> : <ins key={j}>{run.text}</ins>,
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}
      {d.checks?.length ? (
        <section className="section">
          <p className="section-label">Checks</p>
          <div className="checks">
            {d.checks.map((c) => (
              <div key={c.label} className={`check check-${c.status}`}>
                {c.status === "pass" ? <Check size={14} aria-label="pass" /> : c.status === "fail" ? <X size={14} aria-label="fail" /> : c.status === "warn" ? <AlertTriangle size={14} aria-label="warning" /> : <MinusCircle size={14} aria-label="skipped" />}
                <span style={{ color: "var(--v-text)" }}>
                  {c.label}
                  {c.detail ? <span className="check-detail"> — {c.detail}</span> : null}
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : null}
      {d.risk ? (
        <section className="section">
          <p className="section-label">Risk</p>
          <Risk risk={d.risk} />
        </section>
      ) : null}
      {d.afterSteps?.length ? (
        <section className="section">
          <p className="section-label">Once approved</p>
          <ol className="list">
            {d.afterSteps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </section>
      ) : null}
    </Shell>
  );
}

/** Two images get a drag-to-compare slider; anything else sits side by side. */
function BeforeAfter({ before, after }: { before?: ResolvedMedia; after?: ResolvedMedia }) {
  const [pos, setPos] = useState(50);
  if (before?.kind === "image" && after?.kind === "image") {
    return (
      <div>
        <div className="compare">
          <img src={before.src} alt={before.caption ?? "Before"} />
          <div className="compare-after" style={{ clipPath: `inset(0 0 0 ${pos}%)` }}>
            <img src={after.src} alt={after.caption ?? "After"} />
          </div>
          <div className="compare-handle" style={{ left: `calc(${pos}% - 1px)` }} />
        </div>
        <input
          className="compare-range"
          type="range"
          min={0}
          max={100}
          value={pos}
          onChange={(e) => setPos(Number(e.target.value))}
          aria-label="Drag to compare before and after"
        />
        <div className="compare-labels">
          <span>{before.caption ?? "Before"}</span>
          <span>{after.caption ?? "After"}</span>
        </div>
      </div>
    );
  }
  return (
    <div className="pair">
      {before ? (
        <div>
          <div className="pane-label">{before.caption ?? "Before"}</div>
          <Media media={before} title="Before" />
        </div>
      ) : null}
      {after ? (
        <div>
          <div className="pane-label">{after.caption ?? "After"}</div>
          <Media media={after} title="After" />
        </div>
      ) : null}
    </div>
  );
}

/** Radar of the seven risk axes, with the same values as labelled bars. No overall score. */
function Risk({ risk }: { risk: NonNullable<ProofCard["risk"]> }) {
  const keys = Object.keys(RISK_LABELS) as (keyof typeof RISK_LABELS)[];
  const R = 80;
  const c = 110;
  const angle = (i: number) => (Math.PI * 2 * i) / keys.length - Math.PI / 2;
  const pt = (i: number, v: number) => [c + Math.cos(angle(i)) * (R * v) / 5, c + Math.sin(angle(i)) * (R * v) / 5] as const;
  const shape = keys.map((k, i) => pt(i, risk[k]).join(",")).join(" ");
  return (
    <div className="risk">
      <svg viewBox="-48 -6 316 232" role="img" aria-label="Risk radar">
        {[1, 2, 3, 4, 5].map((ring) => (
          <polygon key={ring} className="grid" points={keys.map((_, i) => pt(i, ring).join(",")).join(" ")} />
        ))}
        {keys.map((_, i) => {
          const [x, y] = pt(i, 5);
          return <line key={i} className="grid" x1={c} y1={c} x2={x} y2={y} />;
        })}
        <polygon className="shape" points={shape} />
        {keys.map((k, i) => {
          const [x, y] = pt(i, 5.9);
          return (
            <text key={k} x={x} y={y + 3} textAnchor={x < c - 5 ? "end" : x > c + 5 ? "start" : "middle"}>
              {RISK_LABELS[k].split(" ")[0]}
            </text>
          );
        })}
      </svg>
      <div className="risk-rows">
        {keys.map((k) => (
          <div key={k} className="risk-row">
            <span>{RISK_LABELS[k]}</span>
            <span className="risk-bar">
              <span style={{ width: `${(risk[k] / 5) * 100}%` }} />
            </span>
            <span className="risk-num">{risk[k]}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
