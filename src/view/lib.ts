// Small view helpers: word diff for wording changes, HTML sanitising for free
// cards, and inline markdown (bold, code) for intros.

/** Word-level diff (LCS) of two strings; returns runs tagged same/del/ins. */
export function wordDiff(before: string, after: string): { type: "same" | "del" | "ins"; text: string }[] {
  const a = before.split(/(\s+)/);
  const b = after.split(/(\s+)/);
  // Cap the table so a huge paste cannot freeze the card.
  if (a.length * b.length > 400_000) {
    return [
      { type: "del", text: before },
      { type: "ins", text: after },
    ];
  }
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const out: { type: "same" | "del" | "ins"; text: string }[] = [];
  const push = (type: "same" | "del" | "ins", text: string) => {
    const last = out[out.length - 1];
    if (last && last.type === type) last.text += text;
    else out.push({ type, text });
  };
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push("same", a[i]!);
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      push("del", a[i++]!);
    } else {
      push("ins", b[j++]!);
    }
  }
  while (i < a.length) push("del", a[i++]!);
  while (j < b.length) push("ins", b[j++]!);
  return out;
}

const BLOCKED_TAGS = ["script", "iframe", "object", "embed", "link", "meta", "base", "frame", "frameset", "form"];

/**
 * Strips scripts, frames, event handlers and javascript: URLs from agent HTML.
 * Forms are unwrapped (their controls stay) because the card is the form.
 */
export function sanitizeHtml(html: string): string {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const root = doc.body.firstElementChild as HTMLElement;
  for (const tag of BLOCKED_TAGS) {
    root.querySelectorAll(tag).forEach((el) => {
      if (tag === "form") el.replaceWith(...Array.from(el.childNodes));
      else el.remove();
    });
  }
  root.querySelectorAll("*").forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      // Browsers drop tabs, newlines and control characters inside URLs, so compare without them.
      const value = attr.value.replace(/[\u0000-\u0020\u007f-\u009f]/g, "").toLowerCase();
      if (name.startsWith("on")) el.removeAttribute(attr.name);
      else if (["href", "src", "action", "formaction", "xlink:href"].includes(name) && /^(javascript|vbscript|data):/.test(value) && !(name === "src" && value.startsWith("data:image/"))) {
        el.removeAttribute(attr.name);
      }
    }
  });
  return root.innerHTML;
}

/** Inline markdown: **bold**, `code`. Returns safe HTML. */
export function inlineMarkdown(text: string): string {
  const escaped = text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return escaped
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}

export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export const modKey = isMac ? "⌘" : "Ctrl";
