// Form card: many values in one go — text, number, slider, toggle, select,
// multi-select chips, date and colour, with defaults the agent proposes.
import { useState } from "react";
import type { Card, FormCard } from "../../shared/cards.js";
import type { FormAnswer, Submission } from "../../shared/answer.js";
import { Shell } from "../Shell.js";

type Field = FormCard["fields"][number];

function initialValue(f: Field): FormAnswer[string] {
  if (f.default !== undefined) return f.default;
  switch (f.type) {
    case "toggle":
      return false;
    case "multiselect":
      return [];
    case "slider":
      return f.min ?? 0;
    case "color":
      return "#3b82f6";
    default:
      return "";
  }
}

export function Form({ card, onSend, disabled }: { card: Extract<Card, { kind: "form" }>; onSend: (s: Submission) => Promise<void>; disabled: boolean }) {
  const fields = card.data.fields;
  const [values, setValues] = useState<FormAnswer>(() => Object.fromEntries(fields.map((f) => [f.id, initialValue(f)])));
  const set = (id: string, v: FormAnswer[string]) => setValues((prev) => ({ ...prev, [id]: v }));
  // Fields the person marked "Not sure, explain": sent as a request to explain instead of a value.
  const [explain, setExplain] = useState<string[]>([]);
  const toggleExplain = (id: string) => setExplain((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  /** Checks required fields, number ranges and colour values; returns what to fix, or null. */
  const missing = () => {
    const empty = fields.filter((f) => {
      if (!f.required || explain.includes(f.id)) return false;
      const v = values[f.id];
      return v === undefined || (typeof v === "string" && v.trim() === "") || (Array.isArray(v) && v.length === 0);
    });
    if (empty.length) return `Fill in: ${empty.map((f) => f.label).join(", ")}`;
    for (const f of fields) {
      if (explain.includes(f.id)) continue;
      const v = values[f.id];
      if (f.type === "number" && typeof v === "number") {
        if ((f.min !== undefined && v < f.min) || (f.max !== undefined && v > f.max)) {
          return `${f.label} must be between ${f.min ?? "any"} and ${f.max ?? "any"}`;
        }
      }
      if (f.type === "color" && typeof v === "string" && !/^#[0-9a-f]{6}$/i.test(v)) {
        return `${f.label} must be a hex colour like #3b82f6`;
      }
    }
    return null;
  };

  return (
    <Shell
      card={card}
      disabled={disabled}
      onSend={onSend}
      values={() => ({ kind: "form", value: values, explain })}
      actions={[{ id: "submit", label: card.data.submitLabel ?? "Send", primary: true, blockedBy: missing }]}
    >
      <div className="section">
        <div className="fields">
          {fields.map((f) => (
            <FieldInput
              key={f.id}
              f={f}
              value={values[f.id]}
              onChange={(v) => set(f.id, v)}
              explain={explain.includes(f.id)}
              onExplain={() => toggleExplain(f.id)}
            />
          ))}
        </div>
      </div>
    </Shell>
  );
}

function FieldInput({
  f,
  value,
  onChange,
  explain,
  onExplain,
}: {
  f: Field;
  value: FormAnswer[string];
  onChange: (v: FormAnswer[string]) => void;
  explain: boolean;
  onExplain: () => void;
}) {
  const id = `f-${f.id}`;
  const wide = f.type === "textarea" || f.type === "multiselect";
  const label = (
    <span className="field-label">
      <span>
        {f.label}
        {f.required ? <span aria-hidden="true"> *</span> : null}
      </span>
      {f.type === "slider" ? (
        <span className="field-value">
          {String(value)}
          {f.unit ? ` ${f.unit}` : ""}
        </span>
      ) : null}
    </span>
  );
  const help = (
    <span className="question-tools">
      {f.help ? <span className="field-help">{f.help}</span> : null}
      <button
        type="button"
        className="note-toggle explain-toggle"
        aria-pressed={explain}
        title="Ask the agent to explain this field more plainly"
        onClick={(e) => {
          e.preventDefault();
          onExplain();
        }}
      >
        {explain ? "✓ Not sure, explain" : "Not sure, explain"}
      </button>
    </span>
  );

  if (f.type === "toggle") {
    return (
      <div className="field">
        <label className="switch">
          <input type="checkbox" role="switch" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} />
          <span className="field-label">{f.label}</span>
        </label>
        {help}
      </div>
    );
  }

  if (f.type === "multiselect") {
    const selected = Array.isArray(value) ? value : [];
    return (
      <div className={`field${wide ? " is-wide" : ""}`} role="group" aria-labelledby={`${id}-l`}>
        <span id={`${id}-l`}>{label}</span>
        <div className="chips">
          {(f.options ?? []).map((o) => (
            <button
              key={o}
              type="button"
              className="chip"
              aria-pressed={selected.includes(o)}
              onClick={() => onChange(selected.includes(o) ? selected.filter((x) => x !== o) : [...selected, o])}
            >
              {o}
            </button>
          ))}
        </div>
        {help}
      </div>
    );
  }

  let control;
  switch (f.type) {
    case "textarea":
      control = (
        <textarea id={id} className="textarea" rows={3} placeholder={f.placeholder} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} />
      );
      break;
    case "select":
      control = (
        <select id={id} className="select" value={String(value ?? "")} onChange={(e) => onChange(e.target.value)}>
          {value === "" ? <option value="">Choose…</option> : null}
          {(f.options ?? []).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      );
      break;
    case "slider":
      control = (
        <input
          id={id}
          type="range"
          className="range"
          min={f.min ?? 0}
          max={f.max ?? 100}
          step={f.step ?? 1}
          value={Number(value ?? 0)}
          onChange={(e) => onChange(Number(e.target.value))}
        />
      );
      break;
    case "number":
      control = (
        <input
          id={id}
          type="number"
          className="input"
          min={f.min}
          max={f.max}
          step={f.step}
          placeholder={f.placeholder}
          value={value === "" || value === undefined ? "" : Number(value)}
          onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))}
        />
      );
      break;
    case "color":
      control = (
        <span className="color-row">
          <input id={id} type="color" value={String(value)} onChange={(e) => onChange(e.target.value)} />
          <input type="text" className="input" aria-label={`${f.label} hex`} value={String(value)} onChange={(e) => onChange(e.target.value)} />
        </span>
      );
      break;
    case "date":
      control = <input id={id} type="date" className="input" value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} />;
      break;
    default:
      control = <input id={id} type="text" className="input" placeholder={f.placeholder} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} />;
  }

  return (
    <label className={`field${wide ? " is-wide" : ""}`} htmlFor={id}>
      {label}
      {control}
      {help}
    </label>
  );
}
