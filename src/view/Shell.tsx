// The frame every card shares: title, intro, body, and a footer with
// "Anything to add?", decline-with-reason, and the card's action buttons.
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Card } from "../shared/cards.js";
import type { Submission, Values } from "../shared/answer.js";
import { inlineMarkdown, modKey } from "./lib.js";

export type Action = {
  id: string;
  label: string;
  primary?: boolean;
  danger?: boolean;
  /** Returns a reason the action cannot be sent yet, or null. */
  blockedBy?: () => string | null;
};

const KIND_LABEL: Record<Card["kind"], string> = {
  decision: "Decision",
  form: "Details",
  proof: "Review",
  prototypes: "Prototypes",
  plan: "Plan",
  free: "Card",
};

export function Shell(props: {
  card: Card;
  children: ReactNode;
  actions: Action[];
  status?: string;
  values: () => Values | undefined;
  onSend: (submission: Submission) => Promise<void>;
  disabled: boolean;
  noteLabel?: string;
}) {
  const { card, actions, onSend, disabled } = props;
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [fallback, setFallback] = useState<string | null>(null);
  const [declining, setDeclining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const reasonRef = useRef<HTMLTextAreaElement>(null);

  const send = async (action: Action | { id: "decline"; label: string }) => {
    if (sending || disabled) return;
    const blocked = "blockedBy" in action && action.blockedBy ? action.blockedBy() : null;
    if (blocked) {
      setError(blocked);
      return;
    }
    setError(null);
    setFallback(null);
    setSending(true);
    try {
      await onSend({
        action: action.id,
        actionLabel: action.label,
        values: action.id === "decline" ? undefined : props.values(),
        note: action.id === "decline" ? reason : note,
      });
    } catch (e) {
      setError((e as Error).message || "Could not send. Try again.");
      setFallback((e as { answerText?: string }).answerText ?? null);
    } finally {
      setSending(false);
    }
  };

  // Cmd/Ctrl+Enter sends the primary action from anywhere in the card.
  const primary = actions.find((a) => a.primary) ?? actions[0];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !disabled) {
        e.preventDefault();
        if (declining) void send({ id: "decline", label: "Declined" });
        else if (primary) void send(primary);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    if (declining) reasonRef.current?.focus();
  }, [declining]);

  return (
    <article className="card" aria-labelledby="card-title">
      <header className="card-head">
        <h1 className="card-title" id="card-title">
          {card.data.title}
        </h1>
        <span className="card-kind">{KIND_LABEL[card.kind]}</span>
      </header>
      {card.data.intro ? <p className="intro" dangerouslySetInnerHTML={{ __html: inlineMarkdown(card.data.intro) }} /> : null}

      <fieldset disabled={disabled || sending}>{props.children}</fieldset>

      {disabled ? null : (
        <footer className="footer">
          {declining ? (
            <label className="field">
              <span className="field-label">Why decline?</span>
              <textarea
                ref={reasonRef}
                className="textarea"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Tell the agent what to do instead"
                rows={2}
              />
            </label>
          ) : (
            <label className="field">
              <span className="field-label">{props.noteLabel ?? "Anything to add?"}</span>
              <textarea
                className="textarea"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Optional note for the agent"
                rows={2}
              />
            </label>
          )}
          {error ? (
            <p className="error" role="alert">
              {error}
            </p>
          ) : null}
          {fallback ? (
            <textarea
              className="textarea"
              readOnly
              rows={Math.min(10, fallback.split("\n").length + 1)}
              value={fallback}
              aria-label="Your answer, to copy into the chat"
              onFocus={(e) => e.currentTarget.select()}
            />
          ) : null}
          <div className="actions">
            <span className="status" aria-live="polite">
              {sending ? "Sending…" : props.status}
            </span>
            {declining ? (
              <>
                <button type="button" className="btn btn-quiet" onClick={() => setDeclining(false)}>
                  Back
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={sending}
                  onClick={() => void send({ id: "decline", label: "Declined" })}
                >
                  Send decline <span className="kbd">{modKey}↵</span>
                </button>
              </>
            ) : (
              <>
                <button type="button" className="btn btn-quiet" onClick={() => setDeclining(true)}>
                  Decline
                </button>
                {actions.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    className={`btn${a.primary ? " btn-primary" : ""}${a.danger ? " btn-danger" : ""}`}
                    disabled={sending}
                    onClick={() => void send(a)}
                  >
                    {a.label}
                    {a === primary ? <span className="kbd">{modKey}↵</span> : null}
                  </button>
                ))}
              </>
            )}
          </div>
        </footer>
      )}
    </article>
  );
}
