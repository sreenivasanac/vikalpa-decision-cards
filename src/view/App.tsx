// Connects to the MCP Apps host, loads the card from the tool result, renders
// it, and on send posts the answer into the thread as the user's next message.
import { useCallback, useEffect, useState } from "react";
import { useApp, useHostStyles, type App as McpApp } from "@modelcontextprotocol/ext-apps/react";
import { CARD_META_KEY, type Answer, type Card } from "../shared/cards.js";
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

async function loadState(app: McpApp, cardId: string): Promise<{ card: Card | null; answer: Answer | null }> {
  try {
    const res = await app.callServerTool({ name: "vikalpa_card_state", arguments: { cardId } });
    const sc = res.structuredContent as { card?: Card | null; answer?: Answer | null } | undefined;
    return { card: sc?.card ?? null, answer: sc?.answer ?? null };
  } catch {
    return { card: null, answer: null };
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
  const [loaded, setLoaded] = useState(false);

  // Hosts such as T3 Code ask the person to approve every call a card makes to
  // its server, so the card only asks the server when the tool result arrived
  // without the card (a host that drops result _meta). Answered state lives in
  // localStorage, keyed by card id.
  useEffect(() => {
    if (card || !cardId) {
      setLoaded(true);
      return;
    }
    let live = true;
    void loadState(app, cardId).then((state) => {
      if (!live) return;
      if (state.card) setCard(state.card);
      if (state.answer) setAnswer(state.answer);
      setLoaded(true);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
        // Storage can be blocked in a sandboxed frame; the card then shows as open again on reload.
      }
    },
    [app, card],
  );

  if (!card) return <p className="loading">{loaded ? "This card is no longer available." : "Loading the card…"}</p>;
  return <CardView card={card} answer={answer} onSend={send} />;
}

export function CardView({ card, answer, onSend }: { card: Card; answer: Answer | null; onSend: (s: Submission) => Promise<void> }) {
  const disabled = Boolean(answer);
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
  if (!answer) return body;
  return (
    <div className="answered">
      <div className="answered-head" role="status">
        Sent {new Date(answer.answeredAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
      </div>
      <pre>{answer.message.replace(/\n\n\(vikalpa card .*\)$/, "")}</pre>
    </div>
  );
}
