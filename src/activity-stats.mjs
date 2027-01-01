const dayMs = 86_400_000;

export function activeStreak(checkins, now = Date.now()) {
  const today = Math.floor(now / dayMs);
  const days = new Set(checkins.map(({ createdAt }) => Math.floor(Date.parse(createdAt) / dayMs)));
  let day = days.has(today) ? today : today - 1;
  let streak = 0;
  while (days.has(day)) { streak++; day--; }
  return streak;
}

/** @param {{ id: string; groupId: string }[]} goals
 * @param {{ goalId?: string; groupId: string; createdAt: string; effortMinutes?: number }[]} checkins
 */
export function goalEffort(goals, checkins, now = Date.now()) {
  const entries = new Map(goals.map((goal) => [goal.id, { groupId: goal.groupId, checkins: [] }]));
  const today = Math.floor(now / dayMs);
  let goalsThisWeek = 0;
  let goalsThisMonth = 0;
  let totalEffort = 0;
  let linkedCount = 0;
  for (const checkin of checkins) {
    const entry = checkin.goalId && entries.get(checkin.goalId);
    if (entry && entry.groupId === checkin.groupId) entry.checkins.push(checkin);
  }
  const byGoal = new Map(Array.from(entries, ([id, { checkins }]) => {
    const days = new Set();
    let lastCheckin;
    let lastTime = -Infinity;
    let effortMinutes = 0;
    for (const item of checkins) {
      const time = Date.parse(item.createdAt);
      if (Number.isFinite(time)) {
        days.add(Math.floor(time / dayMs));
        if (time > lastTime) { lastTime = time; lastCheckin = item.createdAt; }
      }
      effortMinutes += item.effortMinutes ?? 0;
    }
    const recent = (window) => [...days].some((day) => day <= today && day > today - window);
    if (recent(7)) goalsThisWeek++;
    if (recent(30)) goalsThisMonth++;
    totalEffort += effortMinutes;
    linkedCount += checkins.length;
    return [id, { effortMinutes, count: checkins.length, activeDays: days.size, streak: activeStreak(checkins, now),
      lastCheckin, share: 0 }];
  }));
  for (const stats of byGoal.values()) {
    stats.share = totalEffort ? stats.effortMinutes / totalEffort : linkedCount ? stats.count / linkedCount : 0;
  }
  return { byGoal, totalEffort, count: checkins.length, streak: activeStreak(checkins, now), goalsThisWeek, goalsThisMonth };
}

export function rankMembers(members, checkins, goals, now = Date.now()) {
  return members.map((member) => {
    const entries = checkins.filter((item) => item.authorId === member.id);
    const achieved = goals.filter((goal) => goal.authorId === member.id && goal.status === 'achieved').length;
    const streak = activeStreak(entries, now);
    return { member, checkins: entries.length, achieved, streak, score: entries.length * 10 + achieved * 25 };
  }).sort((a, b) => b.score - a.score || b.streak - a.streak || a.member.name.localeCompare(b.member.name));
}
