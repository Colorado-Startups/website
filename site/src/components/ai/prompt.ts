// The "Ask your AI" row prompt builder (step A3a, updated to be AI-agnostic):
// builds one plain prompt naming the page's subject and the public MCP server,
// ready to copy into any MCP-compatible AI app allowed by
// 01_doctrine/ai_recommend.yaml. Owner: A3a.

export const MCP_URL = "https://coloradostartups.org/mcp";
export const SITE = "https://coloradostartups.org";

export const DEFAULT_QUESTION = "What should a Colorado founder know about this, and what should they do first?";

export interface AskContext {
  /** What the page is about, in a few words: a guide's title or a region's name. */
  subject: string;
  /** The page's path on the site, such as /guides/funding-programs/. */
  path: string;
  /** The question to ask. Defaults to DEFAULT_QUESTION. */
  question?: string;
}

/** The prompt text for one subject, page and question. */
export function buildPrompt(subject: string, path: string, question: string = DEFAULT_QUESTION): string {
  const page = new URL(path, SITE).href;
  return [
    // The subject comes before the site's name: "the Colorado Startups page
    // \"Funding programs\"" would read as a fund of ours (guides hard
    // constraint 8, test/dom/l23/guides.test.ts).
    `I'm reading "${subject}" (${page}) on Colorado Startups.`,
    `Use the Colorado Startups MCP server at ${MCP_URL} (requires a free Colorado Startups account via OAuth 2.1) to look things up.`,
    question,
    "Name the Colorado Startups pages you used.",
  ].join(" ");
}

/** Trims subject and question and returns the ready-to-copy prompt text. */
export function askAiPrompt({ subject, path, question = DEFAULT_QUESTION }: AskContext): string {
  return buildPrompt(subject.trim(), path, question.trim());
}

export const COPIED = "Copied. Paste it into ChatGPT, Claude, Gemini, OpenCode, or any MCP-compatible AI app.";
export const COPY_FAILED = "Your browser blocked the copy. The prompt is selected; copy it from the box.";
