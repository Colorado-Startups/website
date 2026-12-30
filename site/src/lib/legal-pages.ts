// Strict exclusion list for Light Side / Dark Side branding, Open State HTML
// comments, and playful footer colophon copy. Legal pages stay formal and
// neutral across every shared chrome element.
export const LEGAL_PATHS: ReadonlySet<string> = new Set([
  "/privacy/",
  "/terms/",
  "/code-of-conduct/",
]);

export function isLegalPage(pathname: string): boolean {
  const normalized = pathname.endsWith("/") ? pathname : `${pathname}/`;
  return LEGAL_PATHS.has(normalized);
}
