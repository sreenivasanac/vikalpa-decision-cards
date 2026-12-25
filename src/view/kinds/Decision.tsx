// Decision card: several questions on one card, single or multi-select,
// recommended option, optional pictures and trade-off chart, a "Something
// else" write-in and a per-question note. Selecting never submits.
import { useEffect, useMemo, useRef, useState } from "react";
import type { Card, ResolvedDecision } from "../../shared/cards.js";
import type { DecisionAnswer, Submission } from "../../shared/answer.js";
import { Media } from "../Media.js";
import { Shell } from "../Shell.js";

type Q = ResolvedDecision["questions"][number];

function initial(questions: Q[]): DecisionAnswer {
  const out: DecisionAnswer = {};
  questions.forEach((q, i) => {
    out[q.id ?? `q${i + 1}`] = { selected: [], other: "", note: "" };
  });
  return out;
}

export function Decision({ card, onSend, disabled }: { card: Extract<Card, { kind: "decision" }>; onSend: (s: Submission) => Promise<void>; disabled: boolean }) {
  const questions = card.data.questions;
  const [answers, setAnswers] = useState<DecisionAnswer>(() => initial(questions));
  const [active, setActive] = useState(0);

  const keyOf = (q: Q, i: number) => q.id ?? `q${i + 1}`;
  const update = (key: string, patch: Partial<DecisionAnswer[string]>) =>
    setAnswers((prev) => ({ ...prev, [key]: { ...prev[key]!, ...patch } }));

  const toggle = (q: Q, i: number, label: string) => {
    const key = keyOf(q, i);
    const current = answers[key]!;
    if (q.multi) {
      const selected = current.selected.includes(label) ? current.selected.filter((l) => l !== label) : [...current.selected, label];
      update(key, { selected });
    } else {
      update(key, { selected: current.selected[0] === label ? [] : [label], other: "" });
    }
    setActive(i);
  };

  const answeredCount = questions.filter((q, i) => {
    const a = answers[keyOf(q, i)]!;
    return a.selected.length > 0 || a.other.trim() !== "" || Boolean(a.explain);
  }).length;

  // Number keys pick options in the active question, unless typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (disabled || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement;
      if (target.closest("input[type=text], textarea, select, [contenteditable]")) return;
      const n = Number(e.key);
      const q = questions[active];
      if (!q || !Number.isInteger(n) || n < 1 || n > q.options.length) return;
      e.preventDefault();
      toggle(q, active, q.options[n - 1]!.label);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <Shell
      card={card}
      disabled={disabled}
      onSend={onSend}
      values={() => ({ kind: "decision", value: answers })}
      status={questions.length > 1 ? `${answeredCount} of ${questions.length} answered` : undefined}
      actions={[
        {
          id: "submit",
          label: "Send answer",
          primary: true,
          blockedBy: () => (answeredCount === 0 ? "Pick an option, write something else, or decline." : null),
        },
      ]}
    >
      {questions.map((q, i) => (
        <QuestionBlock
          key={keyOf(q, i)}
          q={q}
          index={i}
          total={questions.length}
          answer={answers[keyOf(q, i)]!}
          isActive={active === i}
          onFocus={() => setActive(i)}
          onToggle={(label) => toggle(q, i, label)}
          onOther={(other) => update(keyOf(q, i), q.multi ? { other } : { other, selected: other ? [] : answers[keyOf(q, i)]!.selected })}
          onNote={(note) => update(keyOf(q, i), { note })}
          onExplain={() => update(keyOf(q, i), { explain: !answers[keyOf(q, i)]!.explain })}
        />
      ))}
    </Shell>
  );
}

function QuestionBlock(props: {
  q: Q;
  index: number;
  total: number;
  answer: DecisionAnswer[string];
  isActive: boolean;
  onFocus: () => void;
  onToggle: (label: string) => void;
  onOther: (text: string) => void;
  onNote: (text: string) => void;
  onExplain: () => void;
}) {
  const { q, index, answer } = props;
  const [showNote, setShowNote] = useState(false);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const name = `q-${index}`;
  const allowOther = q.allowOther !== false;
  const hasChart = q.tradeoff && q.options.some((o) => o.x !== undefined && o.y !== undefined);

  useEffect(() => {
    if (showNote) noteRef.current?.focus();
  }, [showNote]);

  return (
    <section className="section" onFocusCapture={props.onFocus} onPointerDownCapture={props.onFocus} aria-labelledby={`${name}-prompt`}>
      <p className="prompt" id={`${name}-prompt`}>
        {props.total > 1 ? <span className="muted">{index + 1}.</span> : null}
        <span>{q.prompt}</span>
        <span className="prompt-hint">{q.multi ? "Pick any" : "Pick one"}</span>
      </p>
      {hasChart ? <Tradeoff q={q} selected={answer.selected} onPick={props.onToggle} /> : null}
      <div className="options" role={q.multi ? "group" : "radiogroup"} aria-labelledby={`${name}-prompt`}>
        {q.options.map((o, j) => {
          const selected = answer.selected.includes(o.label);
          return (
            <label key={o.label} className={`option${selected ? " is-selected" : ""}`}>
              <input
                type={q.multi ? "checkbox" : "radio"}
                name={name}
                checked={selected}
                onChange={() => props.onToggle(o.label)}
                onClick={(e) => {
                  // Clicking a selected radio clears it, so a choice can be undone.
                  if (!q.multi && selected) {
                    e.preventDefault();
                    props.onToggle(o.label);
                  }
                }}
              />
              <span>
                <span className="option-label">{o.label}</span>
                {o.recommended ? <span className="tag tag-rec">Recommended</span> : null}
                {o.description ? <span className="option-desc">{o.description}</span> : null}
              </span>
              {props.isActive && j < 9 ? <span className="option-key" aria-hidden="true">{j + 1}</span> : <span />}
              {o.image ? (
                <span className="option-image">
                  <Media media={o.image} title={o.label} />
                </span>
              ) : null}
            </label>
          );
        })}
        {allowOther ? (
          <div className="other-row">
            <span aria-hidden="true" />
            <input
              type="text"
              className="input"
              placeholder="Something else…"
              aria-label={`Something else for: ${q.prompt}`}
              value={answer.other}
              onChange={(e) => props.onOther(e.target.value)}
            />
          </div>
        ) : null}
      </div>
      {showNote || answer.note ? (
        <div className="note-box">
          <textarea
            ref={noteRef}
            className="textarea"
            rows={2}
            placeholder="Note on this question"
            aria-label={`Note on: ${q.prompt}`}
            value={answer.note}
            onChange={(e) => props.onNote(e.target.value)}
          />
        </div>
      ) : null}
      <div className="question-tools">
        {showNote || answer.note ? null : (
          <button type="button" className="note-toggle" onClick={() => setShowNote(true)}>
            + Add a note
          </button>
        )}
        <button
          type="button"
          className="note-toggle explain-toggle"
          aria-pressed={Boolean(answer.explain)}
          title="Ask the agent to explain this question more plainly"
          onClick={props.onExplain}
        >
          {answer.explain ? "✓ Not sure, explain" : "Not sure, explain"}
        </button>
      </div>
    </section>
  );
}

/** 2-D scatter of the options on the agent's two trade-off axes; points are clickable. */
function Tradeoff({ q, selected, onPick }: { q: Q; selected: string[]; onPick: (label: string) => void }) {
  const W = 400;
  const H = 300;
  const pad = { l: 34, r: 16, t: 14, b: 30 };
  const points = useMemo(() => q.options.filter((o) => o.x !== undefined && o.y !== undefined), [q.options]);
  const sx = (x: number) => pad.l + (Math.min(10, Math.max(0, x)) / 10) * (W - pad.l - pad.r);
  const sy = (y: number) => H - pad.b - (Math.min(10, Math.max(0, y)) / 10) * (H - pad.t - pad.b);
  return (
    <svg className="tradeoff" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Trade-off: ${q.tradeoff!.x} against ${q.tradeoff!.y}`}>
      <line className="axis" x1={pad.l} y1={H - pad.b} x2={W - pad.r} y2={H - pad.b} />
      <line className="axis" x1={pad.l} y1={pad.t} x2={pad.l} y2={H - pad.b} />
      <text x={W - pad.r} y={H - 8} textAnchor="end">
        {q.tradeoff!.x} →
      </text>
      <text x={12} y={pad.t} transform={`rotate(-90 12 ${pad.t})`} textAnchor="end">
        {q.tradeoff!.y} →
      </text>
      {points.map((o) => {
        const isSel = selected.includes(o.label);
        const x = sx(o.x!);
        const y = sy(o.y!);
        const anchor = x > W * 0.7 ? "end" : "start";
        return (
          <g key={o.label} onClick={() => onPick(o.label)} style={{ cursor: "pointer" }}>
            <circle className={`pt${isSel ? " is-selected" : ""}`} cx={x} cy={y} r={7} />
            <text className={`pt-label${isSel ? " is-selected" : ""}`} x={anchor === "end" ? x - 12 : x + 12} y={y + 4} textAnchor={anchor}>
              {o.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
