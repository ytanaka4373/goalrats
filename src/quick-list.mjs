import { goalTitleLength, MAX_GOAL_TITLE_LENGTH } from './goal-title.mjs';

export function quickListEntries(input) {
  return input.split(/\r?\n/u).map((line, i) => ({
    title: line.trim().replace(/^(?:[-–—*•●▪◦]\s*|\d+[.)](?:\s+|(?=[^\d])|$))/u, '').trim(),
    line: i + 1,
  })).filter(({ title }) => title);
}

export const parseQuickList = (input) => quickListEntries(input).map(({ title }) => title);

export function quickListOverflow(entries) {
  for (const { line, title } of entries) {
    const length = goalTitleLength(title);
    if (length > MAX_GOAL_TITLE_LENGTH) return { line, length };
  }
}
