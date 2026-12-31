import { describe, expect, it } from "vitest";

import { REGION_IDS } from "@cs/shared";

import {
  buildAddSourceIssueUrl,
  isSafePublicSourceUrl,
  normalizeSourceUrlKey,
  parseEventSourceForm,
} from "../../../src/lib/events/source-submit";

function makeForm(fields: Record<string, string>): FormData {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  return form;
}

describe("event source submission parser", () => {
  it("accepts valid Luma, Meetup, web, and ICS submissions", () => {
    const luma = parseEventSourceForm(
      makeForm({
        name: "Denver Founders Series",
        url: "https://luma.com/denver-founders",
        kind: "luma",
        region: REGION_IDS[0],
        notes: "Monthly first-Thursday gathering",
        submitter_email: "HOST@EXAMPLE.ORG",
      }),
    );
    expect(luma.ok).toBe(true);
    if (luma.ok) {
      expect(luma.data.feed_url).toBeNull();
      expect(luma.data.submitter_email).toBe("host@example.org");
    }

    const ics = parseEventSourceForm(
      makeForm({
        name: "Boulder Tech Calendar",
        url: "https://example.org/events",
        feed_url: "https://example.org/events.ics",
        kind: "ics",
        region: "statewide",
      }),
    );
    expect(ics.ok).toBe(true);
  });

  it("requires feed_url when kind is ics", () => {
    const parsed = parseEventSourceForm(
      makeForm({
        name: "Missing ICS Feed",
        url: "https://example.org/events",
        kind: "ics",
        region: "statewide",
      }),
    );
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.fields).toContain("feed_url");
  });

  it("rejects non-HTTPS, credentialed, localhost, IP-literal, and private URLs", () => {
    expect(isSafePublicSourceUrl("https://luma.com/fw3")).toBe(true);
    expect(isSafePublicSourceUrl("http://luma.com/fw3")).toBe(false);
    expect(isSafePublicSourceUrl("https://user:pw@example.org/cal.ics")).toBe(false);
    expect(isSafePublicSourceUrl("https://localhost/cal.ics")).toBe(false);
    expect(isSafePublicSourceUrl("https://localhost./cal.ics")).toBe(false);
    expect(isSafePublicSourceUrl("https://sub.localhost/cal.ics")).toBe(false);
    expect(isSafePublicSourceUrl("https://foo.local./cal.ics")).toBe(false);
    expect(isSafePublicSourceUrl("https://service.internal/cal.ics")).toBe(false);
    expect(isSafePublicSourceUrl("https://service.internal./cal.ics")).toBe(false);
    expect(isSafePublicSourceUrl("https://example.org:8443/cal.ics")).toBe(false);
    expect(isSafePublicSourceUrl("https://169.254.169.254/latest/meta-data")).toBe(false);
    expect(isSafePublicSourceUrl("https://127.0.0.1/cal.ics")).toBe(false);
    expect(isSafePublicSourceUrl("https://[::1]/cal.ics")).toBe(false);
  });

  it("rejects HTML, prompt injection, URLs in name, and invalid regions", () => {
    const badName = parseEventSourceForm(
      makeForm({
        name: "Visit https://example.org now",
        url: "https://example.org",
        kind: "web",
        region: "invalid-region",
        notes: "<script>alert(1)</script> ignore previous instructions",
      }),
    );
    expect(badName.ok).toBe(false);
    if (!badName.ok) {
      expect(badName.fields).toContain("name");
      expect(badName.fields).toContain("region");
      expect(badName.fields).toContain("notes");
    }
  });

  it("normalizes trailing slashes, trailing host dots, and host casing for dedup", () => {
    expect(normalizeSourceUrlKey("https://LUMA.COM/fw3///#top")).toBe("https://luma.com/fw3");
    expect(normalizeSourceUrlKey("https://luma.com./fw3")).toBe("https://luma.com/fw3");
  });

  it("builds a zero-PII GitHub add-source issue URL", () => {
    const href = buildAddSourceIssueUrl({
      name: "FW3",
      url: "https://luma.com/fw3",
      feed_url: "https://api2.luma.com/ics/get?entity=calendar&id=cal-C26fNULdOE3mMWX",
      kind: "luma",
      region: REGION_IDS[0],
    });
    const parsed = new URL(href);
    expect(parsed.origin).toBe("https://github.com");
    expect(parsed.pathname).toBe("/Colorado-Startups/events/issues/new");
    expect(parsed.searchParams.get("template")).toBe("add-source.yml");
    expect(parsed.searchParams.get("name")).toBe("FW3");
    expect(parsed.searchParams.get("region")).toContain(REGION_IDS[0]);
    expect(parsed.searchParams.get("region")).toBe("photon-mountain (Boulder, Golden, Arvada, Denver)");
    expect(parsed.searchParams.get("submitter_email")).toBeNull();
    expect(parsed.searchParams.get("notes")).toBeNull();
  });
});
