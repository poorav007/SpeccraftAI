/**
 * Resolves a validation error/warning path or line to a 1-based line number in the spec text.
 */
export function locateSpecIssueLine(docText = "", issue = {}) {
  if (!docText) return 1;
  const lines = docText.split("\n");
  if (Number.isInteger(issue.line) && issue.line >= 1 && issue.line <= lines.length) {
    return issue.line;
  }

  const rawPath = String(issue.path || "").trim();
  if (!rawPath || rawPath === "root") return 1;

  const candidates = [];
  const pathMatch = rawPath.match(/\/[^\s.]+/);
  if (pathMatch) candidates.push(pathMatch[0]);
  const refMatch = rawPath.match(/schemas[./]([A-Za-z0-9_]+)/);
  if (refMatch) candidates.push(refMatch[1]);
  const tokens = rawPath
    .replace(/^#\//, "")
    .split(/[./]/)
    .map((t) => t.trim())
    .filter((t) => t && t !== "paths" && t !== "components" && t !== "schemas");
  candidates.push(...tokens);

  for (const candidate of candidates) {
    const idx = lines.findIndex((line) => line.includes(candidate));
    if (idx !== -1) return idx + 1;
  }
  return 1;
}
