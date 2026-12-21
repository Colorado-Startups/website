// A3a: the "Ask your AI" prompt names the page's subject, URL and public MCP
// server, without tying copy behavior to any single AI client.
import { describe, expect, it } from "vitest";

import { askAiPrompt, buildPrompt, COPIED, MCP_URL } from "../../../src/components/ai/prompt";

describe("ask-AI prompt", () => {
  it("names the subject, the page and the MCP server", () => {
    const prompt = askAiPrompt({ subject: "Funding programs", path: "/guides/funding-programs/" });
    expect(prompt).toContain('"Funding programs"');
    expect(prompt).toContain("https://coloradostartups.org/guides/funding-programs/");
    expect(prompt).toContain(MCP_URL);
  });

  it("uses the question it is given", () => {
    const prompt = askAiPrompt({ subject: "Boulder", path: "/regions/boulder/", question: "Who invests here?" });
    expect(prompt).toContain("Who invests here?");
  });

  it("trims subject and question and matches buildPrompt", () => {
    const prompt = askAiPrompt({ subject: "  Denver  ", path: "/regions/denver/", question: "  What is here?  " });
    expect(prompt).toBe(buildPrompt("Denver", "/regions/denver/", "What is here?"));
  });

  it("uses the default question when none is provided", () => {
    const prompt = askAiPrompt({ subject: "Denver", path: "/regions/denver/" });
    expect(prompt).toBe(buildPrompt("Denver", "/regions/denver/"));
  });

  it("tells visitors they can paste into any MCP-compatible AI app", () => {
    expect(COPIED).toContain("ChatGPT");
    expect(COPIED).toContain("Claude");
    expect(COPIED).toContain("Gemini");
    expect(COPIED).toContain("OpenCode");
    expect(COPIED).toContain("MCP-compatible AI app");
  });
});
