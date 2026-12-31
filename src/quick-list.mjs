export function parseQuickList(input) {
  return input.split(/\r?\n/u).map((line) => line.trim().replace(/^(?:[-–—*•●▪◦]\s*|\d+[.)]\s+)/u, '').trim()).filter(Boolean);
}
