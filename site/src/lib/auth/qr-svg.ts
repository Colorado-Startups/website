// Zero-dependency ISO/IEC 18004 QR Code SVG generator (Byte mode, ECC Level M,
// Versions 1 through 10, up to 213 UTF-8 bytes) for local TOTP enrollment URIs.
// Never sends secrets to external QR services and creates SVG DOM nodes directly
// without innerHTML so strict CSP stays intact.

interface VersionSpec {
  version: number;
  maxBytes: number;
  totalCodewords: number;
  ecPerBlock: number;
  g1Blocks: number;
  g1Data: number;
  g2Blocks: number;
  g2Data: number;
  align: readonly number[];
  remainder: number;
}

// ISO/IEC 18004 Table 9 (ECC Level M) and Annex E alignment pattern coordinates.
const VERSION_SPECS: readonly VersionSpec[] = [
  { version: 1, maxBytes: 14, totalCodewords: 26, ecPerBlock: 10, g1Blocks: 1, g1Data: 16, g2Blocks: 0, g2Data: 0, align: [], remainder: 0 },
  { version: 2, maxBytes: 26, totalCodewords: 44, ecPerBlock: 16, g1Blocks: 1, g1Data: 28, g2Blocks: 0, g2Data: 0, align: [6, 18], remainder: 7 },
  { version: 3, maxBytes: 42, totalCodewords: 70, ecPerBlock: 26, g1Blocks: 1, g1Data: 44, g2Blocks: 0, g2Data: 0, align: [6, 22], remainder: 7 },
  { version: 4, maxBytes: 62, totalCodewords: 100, ecPerBlock: 18, g1Blocks: 2, g1Data: 32, g2Blocks: 0, g2Data: 0, align: [6, 26], remainder: 7 },
  { version: 5, maxBytes: 84, totalCodewords: 134, ecPerBlock: 24, g1Blocks: 2, g1Data: 43, g2Blocks: 0, g2Data: 0, align: [6, 30], remainder: 7 },
  { version: 6, maxBytes: 106, totalCodewords: 172, ecPerBlock: 16, g1Blocks: 4, g1Data: 27, g2Blocks: 0, g2Data: 0, align: [6, 34], remainder: 7 },
  { version: 7, maxBytes: 122, totalCodewords: 196, ecPerBlock: 18, g1Blocks: 4, g1Data: 31, g2Blocks: 0, g2Data: 0, align: [6, 22, 38], remainder: 0 },
  { version: 8, maxBytes: 152, totalCodewords: 242, ecPerBlock: 22, g1Blocks: 2, g1Data: 38, g2Blocks: 2, g2Data: 39, align: [6, 24, 42], remainder: 0 },
  { version: 9, maxBytes: 180, totalCodewords: 292, ecPerBlock: 22, g1Blocks: 3, g1Data: 36, g2Blocks: 2, g2Data: 37, align: [6, 26, 46], remainder: 0 },
  { version: 10, maxBytes: 213, totalCodewords: 346, ecPerBlock: 26, g1Blocks: 4, g1Data: 43, g2Blocks: 1, g2Data: 44, align: [6, 28, 50], remainder: 0 },
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255]!;
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i]!;
    for (let j = 0; j < poly.length; j += 1) {
      next[j]! ^= poly[j]!;
      next[j + 1]! ^= gfMul(poly[j]!, factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i]! ^ rem[0]!;
    rem.copyWithin(0, 1);
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j += 1) {
        rem[j]! ^= gfMul(gen[j + 1]!, factor);
      }
    }
  }
  return rem;
}

function bchEncode(data: number, poly: number, dataBits: number, totalBits: number): number {
  const shift = totalBits - dataBits;
  let rem = data << shift;
  for (let i = totalBits - 1; i >= shift; i -= 1) {
    if ((rem >> i) & 1) {
      rem ^= poly << (i - shift);
    }
  }
  return (data << shift) | rem;
}

function encodeDataCodewords(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const dataCount = spec.g1Blocks * spec.g1Data + spec.g2Blocks * spec.g2Data;
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i -= 1) {
      bits.push((val >> i) & 1);
    }
  };

  // Mode indicator 0100 = Byte mode.
  pushBits(0b0100, 4);
  const countBits = spec.version >= 10 ? 16 : 8;
  pushBits(bytes.length, countBits);
  for (let i = 0; i < bytes.length; i += 1) {
    pushBits(bytes[i]!, 8);
  }

  const maxBits = dataCount * 8;
  const termLen = Math.min(4, maxBits - bits.length);
  pushBits(0, termLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = new Uint8Array(dataCount);
  let byteIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j += 1) b = (b << 1) | bits[i + j]!;
    codewords[byteIdx++] = b;
  }
  let padToggle = 0;
  while (byteIdx < dataCount) {
    codewords[byteIdx++] = padToggle === 0 ? 0xec : 0x11;
    padToggle ^= 1;
  }
  return codewords;
}

function interleaveCodewords(data: Uint8Array, spec: VersionSpec): Uint8Array {
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (let i = 0; i < spec.g1Blocks; i += 1) {
    const block = data.subarray(offset, offset + spec.g1Data);
    dataBlocks.push(block);
    ecBlocks.push(rsComputeEc(block, spec.ecPerBlock));
    offset += spec.g1Data;
  }
  for (let i = 0; i < spec.g2Blocks; i += 1) {
    const block = data.subarray(offset, offset + spec.g2Data);
    dataBlocks.push(block);
    ecBlocks.push(rsComputeEc(block, spec.ecPerBlock));
    offset += spec.g2Data;
  }

  const maxDataLen = Math.max(spec.g1Data, spec.g2Data);
  const out = new Uint8Array(spec.totalCodewords);
  let outIdx = 0;
  for (let col = 0; col < maxDataLen; col += 1) {
    for (const block of dataBlocks) {
      if (col < block.length) out[outIdx++] = block[col]!;
    }
  }
  for (let col = 0; col < spec.ecPerBlock; col += 1) {
    for (const ec of ecBlocks) {
      out[outIdx++] = ec[col]!;
    }
  }
  return out;
}

function createMatrix(size: number): { modules: boolean[][]; reserved: boolean[][] } {
  const modules: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const reserved: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  return { modules, reserved };
}

function setFunc(
  modules: boolean[][],
  reserved: boolean[][],
  r: number,
  c: number,
  val: boolean,
): void {
  modules[r]![c] = val;
  reserved[r]![c] = true;
}

function drawFinder(modules: boolean[][], reserved: boolean[][], row: number, col: number): void {
  const size = modules.length;
  for (let dy = -1; dy <= 7; dy += 1) {
    for (let dx = -1; dx <= 7; dx += 1) {
      const r = row + dy;
      const c = col + dx;
      if (r < 0 || r >= size || c < 0 || c >= size) continue;
      const inOuter = dy >= 0 && dy <= 6 && dx >= 0 && dx <= 6;
      const dark =
        inOuter &&
        (dy === 0 || dy === 6 || dx === 0 || dx === 6 || (dy >= 2 && dy <= 4 && dx >= 2 && dx <= 4));
      setFunc(modules, reserved, r, c, dark);
    }
  }
}

function drawAlignment(modules: boolean[][], reserved: boolean[][], centerR: number, centerC: number): void {
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      const dist = Math.max(Math.abs(dx), Math.abs(dy));
      setFunc(modules, reserved, centerR + dy, centerC + dx, dist !== 1);
    }
  }
}

function reserveFormatAndVersion(modules: boolean[][], reserved: boolean[][], version: number): void {
  const size = modules.length;
  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      setFunc(modules, reserved, 8, i, false);
      setFunc(modules, reserved, i, 8, false);
    }
  }
  for (let i = 0; i < 8; i += 1) {
    setFunc(modules, reserved, 8, size - 1 - i, false);
    setFunc(modules, reserved, size - 1 - i, 8, false);
  }
  // Dark module per ISO/IEC 18004 Section 7.9.
  setFunc(modules, reserved, size - 8, 8, true);

  if (version >= 7) {
    const bits = bchEncode(version, 0x1f25, 6, 18);
    for (let i = 0; i < 18; i += 1) {
      const dark = ((bits >> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunc(modules, reserved, b, a, dark);
      setFunc(modules, reserved, a, b, dark);
    }
  }
}

function writeFormatInfo(modules: boolean[][], maskId: number): void {
  const size = modules.length;
  // ECC Level M indicator = 00.
  const bits = bchEncode(maskId, 0x537, 5, 15) ^ 0x5412;
  for (let i = 0; i < 15; i += 1) {
    const dark = ((bits >> i) & 1) === 1;
    // First copy (top-left): bits 0..5 -> (0..5, 8), bit 6 -> (7, 8), bit 7 -> (8, 8),
    // bit 8 -> (8, 7), bits 9..14 -> (8, 5..0).
    if (i < 6) modules[i]![8] = dark;
    else if (i === 6) modules[7]![8] = dark;
    else if (i === 7) modules[8]![8] = dark;
    else if (i === 8) modules[8]![7] = dark;
    else modules[8]![14 - i] = dark;

    // Second copy (top-right + bottom-left): bits 0..7 -> (8, size-1..size-8),
    // bits 8..14 -> (size-7..size-1, 8). Preserves dark module at (size-8, 8).
    if (i < 8) modules[8]![size - 1 - i] = dark;
    else modules[size - 15 + i]![8] = dark;
  }
}

function maskBit(maskId: number, r: number, c: number): boolean {
  switch (maskId) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function penaltyScore(modules: boolean[][]): number {
  const size = modules.length;
  let score = 0;

  // Rule 1: runs of 5+ identical modules in rows and columns.
  for (let r = 0; r < size; r += 1) {
    let runLen = 1;
    for (let c = 1; c < size; c += 1) {
      if (modules[r]![c] === modules[r]![c - 1]) {
        runLen += 1;
        if (runLen === 5) score += 3;
        else if (runLen > 5) score += 1;
      } else {
        runLen = 1;
      }
    }
  }
  for (let c = 0; c < size; c += 1) {
    let runLen = 1;
    for (let r = 1; r < size; r += 1) {
      if (modules[r]![c] === modules[r - 1]![c]) {
        runLen += 1;
        if (runLen === 5) score += 3;
        else if (runLen > 5) score += 1;
      } else {
        runLen = 1;
      }
    }
  }

  // Rule 2: 2x2 solid blocks.
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = modules[r]![c];
      if (v === modules[r]![c + 1] && v === modules[r + 1]![c] && v === modules[r + 1]![c + 1]) {
        score += 3;
      }
    }
  }

  // Rule 4: dark module balance around 50%.
  let darkCount = 0;
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (modules[r]![c]) darkCount += 1;
    }
  }
  const percent = (darkCount * 100) / (size * size);
  score += Math.floor(Math.abs(percent - 50) / 5) * 10;

  return score;
}

export function encodeQrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const spec = VERSION_SPECS.find((s) => bytes.length <= s.maxBytes);
  if (!spec) {
    throw new Error(`QR payload exceeds ${VERSION_SPECS[VERSION_SPECS.length - 1]!.maxBytes} UTF-8 bytes.`);
  }

  const size = 17 + spec.version * 4;
  const data = encodeDataCodewords(bytes, spec);
  const stream = interleaveCodewords(data, spec);
  const bitLen = stream.length * 8 + spec.remainder;

  const { modules: base, reserved } = createMatrix(size);
  drawFinder(base, reserved, 0, 0);
  drawFinder(base, reserved, 0, size - 7);
  drawFinder(base, reserved, size - 7, 0);

  for (let i = 8; i < size - 8; i += 1) {
    setFunc(base, reserved, 6, i, i % 2 === 0);
    setFunc(base, reserved, i, 6, i % 2 === 0);
  }

  for (const r of spec.align) {
    for (const c of spec.align) {
      const inTopLeft = r < 9 && c < 9;
      const inTopRight = r < 9 && c > size - 10;
      const inBottomLeft = r > size - 10 && c < 9;
      if (!inTopLeft && !inTopRight && !inBottomLeft) {
        drawAlignment(base, reserved, r, c);
      }
    }
  }

  reserveFormatAndVersion(base, reserved, spec.version);

  // Place data bits in upward/downward zig-zag column pairs skipping col 6.
  const dataBits: boolean[] = new Array(bitLen);
  for (let i = 0; i < stream.length * 8; i += 1) {
    dataBits[i] = ((stream[i >> 3]! >> (7 - (i & 7))) & 1) === 1;
  }
  for (let i = stream.length * 8; i < bitLen; i += 1) {
    dataBits[i] = false;
  }

  let bitIdx = 0;
  let goingUp = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col = 5;
    for (let step = 0; step < size; step += 1) {
      const r = goingUp ? size - 1 - step : step;
      for (const dc of [0, -1]) {
        const c = col + dc;
        if (c < 0 || reserved[r]![c]) continue;
        base[r]![c] = bitIdx < bitLen ? dataBits[bitIdx++]! : false;
      }
    }
    goingUp = !goingUp;
  }

  let bestMask = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  let bestMatrix: boolean[][] = base;

  for (let maskId = 0; maskId < 8; maskId += 1) {
    const candidate = base.map((row, r) =>
      row.map((val, c) => (reserved[r]![c] ? val : maskBit(maskId, r, c) ? !val : val)),
    );
    writeFormatInfo(candidate, maskId);
    const score = penaltyScore(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestMask = maskId;
      bestMatrix = candidate;
    }
  }

  writeFormatInfo(bestMatrix, bestMask);
  return bestMatrix;
}

const SVG_NS = "http://www.w3.org/2000/svg";

export function renderQrSvgElement(
  text: string,
  label = "Authenticator setup QR code",
): SVGSVGElement {
  const matrix = encodeQrMatrix(text);
  const quiet = 4;
  const dim = matrix.length + quiet * 2;

  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${dim} ${dim}`);
  svg.setAttribute("width", "208");
  svg.setAttribute("height", "208");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", label);
  svg.setAttribute("shape-rendering", "crispEdges");

  const bg = document.createElementNS(SVG_NS, "rect");
  bg.setAttribute("width", String(dim));
  bg.setAttribute("height", String(dim));
  bg.setAttribute("fill", "#ffffff");
  svg.appendChild(bg);

  let d = "";
  for (let r = 0; r < matrix.length; r += 1) {
    const row = matrix[r]!;
    for (let c = 0; c < row.length; c += 1) {
      if (row[c]) {
        d += `M${c + quiet},${r + quiet}h1v1h-1z`;
      }
    }
  }

  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", d);
  path.setAttribute("fill", "#000000");
  svg.appendChild(path);

  return svg;
}
