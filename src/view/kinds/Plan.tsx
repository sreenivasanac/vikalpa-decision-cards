// Plan card: steps with dependencies and steps only the user can do. Drop
// steps, flag them for careful review, comment on any step, then approve or
// send a critique.
import { useState } from "react";
import { Flag, MessageSquare, Trash2, Undo2 } from "lucide-react";
import type { Card } from "../../shared/cards.js";
import type { Submission } from "../../shared/answer.js";
import { Shell } from "../Shell.js";

export function Plan({ card, onSend, disabled }: { card: Extract<Card, { kind: "plan" }>; onSend: (s: Submission) => Promise<void>; disabled: boolean }) {
  const steps = card.data.steps;
  const [dropped, setDropped] = useState<string[]>([]);
  const [careful, setCareful] = useState<string[]>([]);
  const [comments, setComments] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string[]>([]);

  const toggleIn = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const numberOf = (id: string) => steps.findIndex((s) => s.id === id) + 1;

  const commented = Object.values(comments).filter((c) => c.trim()).length;
  const status = [
    `${steps.length - dropped.length} of ${steps.length} steps`,
    careful.length ? `${careful.length} flagged` : "",
    commented ? `${commented} commented` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Shell
      card={card}
      disabled={disabled}
      onSend={onSend}
      values={() => ({ kind: "plan", value: { dropped, careful, comments } })}
      status={status}
      actions={[
        { id: "critique", label: "Send critique" },
        { id: "approve", label: dropped.length || commented ? "Approve with changes" : "Approve and build", primary: true },
      ]}
    >
      <section className="section">
        <ol className="steps" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {steps.map((s, i) => {
            const isDropped = dropped.includes(s.id);
            const isCareful = careful.includes(s.id);
            const showComment = open.includes(s.id) || Boolean(comments[s.id]);
            const brokenDeps = (s.dependsOn ?? []).filter((d) => dropped.includes(d));
            return (
              <li key={s.id} className={`step${isDropped ? " is-dropped" : ""}`}>
                <span className="step-num">{i + 1}</span>
                <span>
                  <span className="step-title">{s.title}</span>
                  {s.userTask ? <span className="tag tag-you">You do this</span> : null}
                  {s.optional ? <span className="tag tag-optional">Optional</span> : null}
                  {s.detail ? <span className="step-detail">{s.detail}</span> : null}
                  {s.dependsOn?.length ? <span className="step-deps">After step {s.dependsOn.map(numberOf).filter((n) => n > 0).join(", ")}</span> : null}
                  {!isDropped && brokenDeps.length ? (
                    <span className="step-warn">Needs dropped step {brokenDeps.map(numberOf).join(", ")}</span>
                  ) : null}
                </span>
                <span className="step-tools">
                  <button
                    type="button"
                    className="icon-btn is-flag"
                    aria-pressed={isCareful}
                    aria-label={`Review step ${i + 1} carefully`}
                    title="Review carefully"
                    onClick={() => setCareful((l) => toggleIn(l, s.id))}
                  >
                    <Flag size={15} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-pressed={showComment}
                    aria-label={`Comment on step ${i + 1}`}
                    title="Comment"
                    onClick={() => setOpen((l) => toggleIn(l, s.id))}
                  >
                    <MessageSquare size={15} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-pressed={isDropped}
                    aria-label={isDropped ? `Keep step ${i + 1}` : `Drop step ${i + 1}`}
                    title={isDropped ? "Keep" : "Drop"}
                    onClick={() => setDropped((l) => toggleIn(l, s.id))}
                  >
                    {isDropped ? <Undo2 size={15} /> : <Trash2 size={15} />}
                  </button>
                </span>
                {showComment ? (
                  <span className="step-comment">
                    <textarea
                      className="textarea"
                      rows={2}
                      autoFocus={!comments[s.id]}
                      placeholder={`Comment on step ${i + 1}`}
                      aria-label={`Comment on step ${i + 1}`}
                      value={comments[s.id] ?? ""}
                      onChange={(e) => setComments((prev) => ({ ...prev, [s.id]: e.target.value }))}
                    />
                  </span>
                ) : null}
              </li>
            );
          })}
        </ol>
      </section>
    </Shell>
  );
}
