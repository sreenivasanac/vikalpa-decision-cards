// Browser mode: the card opened as a page in T3 Code's side browser (for agents
// whose host can't show cards inline). The server put the card in
// window.__VIKALPA__; the answer is posted back to it, and it sends the answer
// into the thread.
import { useState } from "react";
import type { Answer, Card, CardState } from "../shared/cards.js";
import { formatAnswer, type Submission } from "../shared/answer.js";
import { CardView } from "./App.js";

export type Boot = { card: Card; state: CardState; answerUrl: string };

export function Standalone({ boot }: { boot: Boot }) {
  const [answer, setAnswer] = useState<Answer | null>(boot.state.answer);

  const send = async (submission: Submission) => {
    const message = formatAnswer(boot.card, submission);
    const res = await fetch(boot.answerUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: submission.action, message }),
    });
    const body = (await res.json().catch(() => ({}))) as { answer?: Answer; error?: string };
    if (res.status === 409 && body.answer) {
      setAnswer(body.answer);
      return;
    }
    if (!res.ok || !body.answer) {
      throw Object.assign(new Error(body.error ?? "Could not send the answer to the thread. Copy it into the chat instead."), {
        answerText: message,
      });
    }
    setAnswer(body.answer);
  };

  return (
    <main className="standalone">
      <CardView card={boot.card} answer={answer} notice={{ replacedBy: boot.state.replacedBy, inbox: boot.state.inbox }} onSend={send} />
      {answer ? <p className="notice">Sent to the thread. You can close this tab.</p> : null}
    </main>
  );
}
