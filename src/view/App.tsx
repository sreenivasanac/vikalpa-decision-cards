// Connects to the MCP Apps host, loads the card from the tool result, renders
// it, and on send posts the answer into the thread as the user's next message.
import { useCallback, useEffect, useState } from "react";
import { useApp, useHostStyles, type App as McpApp } from "@modelcontextprotocol/ext-apps/react";
import { CARD_META_KEY, type Answer, type Card, type CardState } from "../shared/cards.js";
import { formatAnswer, type Submission } from "../shared/answer.js";
import { Decision } from "./kinds/Decision.js";
import { Form } from "./kinds/Form.js";
import { Free } from "./kinds/Free.js";
import { Plan } from "./kinds/Plan.js";
import { Proof } from "./kinds/Proof.js";
import { Prototypes } from "./kinds/Prototypes.js";

type ToolResult = { structuredContent?: Record<string, unknown>; _meta?: Record<string, unknown>; isError?: boolean };

/** Local copy of answers, for hosts where the app-only state tool is unavailable. */
const localKey = (cardId: string) => `vikalpa:answer:${cardId}`;
function localAnswer(cardId: string): Answer | null {
  try {
    const raw = localStorage.getItem(localKey(cardId));
    return raw ? (JSON.parse(raw) as Answer) : null;
  } catch {
    return null;
  }
}

/** Asks the server about the card. The tool is read-only, so hosts such as T3 Code don't ask the person first. */
async function loadState(app: McpApp, cardId: string): Promise<CardState | null> {
  try {
    const res = await app.callServerTool({ name: "vikalpa_card_state", arguments: { cardId } });
    if (res.isError) return null;
    return (res.structuredContent as CardState | undefined) ?? null;
  } catch {
    return null;
  }
}

export function App() {
  const [result, setResult] = useState<ToolResult | null>(null);
  const [pending, setPending] = useState(false);
  const { app, error } = useApp({
    appInfo: { name: "vikalpa", version: "0.1.0" },
    capabilities: {},
    onAppCreated: (created) => {
      created.ontoolinput = () => setPending(true);
      created.ontoolresult = (r) => setResult(r as ToolResult);
    },
  });
  useHostStyles(app, app?.getHostContext());

  if (error) return <p className="loading">Could not connect to the host: {error.message}</p>;
  if (!result) return <p className="loading">{pending ? "Preparing the card…" : "Waiting for the card…"}</p>;
  if (result.isError) return <p className="loading error">The agent's card had an error. It will see the message and can try again.</p>;
  return app ? <CardHost app={app} result={result} /> : null;
}

function CardHost({ app, result }: { app: McpApp; result: ToolResult }) {
  const cardId = String(result.structuredContent?.cardId ?? "");
  const [card, setCard] = useState<Card | null>((result._meta?.[CARD_META_KEY] as Card | undefined) ?? null);
  const [answer, setAnswer] = useState<Answer | null>(() => (cardId ? localAnswer(cardId) : null));
  const [notice, setNotice] = useState<Notice>({ replacedBy: null, inbox: null });
  const [loaded, setLoaded] = useState(false);

  // The server knows what the card alone can't: an answer given on another
  // device or after a reload (it reads the thread), a newer card that replaced
  // this one, and an Inbox copy. Asked when the card opens and when it is shown again.
  useEffect(() => {
    if (!cardId) {
      setLoaded(true);
      return;
    }
    let live = true;
    // Only the newest refresh may update the card, so a slow earlier answer can't undo a later one.
    let generation = 0;
    const refresh = () => {
      const mine = ++generation;
      void loadState(app, cardId).then((state) => {
        if (!live || mine !== generation) return;
        if (state?.card) setCard((current) => current ?? state.card);
        if (state?.answer) setAnswer((current) => current ?? state.answer);
        if (state) setNotice({ replacedBy: state.replacedBy, inbox: state.inbox });
        setLoaded(true);
      });
    };
    refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [app, cardId]);

  const send = useCallback(
    async (submission: Submission) => {
      if (!card) return;
      const message = formatAnswer(card, submission);
      const res = await app.sendMessage({ role: "user", content: [{ type: "text", text: message }] });
      if (res.isError) {
        throw Object.assign(new Error("The host did not accept the answer. Copy it into the chat instead."), { answerText: message });
      }
      const saved: Answer = { action: submission.action, message, answeredAt: new Date().toISOString() };
      setAnswer(saved);
      try {
        localStorage.setItem(localKey(card.cardId), JSON.stringify(saved));
      } catch {
        // Storage can be blocked in a sandboxed frame; the server still finds the answer in the thread.
      }
    },
    [app, card],
  );

  if (!card) return <p className="loading">{loaded ? "This card is no longer available." : "Loading the card…"}</p>;
  return <CardView card={card} answer={answer} notice={notice} onSend={send} />;
}

export type Notice = Pick<CardState, "replacedBy" | "inbox">;

export function CardView({
  card,
  answer,
  notice,
  onSend,
}: {
  card: Card;
  answer: Answer | null;
  notice?: Notice;
  onSend: (s: Submission) => Promise<void>;
}) {
  const replaced = Boolean(notice?.replacedBy) && !answer;
  const disabled = Boolean(answer) || replaced;
  const body = (() => {
    switch (card.kind) {
      case "decision":
        return <Decision card={card} onSend={onSend} disabled={disabled} />;
      case "form":
        return <Form card={card} onSend={onSend} disabled={disabled} />;
      case "proof":
        return <Proof card={card} onSend={onSend} disabled={disabled} />;
      case "prototypes":
        return <Prototypes card={card} onSend={onSend} disabled={disabled} />;
      case "plan":
        return <Plan card={card} onSend={onSend} disabled={disabled} />;
      case "free":
        return <Free card={card} onSend={onSend} disabled={disabled} />;
    }
  })();
  if (answer) {
    return (
      <div className="answered">
        <div className="answered-head" role="status">
          {answer.answeredAt
            ? `Sent ${new Date(answer.answeredAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`
            : "Answered"}
        </div>
        <pre>{answer.message.replace(/\n\n\(vikalpa card .*\)$/, "")}</pre>
      </div>
    );
  }
  return (
    <>
      {replaced ? (
        <p className="notice" role="status">
          The agent replaced this card with a newer one further down the thread. Answer that one instead.
        </p>
      ) : notice?.inbox ? (
        <p className="notice" role="status">
          A copy is also in your Plannotator Inbox. Answer in either place; the first answer counts.
        </p>
      ) : null}
      {body}
    </>
  );
}
