import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import { CSP_HEADER_NAME, CSP_VALUE } from "../../worker/lib/security-headers";
import { parseSingleByteRange } from "../../worker/routes/media-range";

const BASE = "https://coloradostartups.org";
const SAMPLE_SIZE = 64;

describe("parseSingleByteRange", () => {
  it("parses bounded, open-ended, and suffix byte ranges", () => {
    expect(parseSingleByteRange("bytes=0-1", SAMPLE_SIZE)).toEqual({ kind: "range", start: 0, end: 1 });
    expect(parseSingleByteRange("BYTES=10-", SAMPLE_SIZE)).toEqual({ kind: "range", start: 10, end: 63 });
    expect(parseSingleByteRange("bytes=-8", SAMPLE_SIZE)).toEqual({ kind: "range", start: 56, end: 63 });
    expect(parseSingleByteRange("bytes=50-999", SAMPLE_SIZE)).toEqual({ kind: "range", start: 50, end: 63 });
    expect(parseSingleByteRange("bytes=-999", SAMPLE_SIZE)).toEqual({ kind: "range", start: 0, end: 63 });
  });

  it("ignores non-bytes units and multi-range headers", () => {
    expect(parseSingleByteRange("items=0-1", SAMPLE_SIZE)).toEqual({ kind: "ignore" });
    expect(parseSingleByteRange("bytes=0-1, 4-5", SAMPLE_SIZE)).toEqual({ kind: "ignore" });
  });

  it("marks out-of-bounds and malformed byte specs as unsatisfiable", () => {
    expect(parseSingleByteRange("bytes=999-1000", SAMPLE_SIZE)).toEqual({ kind: "unsatisfiable" });
    expect(parseSingleByteRange("bytes=20-10", SAMPLE_SIZE)).toEqual({ kind: "unsatisfiable" });
    expect(parseSingleByteRange("bytes=-0", SAMPLE_SIZE)).toEqual({ kind: "unsatisfiable" });
    expect(parseSingleByteRange("bytes=abc", SAMPLE_SIZE)).toEqual({ kind: "unsatisfiable" });
    expect(parseSingleByteRange("bytes=0-1", 0)).toEqual({ kind: "unsatisfiable" });
  });
});

describe("MP4 byte-range route", () => {
  it("serves full /_astro/*.mp4 with Accept-Ranges, immutable cache, and security headers", async () => {
    const res = await SELF.fetch(`${BASE}/_astro/sample.mp4`);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("video/mp4");
    expect(res.headers.get("Accept-Ranges")).toBe("bytes");
    expect(res.headers.get("Content-Length")).toBe(String(SAMPLE_SIZE));
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
    expect(res.headers.get(CSP_HEADER_NAME)).toBe(CSP_VALUE);
    const buf = new Uint8Array(await res.arrayBuffer());
    expect(buf.byteLength).toBe(SAMPLE_SIZE);
    expect(new TextDecoder().decode(buf.subarray(4, 8))).toBe("ftyp");
  });

  it("serves /art/brand/*.mp4 with 1-day stale-while-revalidate caching", async () => {
    const res = await SELF.fetch(`${BASE}/art/brand/sample.mp4`);
    expect(res.status).toBe(200);
    expect(res.headers.get("Accept-Ranges")).toBe("bytes");
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=86400, stale-while-revalidate=604800");
    expect((await res.arrayBuffer()).byteLength).toBe(SAMPLE_SIZE);
  });

  it("answers HEAD with Accept-Ranges and Content-Length and an empty body", async () => {
    const res = await SELF.fetch(`${BASE}/_astro/sample.mp4`, { method: "HEAD" });
    expect(res.status).toBe(200);
    expect(res.headers.get("Accept-Ranges")).toBe("bytes");
    expect(res.headers.get("Content-Length")).toBe(String(SAMPLE_SIZE));
    expect((await res.arrayBuffer()).byteLength).toBe(0);
  });

  it("answers the iOS Safari Range: bytes=0-1 probe with 206 Partial Content", async () => {
    const res = await SELF.fetch(`${BASE}/_astro/sample.mp4`, {
      headers: { Range: "bytes=0-1" },
    });
    expect(res.status).toBe(206);
    expect(res.headers.get("Accept-Ranges")).toBe("bytes");
    expect(res.headers.get("Content-Range")).toBe(`bytes 0-1/${SAMPLE_SIZE}`);
    expect(res.headers.get("Content-Length")).toBe("2");
    const slice = new Uint8Array(await res.arrayBuffer());
    expect([...slice]).toEqual([0, 0]);
  });

  it("serves open-ended, suffix, and clamped bounded ranges with exact byte slices", async () => {
    const openEnd = await SELF.fetch(`${BASE}/_astro/sample.mp4`, {
      headers: { Range: "bytes=10-" },
    });
    expect(openEnd.status).toBe(206);
    expect(openEnd.headers.get("Content-Range")).toBe(`bytes 10-63/${SAMPLE_SIZE}`);
    expect(openEnd.headers.get("Content-Length")).toBe("54");
    expect((await openEnd.arrayBuffer()).byteLength).toBe(54);

    const suffix = await SELF.fetch(`${BASE}/_astro/sample.mp4`, {
      headers: { Range: "bytes=-8" },
    });
    expect(suffix.status).toBe(206);
    expect(suffix.headers.get("Content-Range")).toBe(`bytes 56-63/${SAMPLE_SIZE}`);
    expect(suffix.headers.get("Content-Length")).toBe("8");
    expect([...new Uint8Array(await suffix.arrayBuffer())]).toEqual([56, 57, 58, 59, 60, 61, 62, 63]);

    const clamped = await SELF.fetch(`${BASE}/_astro/sample.mp4`, {
      headers: { Range: "bytes=50-999" },
    });
    expect(clamped.status).toBe(206);
    expect(clamped.headers.get("Content-Range")).toBe(`bytes 50-63/${SAMPLE_SIZE}`);
    expect(clamped.headers.get("Content-Length")).toBe("14");
    expect((await clamped.arrayBuffer()).byteLength).toBe(14);
  });

  it("returns 416 for unsatisfiable or inverted ranges without Content-Type", async () => {
    for (const range of ["bytes=999-1000", "bytes=20-10"]) {
      const res = await SELF.fetch(`${BASE}/_astro/sample.mp4`, {
        headers: { Range: range },
      });
      expect(res.status, range).toBe(416);
      expect(res.headers.get("Content-Range"), range).toBe(`bytes */${SAMPLE_SIZE}`);
      expect(res.headers.get("Content-Type"), range).toBeNull();
    }
  });

  it("evaluates If-None-Match before Range (304 on strong, weak, and Range+If-None-Match)", async () => {
    const initial = await SELF.fetch(`${BASE}/_astro/sample.mp4`);
    const etag = initial.headers.get("ETag");
    expect(etag).toBeTruthy();

    for (const [label, headers] of [
      ["strong", { "If-None-Match": etag! }],
      ["weak", { "If-None-Match": `W/${etag!}` }],
      ["strong with Range", { "If-None-Match": etag!, Range: "bytes=0-1" }],
    ] as const) {
      const res = await SELF.fetch(`${BASE}/_astro/sample.mp4`, { headers });
      expect(res.status, label).toBe(304);
      expect(res.headers.get("Accept-Ranges"), label).toBe("bytes");
      expect(res.headers.get("ETag"), label).toBe(etag);
      expect(res.headers.get("Content-Type"), label).toBeNull();
      expect((await res.arrayBuffer()).byteLength, label).toBe(0);
    }
  });

  it("honors strong matching If-Range (206) and ignores stale or weak If-Range (200)", async () => {
    const initial = await SELF.fetch(`${BASE}/_astro/sample.mp4`);
    const etag = initial.headers.get("ETag");
    expect(etag).toBeTruthy();

    const matched = await SELF.fetch(`${BASE}/_astro/sample.mp4`, {
      headers: { Range: "bytes=0-1", "If-Range": etag! },
    });
    expect(matched.status).toBe(206);
    expect(matched.headers.get("Content-Range")).toBe(`bytes 0-1/${SAMPLE_SIZE}`);
    expect((await matched.arrayBuffer()).byteLength).toBe(2);

    const weak = await SELF.fetch(`${BASE}/_astro/sample.mp4`, {
      headers: { Range: "bytes=0-1", "If-Range": `W/${etag!}` },
    });
    expect(weak.status).toBe(200);
    expect(weak.headers.get("Content-Length")).toBe(String(SAMPLE_SIZE));
    expect((await weak.arrayBuffer()).byteLength).toBe(SAMPLE_SIZE);

    const stale = await SELF.fetch(`${BASE}/_astro/sample.mp4`, {
      headers: { Range: "bytes=0-1", "If-Range": '"stale"' },
    });
    expect(stale.status).toBe(200);
    expect(stale.headers.get("Content-Length")).toBe(String(SAMPLE_SIZE));
    expect((await stale.arrayBuffer()).byteLength).toBe(SAMPLE_SIZE);
  });

  it("returns 404 for missing MP4 assets and 405 for POST", async () => {
    const missing = await SELF.fetch(`${BASE}/_astro/missing.mp4`);
    expect(missing.status).toBe(404);

    const post = await SELF.fetch(`${BASE}/_astro/sample.mp4`, { method: "POST" });
    expect(post.status).toBe(405);
    expect(post.headers.get("Allow")).toBe("GET, HEAD");
  });
});
