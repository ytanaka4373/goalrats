export function quickListEntries(input) {
  return input.split(/\r?\n/u).map((line, i) => ({
    title: line.trim().replace(/^(?:[-–—*•●▪◦]\s*|\d+[.)](?:\s+|(?=[^\d])|$))/u, '').trim(),
    line: i + 1,
  })).filter(({ title }) => title);
}

export const parseQuickList = (input) => quickListEntries(input).map(({ title }) => title);
