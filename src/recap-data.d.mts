import type { Goal, State } from './model';
export type CardRow = { text: string; detail?: string; mark: 'check' | 'dot' | 'arrow' | 'star' };
export type CardSection = {
  id: string; title: string; empty: string; rows: CardRow[];
  metrics?: { label: string; value: string }[];
};
export function recapSections(groupId: string, year: number, state: State): CardSection[];
export function goalSheetSection(goals: Goal[], streak: number): CardSection;
export function cardPages(section: CardSection, story: boolean): CardRow[][];
