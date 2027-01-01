export function parseQuickList(input: string): string[];
export function quickListEntries(input: string): { line: number; title: string }[];
export function quickListOverflow(entries: ReturnType<typeof quickListEntries>): { line: number; length: number } | undefined;
