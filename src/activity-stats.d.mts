import type { Checkin, Goal, Member } from './model';

export type RankedMember = { member: Member; checkins: number; achieved: number; streak: number; score: number };
export function activeStreak(checkins: Pick<Checkin, 'createdAt'>[], now?: number): number;
export function goalEffort(goals: Pick<Goal, 'id' | 'groupId'>[],
  checkins: Pick<Checkin, 'goalId' | 'groupId' | 'createdAt' | 'effortMinutes'>[], now?: number): {
  byGoal: Map<string, { effortMinutes: number; count: number; activeDays: number; streak: number; lastCheckin?: string; share: number }>;
  totalEffort: number; count: number; streak: number; goalsThisWeek: number; goalsThisMonth: number;
};
export function rankMembers(members: Member[], checkins: Checkin[], goals: Goal[], now?: number): RankedMember[];
