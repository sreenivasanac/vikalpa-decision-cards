// Keeps every card and its answer on disk so a reopened thread shows the card
// as answered instead of asking again. One JSON file per card.
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { CARD_ID_PATTERN, type Answer, type Card } from "../shared/cards.js";

export type StoredCard = { card: Card; answer?: Answer };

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

  /** Saves a card. Revising a card (same id) clears its earlier answer. */
  async put(card: Card): Promise<void> {
    await this.write({ card });
  }

  /** Records the answer once; a second answer for the same card is refused. Calls for one card run one at a time. */
  async answer(cardId: string, answer: Answer): Promise<{ ok: boolean; existing?: Answer }> {
    const previous = this.locks.get(cardId) ?? Promise.resolve();
    const run = previous.then(async () => {
      const stored = await this.get(cardId);
      if (!stored) return { ok: false };
      if (stored.answer) return { ok: false, existing: stored.answer };
      await this.write({ ...stored, answer });
      return { ok: true };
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
