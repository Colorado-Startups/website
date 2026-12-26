// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { encodeQrMatrix, renderQrSvgElement } from "../../../src/lib/auth/qr-svg";

function hasFinderPattern(matrix: boolean[][], row: number, col: number): boolean {
  for (let dy = 0; dy < 7; dy += 1) {
    for (let dx = 0; dx < 7; dx += 1) {
      const expected =
        dy === 0 || dy === 6 || dx === 0 || dx === 6 || (dy >= 2 && dy <= 4 && dx >= 2 && dx <= 4);
      if (matrix[row + dy]?.[col + dx] !== expected) return false;
    }
  }
  return true;
}

describe("local QR SVG generator (otpauth URIs)", () => {
  it("encodes short and typical otpauth URIs into square ISO/IEC 18004 matrices with 3 finder patterns", () => {
    const uris = [
      "otpauth://totp/CS:a@b.co?secret=JBSWY3DPEHPK3PXP",
      "otpauth://totp/Colorado%20Startups:founder%40coloradostartups.org?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Colorado%20Startups&algorithm=SHA1&digits=6&period=30",
    ];

    for (const uri of uris) {
      const m = encodeQrMatrix(uri);
      const size = m.length;
      expect(size).toBeGreaterThanOrEqual(21);
      expect((size - 17) % 4).toBe(0);
      expect(m.every((row) => row.length === size)).toBe(true);
      expect(hasFinderPattern(m, 0, 0)).toBe(true);
      expect(hasFinderPattern(m, 0, size - 7)).toBe(true);
      expect(hasFinderPattern(m, size - 7, 0)).toBe(true);
      // Dark module at (size - 8, 8).
      expect(m[size - 8]?.[8]).toBe(true);
      // Timing patterns preserved at row 6 and column 6.
      for (let i = 8; i < size - 8; i += 1) {
        expect(m[6]?.[i]).toBe(i % 2 === 0);
        expect(m[i]?.[6]).toBe(i % 2 === 0);
      }
      // Both copies of the 15-bit format information match identically.
      const copy1: boolean[] = [];
      const copy2: boolean[] = [];
      for (let i = 0; i < 15; i += 1) {
        if (i < 6) copy1.push(Boolean(m[i]?.[8]));
        else if (i === 6) copy1.push(Boolean(m[7]?.[8]));
        else if (i === 7) copy1.push(Boolean(m[8]?.[8]));
        else if (i === 8) copy1.push(Boolean(m[8]?.[7]));
        else copy1.push(Boolean(m[8]?.[14 - i]));

        if (i < 8) copy2.push(Boolean(m[8]?.[size - 1 - i]));
        else copy2.push(Boolean(m[size - 15 + i]?.[8]));
      }
      expect(copy1).toEqual(copy2);
    }
  });

  it("renders an accessible SVG with quiet zone rect and single dark path", () => {
    const uri = "otpauth://totp/Colorado%20Startups:test%40example.org?secret=JBSWY3DPEHPK3PXP&issuer=Colorado%20Startups";
    const svg = renderQrSvgElement(uri, "Scan TOTP code");
    expect(svg.tagName.toLowerCase()).toBe("svg");
    expect(svg.getAttribute("role")).toBe("img");
    expect(svg.getAttribute("aria-label")).toBe("Scan TOTP code");
    expect(svg.querySelector("rect")?.getAttribute("fill")).toBe("#ffffff");
    const pathD = svg.querySelector("path")?.getAttribute("d") ?? "";
    expect(pathD.startsWith("M")).toBe(true);
    expect(pathD.length).toBeGreaterThan(100);
  });

  it("throws cleanly on payloads exceeding version 10 capacity", () => {
    expect(() => encodeQrMatrix("x".repeat(220))).toThrow(/exceeds/i);
  });
});
