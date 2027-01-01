export const categories = ['Travel', 'Health', 'Career', 'Creative', 'Relationships', 'Money', 'Fun'] as const;
export const statuses = {
  not_started: 'Not started',
  in_progress: 'In progress',
  achieved: 'Achieved',
  rolled_over: 'Rolled over',
} as const;
export const cheers = ['🎉', '🔥', '❤️'] as const;
export type Category = typeof categories[number];
export type Status = keyof typeof statuses;
export type Cheer = typeof cheers[number];
export type Member = { id: string; name: string; avatarColor: string; initials: string; signedInOnly?: boolean; avatarUrl?: string };
export type Visibility = 'private' | 'public';
export type Group = { id: string; name: string; emoji: string; color: string; description: string; memberIds: string[]; createdAt: string; visibility: Visibility; accountOwned?: boolean; imageUrl?: string };
export type Goal = {
  id: string; groupId: string; authorId: string; year: number; title: string; notes: string;
  category: Category; status: Status; reactions: Record<Cheer, number>;
  yearEndNote?: string; rolloverId?: string; photoUrl?: string; copyLink?: string; createdAt: string; updatedAt: string;
};
export type CheckinComment = { id: string; authorId: string; text: string; createdAt: string };
export type Checkin = {
  id: string; groupId: string; authorId: string; goalId?: string; goalIds?: string[]; batchId?: string; title: string; notes: string;
  photoUrl?: string; effortMinutes?: number; createdAt: string; reactions: Record<Cheer, number>; comments: CheckinComment[];
};
export type UnexpectedMoment = { id: string; groupId: string; year: number; text: string };
export type State = { members: Member[]; groups: Group[]; goals: Goal[]; checkins: Checkin[]; unexpectedMoments: UnexpectedMoment[] };
export type Mutation = (path: string, method: string, body?: object) => Promise<State>;
export const yearOptions = (state: State, ...extra: number[]) => [...new Set([2026, 2027, ...state.goals.map((goal) => goal.year), ...extra])].sort((a, b) => a - b);
export const completion = (total: number, achieved: number) => total ? Math.round(achieved / total * 100) : 0;
export const hasRolloverCopy = (copies: Goal[], goals: Goal[]) =>
  copies.some((goal) => goal.status === 'rolled_over' && goals.some((item) => item.id === goal.rolloverId));
