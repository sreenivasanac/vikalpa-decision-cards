// T3 Code integration through its own CLI: which thread this server runs in,
// sending a message into that thread as the user, opening a page in the
// thread's side browser, and finding a card's answer among the thread's messages.
// Every helper returns quietly (false / undefined) outside T3 Code.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** T3 Code sets these for every agent it runs, and MCP servers inherit them. */
export function t3ThreadId(): string | undefined {
  return process.env.T3CODE_THREAD_ID || undefined;
}

function t3Cli(): string | undefined {
  const candidates = [process.env.T3CODE_CLI_PATH, join(homedir(), ".t3", "bin", "t3")];
  return candidates.find((p): p is string => Boolean(p && existsSync(p)));
}

export function t3Available(): boolean {
  return Boolean(t3ThreadId() && t3Cli());
}

function run(args: string[], stdin?: string, timeoutMs = 20_000): Promise<string> {
  const cli = t3Cli();
  if (!cli) return Promise.reject(new Error("T3 Code CLI not found"));
  return new Promise((resolve, reject) => {
    const child = execFile(cli, args, { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) reject(new Error(`t3 ${args[0]} ${args[1]} failed: ${stderr.trim() || error.message}`));
      else resolve(stdout);
    });
    if (stdin !== undefined) {
      // A CLI that exits before reading everything breaks the pipe; reject instead of crashing the server.
      child.stdin?.on("error", (error) => reject(new Error(`t3 ${args[0]} ${args[1]}: ${error.message}`)));
      child.stdin?.end(stdin);
    }
  });
}

/** Posts `text` into the thread as the user's next message (a waiting thread takes it as the answer). */
export async function sendToThread(threadId: string, text: string): Promise<void> {
  await run(["thread", "send", threadId, "-"], text);
}

/** Opens a URL in the side browser of the thread this server runs in. */
export async function openInThreadBrowser(url: string): Promise<boolean> {
  try {
    await run(["browser", "open", url]);
    return true;
  } catch (error) {
    console.error("vikalpa:", (error as Error).message);
    return false;
  }
}

/** The footer every card answer ends with; the thread is the record of what was answered. */
export const answerFooter = (cardId: string) => `(vikalpa card ${cardId}, action `;

/** Looks through the thread's recent user messages for this card's answer. */
export async function findAnswerInThread(threadId: string, cardId: string, messages = 200): Promise<string | undefined> {
  try {
    const out = await run(["thread", "show", threadId, "--json", "--messages", String(messages)]);
    const parsed = JSON.parse(out) as { messages?: { role?: string; text?: string }[] };
    const footer = answerFooter(cardId);
    return parsed.messages?.find((m) => m.role === "user" && typeof m.text === "string" && m.text.includes(footer))?.text;
  } catch (error) {
    console.error("vikalpa:", (error as Error).message);
    return undefined;
  }
}
