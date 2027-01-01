import { activeStreak } from '../src/activity-stats.mjs';
import { goalClusters } from '../src/shared-goals.mjs';

const dayMs = 86_400_000;
const dayOf = (date) => Math.floor(Date.parse(date) / dayMs);
const dayLabel = (day) => new Date(day * dayMs).toISOString().slice(0, 10);
const ratio = (value, total) => total ? Math.round(100 * value / total) : 0;
const average = (value, total) => total ? Math.round(10 * value / total) / 10 : 0;

export const clientEvents = ['annualRecapOpens', 'storyDownloads', 'postDownloads', 'canvaClicks', 'walkthroughRuns'];
const eventKeys = ['quickListSaves', 'photoCheckins', 'profilePhotoUploads', 'groupPhotoUploads', ...clientEvents];

export const countEvent = (state, event) => ({
  ...state, featureEvents: { ...state.featureEvents, [event]: (state.featureEvents?.[event] ?? 0) + 1 },
});

export const resetFeatureEvents = (state) => ({
  ...state, featureEvents: Object.fromEntries(eventKeys.map((key) => [key, 0])),
});

export function metricsSnapshot(state, now = Date.now()) {
  const today = Math.floor(now / dayMs);
  const trend = Array.from({ length: 7 }, (_, i) => ({ day: dayLabel(today - 6 + i), goals: 0, checkins: 0, signups: 0 }));
  const active = new Map();
  const checkinsByAuthor = new Map();
  const activeGroups = new Set();
  const byGroup = new Map(state.groups.map((group) => [group.id, {
    name: group.name, visibility: group.visibility, members: group.memberIds.length, goals: 0, achieved: 0, checkins: 0,
  }]));
  const statuses = { not_started: 0, in_progress: 0, achieved: 0, rolled_over: 0 };
  const categories = { Travel: 0, Health: 0, Career: 0, Creative: 0, Relationships: 0, Money: 0, Fun: 0 };
  const tally = (day, key) => { const row = trend[day - today + 6]; if (row) row[key]++; };
  function activity({ authorId, createdAt }, groupId, key) {
    const day = dayOf(createdAt);
    if (key) tally(day, key);
    if (!(day >= today - 29 && day <= today)) return;
    activeGroups.add(groupId);
    const row = active.get(authorId) ?? { latest: day, actions: 0 };
    row.latest = Math.max(day, row.latest);
    row.actions++;
    active.set(authorId, row);
  }
  let cheers = 0, comments = 0, photos = 0, notes = 0;
  const countCheers = (item) => Object.values(item.reactions ?? {}).reduce((sum, count) => sum + count, 0);
  for (const goal of state.goals) {
    activity(goal, goal.groupId, 'goals');
    if (Object.hasOwn(statuses, goal.status)) statuses[goal.status]++;
    if (Object.hasOwn(categories, goal.category)) categories[goal.category]++;
    const group = byGroup.get(goal.groupId);
    if (group) { group.goals++; if (goal.status === 'achieved') group.achieved++; }
    if (goal.yearEndNote) notes++;
    cheers += countCheers(goal);
  }
  for (const checkin of state.checkins) {
    activity(checkin, checkin.groupId, 'checkins');
    const group = byGroup.get(checkin.groupId);
    if (group) group.checkins++;
    if (checkin.photoUrl) photos++;
    cheers += countCheers(checkin);
    for (const comment of checkin.comments ?? []) { activity(comment, checkin.groupId); comments++; }
    const items = checkinsByAuthor.get(checkin.authorId) ?? [];
    items.push(checkin);
    checkinsByAuthor.set(checkin.authorId, items);
  }
  const groups = [...byGroup.values()];
  const publicGroups = state.groups.filter((group) => group.visibility === 'public');
  const streaks = state.members.map(({ id }) => activeStreak(checkinsByAuthor.get(id) ?? [], now));
  const registered = state.members.filter((member) => member.account && !member.account.preview);
  for (const member of registered) tally(dayOf(member.createdAt), 'signups');
  return {
    generatedAt: new Date(now).toISOString(),
    users: {
      members: state.members.length, registered: registered.length, verifiedEmail: registered.filter(({ account }) => account.provider === 'email').length,
      recentSignups: trend.reduce((sum, row) => sum + row.signups, 0),
      dau: state.members.filter(({ id }) => active.get(id)?.latest === today).length,
      wau: state.members.filter(({ id }) => active.get(id)?.latest >= today - 6).length,
      mau: state.members.filter(({ id }) => active.has(id)).length,
      withStreaks: streaks.filter(Boolean).length, averageStreak: average(streaks.reduce((sum, streak) => sum + streak, 0), streaks.length),
      top: state.members.flatMap(({ id, name }) => active.has(id) ? [{ name, actions: active.get(id).actions }] : [])
        .sort((a, b) => b.actions - a.actions || a.name.localeCompare(b.name)).slice(0, 5),
    },
    groups: {
      total: groups.length, public: publicGroups.length, private: groups.length - publicGroups.length,
      activePublic: publicGroups.filter(({ id }) => activeGroups.has(id)).length,
      activePrivate: state.groups.filter(({ id, visibility }) => visibility !== 'public' && activeGroups.has(id)).length,
      averageMembers: average(groups.reduce((sum, group) => sum + group.members, 0), groups.length),
      rows: groups.map(({ achieved, ...group }) => ({ ...group, completion: ratio(achieved, group.goals) })),
    },
    goals: { total: state.goals.length, completion: ratio(statuses.achieved, state.goals.length), statuses, categories,
      shared: goalClusters(state.goals).filter((copies) => copies.length > 1).length },
    engagement: { checkins: state.checkins.length, photoCheckins: photos, photoRate: ratio(photos, state.checkins.length), cheers, comments,
      walkthroughNotes: notes, recapMoments: state.unexpectedMoments.length,
      profilePhotos: state.members.filter(({ avatarUrl }) => Boolean(avatarUrl)).length,
      groupPhotos: state.groups.filter(({ imageUrl }) => Boolean(imageUrl)).length },
    events: Object.fromEntries(eventKeys.map((key) => [key, state.featureEvents?.[key] ?? 0])),
    trend,
  };
}
