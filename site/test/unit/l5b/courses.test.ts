import { COURSE_IDS, REQUIRED_COURSES } from "@cs/shared";
import { describe, expect, it } from "vitest";

import { COURSE_MINUTES, courseLength, totalLength } from "../../../src/components/positions/courses";

// L5b (#146): LinkedIn Learning, Hugging Face, and Microsoft Learn course
// lengths, as each course's page lists them (read 2026-12-10).

describe("course lengths", () => {
  it("has a length for every course a seat can need", () => {
    for (const id of COURSE_IDS) expect(COURSE_MINUTES[id], id).toBeGreaterThan(0);
  });

  it("reads as each provider writes it", () => {
    expect(courseLength(COURSE_MINUTES["linkedin-microsoft-genai"])).toBe("4 hours");
    expect(courseLength(COURSE_MINUTES["huggingface-mcp-unit-1"])).toBe("3 hours");
    expect(courseLength(COURSE_MINUTES["github-contribute-open-source"])).toBe("27 minutes");
    expect(courseLength(COURSE_MINUTES["github-mcp-server"])).toBe("35 minutes");
    expect(courseLength(243)).toBe("4 hours 3 minutes");
    expect(courseLength(90)).toBe("1.5 hours");
  });

  it("totals a seat's courses to the nearest hour", () => {
    expect(totalLength(REQUIRED_COURSES["slack-community-lead"])).toBe("about 8 hours");
    expect(totalLength(REQUIRED_COURSES["photon-mountain-connector"])).toBe("about 8 hours");
    expect(totalLength(["github-mcp-server"])).toBe("about 1 hour");
  });
});
