import { goalClusters } from './shared-goals.mjs';

const dayMs = 86_400_000;

export function activeStreak(checkins, now = Date.now()) {
  const today = Math.floor(now / dayMs);
  const days = new Set(checkins.map(({ createdAt }) => Math.floor(Date.parse(createdAt) / dayMs)));
  let day = days.has(today) ? today : today - 1;
  let streak = 0;
  while (days.has(day)) { streak++; day--; }
  return streak;
}

export function goalEffort(goals, checkins, now = Date.now()) {
  const clusters = goalClusters(goals);
  const byId = new Map();
  const sessions = new Map();
  const entries = clusters.map((copies) => {
    const logs = new Map();
    for (const goal of copies) byId.set(goal.id, { groupId: goal.groupId, logs });
    return { copies, logs };
  });
  for (const checkin of checkins) {
    const session = checkin.batchId ?? checkin.id;
    sessions.set(session, checkin);
    for (const id of checkin.goalIds ?? (checkin.goalId ? [checkin.goalId] : [])) {
      const entry = byId.get(id);
      if (entry?.groupId === checkin.groupId) entry.logs.set(session, checkin);
    }
  }
  const minutes = (logs) => [...logs.values()].reduce((sum, item) => sum + (item.effortMinutes ?? 0), 0);
  const rows = entries.map(({ copies, logs }) => {
    const entries = [...logs.values()];
    return { copies, effortMinutes: minutes(logs), count: entries.length, streak: activeStreak(entries, now), share: 0 };
  });
  const linkedMinutes = rows.reduce((sum, row) => sum + row.effortMinutes, 0);
  const linkedCount = rows.reduce((sum, row) => sum + row.count, 0);
  for (const row of rows) {
    row.share = linkedMinutes ? row.effortMinutes / linkedMinutes : linkedCount ? row.count / linkedCount : 0;
  }
  return { rows, totalEffort: minutes(sessions), count: sessions.size, streak: activeStreak([...sessions.values()], now), shareByMinutes: linkedMinutes > 0 };
}

export function rankMembers(members, checkins, goals, now = Date.now()) {
  return members.map((member) => {
    const entries = checkins.filter((item) => item.authorId === member.id);
    const achieved = goals.filter((goal) => goal.authorId === member.id && goal.status === 'achieved').length;
    const streak = activeStreak(entries, now);
    return { member, checkins: entries.length, achieved, streak, score: entries.length * 10 + achieved * 25 };
  }).sort((a, b) => b.score - a.score || b.streak - a.streak || a.member.name.localeCompare(b.member.name));
}
