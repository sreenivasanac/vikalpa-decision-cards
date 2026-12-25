// Keeps every card and its answer on disk so a reopened thread shows the card
// as answered instead of asking again. One JSON file per card.
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { CARD_ID_PATTERN, type Answer, type Card } from "../shared/cards.js";

export type StoredCard = {
  card: Card;
  answer?: Answer;
  /** The tool input as the agent gave it, kept so the card can also be sent to the Inbox later. */
  input?: unknown;
  replacedBy?: string;
  /** Set once a copy went to the Plannotator Inbox. */
  inbox?: { messageId: string; sentAt: string; resolved?: boolean };
};

export class CardStore {
  constructor(readonly dir: string = defaultDir()) {}

  private file(cardId: string): string {
    if (!CARD_ID_PATTERN.test(cardId)) throw new Error(`invalid card id: ${cardId}`);
    return join(this.dir, `${cardId}.json`);
  }

  async get(cardId: string): Promise<StoredCard | undefined> {
    try {
      return JSON.parse(await readFile(this.file(cardId), "utf8")) as StoredCard;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
  }

  /** Saves a new card. Ids are made by the server, so this never overwrites another card. */
  async put(card: Card, input?: unknown): Promise<void> {
    await this.write({ card, input });
  }

  /** Records the answer once; a second answer for the same card is refused. */
  async answer(cardId: string, answer: Answer): Promise<{ ok: boolean; existing?: Answer }> {
    let result: { ok: boolean; existing?: Answer } = { ok: false };
    await this.update(cardId, (stored) => {
      if (stored.answer) {
        result = { ok: false, existing: stored.answer };
        return undefined;
      }
      result = { ok: true };
      return { ...stored, answer };
    });
    return result;
  }

  /** Changes a stored card; `change` returns the new record, or undefined to leave it. Calls for one card run one at a time. */
  async update(cardId: string, change: (stored: StoredCard) => StoredCard | undefined): Promise<StoredCard | undefined> {
    const previous = this.locks.get(cardId) ?? Promise.resolve();
    const run = previous.then(async () => {
      const stored = await this.get(cardId);
      if (!stored) return undefined;
      const next = change(stored);
      if (next) await this.write(next);
      return next ?? stored;
    });
    const settled = run.then(() => undefined, () => undefined);
    this.locks.set(cardId, settled);
    void settled.then(() => {
      if (this.locks.get(cardId) === settled) this.locks.delete(cardId);
    });
    return run;
  }

  private readonly locks = new Map<string, Promise<void>>();

  private async write(stored: StoredCard): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const target = this.file(stored.card.cardId);
    const temp = `${target}.${process.pid}.${randomUUID()}.tmp`;
    await writeFile(temp, JSON.stringify(stored), { mode: 0o600 });
    await rename(temp, target);
  }
}

function defaultDir(): string {
  return process.env.VIKALPA_HOME ? join(process.env.VIKALPA_HOME, "cards") : join(homedir(), ".vikalpa", "cards");
}
