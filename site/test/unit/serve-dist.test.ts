import { describe, expect, it } from "vitest";

import { contentType, TYPES } from "../../scripts/serve-dist.mjs";

describe("serve-dist contentType", () => {
  it("maps .wasm to application/wasm", () => {
    expect(TYPES[".wasm"]).toBe("application/wasm");
    expect(contentType("/_astro/rive.abc123.wasm")).toBe("application/wasm");
    expect(contentType("/assets/RIVE.WASM")).toBe("application/wasm");
  });

  it("maps standard site asset types", () => {
    expect(contentType("/index.html")).toBe("text/html; charset=utf-8");
    expect(contentType("/_astro/page.js")).toBe("text/javascript; charset=utf-8");
    expect(contentType("/art/logo.svg")).toBe("image/svg+xml");
    expect(contentType("/art/hero.webp")).toBe("image/webp");
    expect(contentType("/site.webmanifest")).toBe("application/manifest+json");
  });

  it("falls back to application/octet-stream for unknown or missing extensions", () => {
    expect(contentType("/files/archive.bin")).toBe("application/octet-stream");
    expect(contentType("/files/README")).toBe("application/octet-stream");
  });
});
