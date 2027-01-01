import type { Checkin, Goal, Member } from './model';

export type RankedMember = { member: Member; checkins: number; achieved: number; streak: number; score: number };
export function activeStreak(checkins: Pick<Checkin, 'createdAt'>[], now?: number): number;
export function goalEffort(goals: Goal[], checkins: Checkin[], now?: number): {
  rows: { copies: Goal[]; effortMinutes: number; count: number; streak: number; share: number }[];
  totalEffort: number; count: number; streak: number; shareByMinutes: boolean;
};
export function rankMembers(members: Member[], checkins: Checkin[], goals: Goal[], now?: number): RankedMember[];
