// Serves static MP4 clips under /_astro/*.mp4 and /art/brand/*.mp4 with HTTP
// 206 Partial Content byte-range responses so iOS Safari/WebKit plays muted
// looping videos cleanly. Static assets alone return 200 OK without
// Accept-Ranges on Range probes like `bytes=0-1`.

export type ParsedByteRange =
  | { kind: "range"; start: number; end: number }
  | { kind: "unsatisfiable" }
  | { kind: "ignore" };

const BYTES_PREFIX_RE = /^bytes=(.*)$/i;
const RANGE_BOUNDED_RE = /^(\d+)-(\d+)$/;
const RANGE_OPEN_END_RE = /^(\d+)-$/;
const RANGE_SUFFIX_RE = /^-(\d+)$/;

/**
 * Parses a single RFC 9110 byte range. Multi-range headers and non-byte units
 * return "ignore" so callers respond with the full 200 OK representation.
 */
export function parseSingleByteRange(header: string, totalSize: number): ParsedByteRange {
  const unitMatch = BYTES_PREFIX_RE.exec(header.trim());
  if (!unitMatch) return { kind: "ignore" };
  const rawSpec = unitMatch[1] ?? "";
  if (rawSpec.includes(",")) return { kind: "ignore" };
  const spec = rawSpec.trim();
  if (totalSize <= 0) return { kind: "unsatisfiable" };

  const bounded = RANGE_BOUNDED_RE.exec(spec);
  if (bounded) {
    const start = Number(bounded[1]);
    const end = Number(bounded[2]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= totalSize) {
      return { kind: "unsatisfiable" };
    }
    return { kind: "range", start, end: Math.min(end, totalSize - 1) };
  }

  const openEnd = RANGE_OPEN_END_RE.exec(spec);
  if (openEnd) {
    const start = Number(openEnd[1]);
    if (!Number.isSafeInteger(start) || start >= totalSize) {
      return { kind: "unsatisfiable" };
    }
    return { kind: "range", start, end: totalSize - 1 };
  }

  const suffixMatch = RANGE_SUFFIX_RE.exec(spec);
  if (suffixMatch) {
    const suffix = Number(suffixMatch[1]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) {
      return { kind: "unsatisfiable" };
    }
    return { kind: "range", start: Math.max(0, totalSize - suffix), end: totalSize - 1 };
  }

  return { kind: "unsatisfiable" };
}

function stripWeak(tag: string): string {
  return tag.startsWith("W/") ? tag.slice(2) : tag;
}

function matchesIfNoneMatch(header: string, etag: string | null): boolean {
  if (!etag) return false;
  const target = stripWeak(etag.trim());
  return header
    .split(",")
    .map((part) => part.trim())
    .some((candidate) => candidate === "*" || stripWeak(candidate) === target);
}

export async function handle(request: Request, env: Env): Promise<Response> {
  const isHead = request.method === "HEAD";
  // Fetch with a clean GET (no Range or If-None-Match) so we always get the
  // full byte buffer and exact Content-Length, including for HEAD requests.
  const assetRes = await env.ASSETS.fetch(new Request(request.url, { method: "GET" }));
  if (!assetRes.ok) {
    if (isHead) {
      await assetRes.body?.cancel();
      return new Response(null, { status: assetRes.status, statusText: assetRes.statusText });
    }
    return assetRes;
  }

  const upstreamType = assetRes.headers.get("Content-Type");
  const etag = assetRes.headers.get("ETag");
  const pathname = new URL(request.url).pathname;
  const cacheControl = pathname.startsWith("/_astro/")
    ? "public, max-age=31536000, immutable"
    : "public, max-age=86400, stale-while-revalidate=604800";

  // RFC 9110 §13.2.2: If-None-Match takes precedence over If-Range/Range.
  const ifNoneMatch = request.headers.get("If-None-Match");
  if (ifNoneMatch && matchesIfNoneMatch(ifNoneMatch, etag)) {
    await assetRes.body?.cancel();
    const notModifiedHeaders = new Headers();
    notModifiedHeaders.set("Accept-Ranges", "bytes");
    if (etag) notModifiedHeaders.set("ETag", etag);
    notModifiedHeaders.set("Cache-Control", cacheControl);
    return new Response(null, { status: 304, headers: notModifiedHeaders });
  }

  const bytes = new Uint8Array(await assetRes.arrayBuffer());
  const total = bytes.byteLength;

  const headers = new Headers();
  headers.set("Content-Type", upstreamType && upstreamType.startsWith("video/") ? upstreamType : "video/mp4");
  headers.set("Accept-Ranges", "bytes");
  if (etag) headers.set("ETag", etag);
  headers.set("Cache-Control", cacheControl);

  if (isHead) {
    headers.set("Content-Length", String(total));
    return new Response(null, { status: 200, headers });
  }

  const rangeHeader = request.headers.get("Range");
  if (rangeHeader) {
    const ifRange = request.headers.get("If-Range")?.trim();
    const ifRangeValid = !ifRange || (!ifRange.startsWith("W/") && etag !== null && !etag.startsWith("W/") && ifRange === etag);
    if (ifRangeValid) {
      const parsed = parseSingleByteRange(rangeHeader, total);
      if (parsed.kind === "unsatisfiable") {
        const rangeErrorHeaders = new Headers();
        rangeErrorHeaders.set("Accept-Ranges", "bytes");
        if (etag) rangeErrorHeaders.set("ETag", etag);
        rangeErrorHeaders.set("Cache-Control", cacheControl);
        rangeErrorHeaders.set("Content-Range", `bytes */${total}`);
        return new Response(null, { status: 416, headers: rangeErrorHeaders });
      }
      if (parsed.kind === "range") {
        const slice = bytes.subarray(parsed.start, parsed.end + 1);
        headers.set("Content-Range", `bytes ${parsed.start}-${parsed.end}/${total}`);
        headers.set("Content-Length", String(slice.byteLength));
        return new Response(slice, { status: 206, headers });
      }
    }
  }

  headers.set("Content-Length", String(total));
  return new Response(bytes, { status: 200, headers });
}
