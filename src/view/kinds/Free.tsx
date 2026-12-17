// Free-form card: the agent's own HTML body (sanitised, no scripts) whose
// named form controls are read back as the answer.
import { useMemo, useRef } from "react";
import type { Card } from "../../shared/cards.js";
import type { FreeAnswer, Submission } from "../../shared/answer.js";
import { sanitizeHtml } from "../lib.js";
import { Shell } from "../Shell.js";

function readControls(root: HTMLElement | null): FreeAnswer {
  const out: FreeAnswer = {};
  if (!root) return out;
  root.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input[name], select[name], textarea[name]").forEach((el) => {
    const name = el.name;
    if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) {
      if (!el.checked) return;
      const value = el.value === "on" ? "yes" : el.value;
      const prev = out[name];
      if (el.type === "checkbox") out[name] = prev === undefined ? [value] : Array.isArray(prev) ? [...prev, value] : [prev, value];
      else out[name] = value;
      return;
    }
    if (el instanceof HTMLSelectElement && el.multiple) {
      out[name] = Array.from(el.selectedOptions).map((o) => o.value);
      return;
    }
    out[name] = el.value;
  });
  return out;
}

export function Free({ card, onSend, disabled }: { card: Extract<Card, { kind: "free" }>; onSend: (s: Submission) => Promise<void>; disabled: boolean }) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const html = useMemo(() => sanitizeHtml(card.data.html), [card.data.html]);
  const actions = card.data.actions;
  const hasPrimary = actions.some((a) => a.primary);
  return (
    <Shell
      card={card}
      disabled={disabled}
      onSend={onSend}
      values={() => ({ kind: "free", value: readControls(bodyRef.current) })}
      actions={actions.map((a, i) => ({ id: a.id, label: a.label, danger: a.danger, primary: hasPrimary ? a.primary : i === actions.length - 1 }))}
    >
      <section className="section">
        <div ref={bodyRef} className="free-body" dangerouslySetInnerHTML={{ __html: html }} />
      </section>
    </Shell>
  );
}
