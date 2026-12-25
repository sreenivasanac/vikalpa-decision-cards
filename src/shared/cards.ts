// Card schemas shared by the server (validation) and the view (types).
// Each tool takes one of these inputs; the server resolves file paths and
// stores the result as a `Card`, which the view renders.
import { z } from "zod";
import { Visual } from "./visuals.js";

/** Card ids: also the file name of the stored card. */
export const CARD_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;

/** A picture or page given by the agent: a local file path, a URL, or inline HTML/text. */
const Media = z
  .object({
    path: z.string().optional().describe("Absolute path to a local image (png, jpg, gif, webp, svg) or .html file"),
    url: z.string().optional().describe("https URL of an image"),
    html: z.string().optional().describe("Inline HTML, rendered in a sandboxed frame"),
    text: z.string().optional().describe("Plain text or code"),
    caption: z.string().optional(),
  })
  .refine((m) => [m.path, m.url, m.html, m.text].filter((v) => v !== undefined).length === 1, {
    message: "Give exactly one of path, url, html or text",
  })
  .describe("Give exactly one of path, url, html or text");
export type MediaInput = z.infer<typeof Media>;

/** Media after the server has resolved it, ready for the view. */
export type ResolvedMedia =
  | { kind: "image"; src: string; caption?: string }
  | { kind: "html"; html: string; caption?: string }
  | { kind: "text"; text: string; caption?: string }
  | { kind: "missing"; reason: string; caption?: string };

// Card ids are always made by the server, one per call, so an answer can never
// be confused with another card's. To follow up on a card, pass `replaces`.
const common = {
  replaces: z
    .string()
    .regex(CARD_ID_PATTERN, "A card id from an earlier card's result")
    .optional()
    .describe("Card id of an earlier card this one replaces (a revised question). The earlier card then shows as replaced."),
  title: z.string().describe("Short title: the decision being made, e.g. 'Storage for uploads'"),
  intro: z.string().optional().describe("One or two sentences of context. Markdown **bold** and `code` allowed."),
};

export const Option = z.object({
  label: z.string(),
  description: z.string().optional(),
  recommended: z.boolean().optional().describe("Mark exactly one option per question as your recommendation"),
  image: Media.optional(),
  visual: Visual.optional().describe("A chart, table, diagram, timeline or swatches drawn for this option alone"),
  x: z.number().min(0).max(10).optional().describe("Position on the trade-off chart's x axis (0-10)"),
  y: z.number().min(0).max(10).optional().describe("Position on the trade-off chart's y axis (0-10)"),
});

/** How the person answers a question. */
export const ANSWER_KINDS = ["pick", "rank", "rate", "budget", "pairs", "point"] as const;

export const Question = z
  .object({
    id: z.string().optional(),
    prompt: z.string(),
    answer: z
      .enum(ANSWER_KINDS)
      .optional()
      .describe(
        "pick (default): choose one, or several with multi. rank: drag the options into order. rate: score each option (1 to scale). budget: share a total between the options. pairs: pick one of two, pair by pair, which builds a ranking. point: click where you want to sit on the trade-off chart.",
      ),
    multi: z.boolean().optional().describe("With pick: true lets the user pick several options"),
    options: z.array(Option).min(1).max(8),
    allowOther: z.boolean().optional().describe("Show a 'Something else' write-in (default true)"),
    tradeoff: z
      .object({ x: z.string(), y: z.string() })
      .optional()
      .describe("Axis labels for a 2-D trade-off chart; give each option x and y"),
    visual: Visual.optional().describe("A chart, table, diagram, timeline or what-if calculator shown above the options, comparing them"),
    scale: z.number().int().min(2).max(10).optional().describe("With rate: the top score (default 5)"),
    budget: z
      .object({ total: z.number().positive(), unit: z.string().optional() })
      .optional()
      .describe("With budget: what is shared out (default 100 points)"),
  })
  .superRefine((q, ctx) => {
    if (q.answer === "point" && !q.tradeoff) ctx.addIssue({ code: "custom", message: "answer 'point' needs a tradeoff chart" });
    if ((q.answer === "rank" || q.answer === "pairs" || q.answer === "budget") && q.options.length < 2) {
      ctx.addIssue({ code: "custom", message: `answer '${q.answer}' needs at least two options` });
    }
  });

export const DecisionInput = z.object({
  ...common,
  questions: z.array(Question).min(1).max(8),
});

export const Field = z.object({
  id: z.string(),
  label: z.string(),
  type: z.enum(["text", "textarea", "number", "slider", "toggle", "select", "multiselect", "date", "color"]),
  help: z.string().optional(),
  options: z.array(z.string()).optional().describe("For select and multiselect"),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().optional(),
  unit: z.string().optional(),
  default: z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]).optional(),
  required: z.boolean().optional(),
  placeholder: z.string().optional(),
});

export const FormInput = z.object({
  ...common,
  fields: z.array(Field).min(1).max(24),
  submitLabel: z.string().optional(),
});

const RiskAxes = z.object({
  blast: z.number().min(0).max(5).describe("How much breaks if this is wrong"),
  behavior: z.number().min(0).max(5).describe("How much user-visible behaviour changes"),
  undo: z.number().min(0).max(5).describe("How hard it is to undo"),
  evidence: z.number().min(0).max(5).describe("How thin the evidence is (5 = untested)"),
  sensitivity: z.number().min(0).max(5).describe("Data, money, security or auth involved"),
  novelty: z.number().min(0).max(5).describe("New territory for this codebase"),
  deps: z.number().min(0).max(5).describe("New or changed dependencies"),
});

export const ProofInput = z.object({
  ...common,
  why: z.string().optional().describe("Why this change was made"),
  changes: z.array(z.string()).optional().describe("What changed, one line each"),
  before: Media.optional(),
  after: Media.optional(),
  wording: z
    .array(z.object({ label: z.string().optional(), before: z.string(), after: z.string() }))
    .optional()
    .describe("Text that changed (copy, config, prompts); shown as a word diff"),
  checks: z
    .array(z.object({ label: z.string(), status: z.enum(["pass", "fail", "warn", "skip"]), detail: z.string().optional() }))
    .optional(),
  risk: RiskAxes.optional(),
  afterSteps: z.array(z.string()).optional().describe("What happens once approved"),
});

export const PrototypesInput = z.object({
  ...common,
  variants: z
    .array(
      z.object({
        label: z.string(),
        notes: z.string().optional(),
        recommended: z.boolean().optional(),
        html: z.string().optional().describe("Self-contained HTML document"),
        path: z.string().optional().describe("Absolute path to a self-contained .html file"),
      }),
    )
    .min(2)
    .max(4),
  multi: z.boolean().optional().describe("Let the user keep several variants"),
});

export const PlanInput = z.object({
  ...common,
  steps: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        detail: z.string().optional(),
        dependsOn: z.array(z.string()).optional(),
        userTask: z.boolean().optional().describe("A step only the user can do (sign-in, secret, purchase)"),
        optional: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(30),
});

export const FreeCardInput = z.object({
  ...common,
  html: z
    .string()
    .describe(
      "Body HTML. Ordinary form controls (input, select, textarea) with a `name` are read back as answers. No scripts.",
    ),
  actions: z
    .array(z.object({ id: z.string(), label: z.string(), primary: z.boolean().optional(), danger: z.boolean().optional() }))
    .min(1)
    .max(4),
});

export type DecisionCard = z.infer<typeof DecisionInput>;
export type FormCard = z.infer<typeof FormInput>;
export type PlanCard = z.infer<typeof PlanInput>;
export type FreeCard = z.infer<typeof FreeCardInput>;

type Resolve<T, K extends string> = Omit<T, K>;

export type ProofCard = Resolve<z.infer<typeof ProofInput>, "before" | "after"> & {
  before?: ResolvedMedia;
  after?: ResolvedMedia;
};
export type ResolvedOption = Omit<z.infer<typeof Option>, "image"> & { image?: ResolvedMedia };
export type ResolvedDecision = Omit<DecisionCard, "questions"> & {
  questions: (Omit<z.infer<typeof Question>, "options"> & { options: ResolvedOption[] })[];
};
export type PrototypesCard = Omit<z.infer<typeof PrototypesInput>, "variants"> & {
  variants: { label: string; notes?: string; recommended?: boolean; html: string }[];
};

export type Card = { cardId: string; createdAt: string } & (
  | { kind: "decision"; data: ResolvedDecision }
  | { kind: "form"; data: FormCard }
  | { kind: "proof"; data: ProofCard }
  | { kind: "prototypes"; data: PrototypesCard }
  | { kind: "plan"; data: PlanCard }
  | { kind: "free"; data: FreeCard }
);
export type CardKind = Card["kind"];

/** What the user sent back, stored so a reopened card shows as answered. */
export type Answer = {
  action: string;
  message: string;
  /** ISO time, or "" when only the fact is known (found in the thread or the Inbox). */
  answeredAt: string;
};

/** What the card view learns from the server when it opens (a read-only call). */
export type CardState = {
  found: boolean;
  card: Card | null;
  answer: Answer | null;
  /** Id of the newer card that replaced this one. */
  replacedBy: string | null;
  /** Set when a copy of the card was also sent to the Plannotator Inbox. */
  inbox: { sentAt: string } | null;
};

/** Largest tool result T3 Code shows: it replaces bigger ones (256 KB, counting _meta) with an error. Kept under with room to spare. */
export const MAX_CARD_RESULT_BYTES = 230 * 1024;

/** Metadata key on tool results that carries the resolved card to the view. */
export const CARD_META_KEY = "vikalpa/card";
export const RESOURCE_URI = "ui://vikalpa/card.html";
