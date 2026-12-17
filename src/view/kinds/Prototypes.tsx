// Prototype picker: 2–4 live HTML variants in a sandbox, in tabs or side by
// side; pick one (or several) and comment on each.
import { useState } from "react";
import type { Card } from "../../shared/cards.js";
import type { Submission } from "../../shared/answer.js";
import { Shell } from "../Shell.js";

export function Prototypes({ card, onSend, disabled }: { card: Extract<Card, { kind: "prototypes" }>; onSend: (s: Submission) => Promise<void>; disabled: boolean }) {
  const variants = card.data.variants;
  const multi = Boolean(card.data.multi);
  const [tab, setTab] = useState(Math.max(0, variants.findIndex((v) => v.recommended)));
  const [side, setSide] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [comments, setComments] = useState<Record<string, string>>({});

  const pick = (label: string) =>
    setSelected((prev) => (multi ? (prev.includes(label) ? prev.filter((l) => l !== label) : [...prev, label]) : prev[0] === label ? [] : [label]));

  const shown = side ? variants : variants.filter((_, i) => i === tab);

  return (
    <Shell
      card={card}
      disabled={disabled}
      onSend={onSend}
      values={() => ({ kind: "prototypes", value: { selected, comments } })}
      status={selected.length ? `Picked: ${selected.join(", ")}` : multi ? "Pick any" : "Pick one"}
      actions={[
        {
          id: "submit",
          label: multi ? "Keep these" : "Go with this",
          primary: true,
          blockedBy: () => (selected.length ? null : "Pick a prototype, or decline."),
        },
      ]}
    >
      <section className="section">
        <div className="tabs" role="tablist" aria-label="Prototypes">
          {!side
            ? variants.map((v, i) => (
                <button key={v.label} type="button" role="tab" className="tab" aria-selected={i === tab} onClick={() => setTab(i)}>
                  {v.label}
                </button>
              ))
            : null}
          <span className="spacer" />
          <button type="button" className="btn btn-quiet" onClick={() => setSide((s) => !s)}>
            {side ? "Show in tabs" : "Side by side"}
          </button>
        </div>
        <div className={`variants${side ? " is-side" : ""}`}>
          {shown.map((v) => (
            <div key={v.label} className="variant">
              <div className="variant-head">
                <label className="pick">
                  <input type={multi ? "checkbox" : "radio"} name="variant" checked={selected.includes(v.label)} onChange={() => pick(v.label)} />
                  {multi ? `Keep ${v.label}` : `Pick ${v.label}`}
                </label>
                {v.recommended ? <span className="tag tag-rec">Recommended</span> : null}
              </div>
              {v.notes ? <p className="variant-notes">{v.notes}</p> : null}
              <iframe className="frame" title={v.label} sandbox="allow-scripts" srcDoc={v.html} style={{ height: side ? 300 : 380 }} />
              <input
                type="text"
                className="input"
                placeholder={`Comment on ${v.label}`}
                aria-label={`Comment on ${v.label}`}
                value={comments[v.label] ?? ""}
                onChange={(e) => setComments((prev) => ({ ...prev, [v.label]: e.target.value }))}
              />
            </div>
          ))}
        </div>
      </section>
    </Shell>
  );
}
