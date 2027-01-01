export function goalKey({ authorId, year, title }) {
  return JSON.stringify([authorId, year, title.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase()]);
}

const key = (goal) => goal.copyLink ? JSON.stringify([goal.authorId, goal.copyLink]) : goalKey(goal);

export function goalClusters(goals) {
  const buckets = new Map();
  const clusters = [];
  for (const goal of goals) {
    const id = key(goal);
    if (!buckets.has(id)) buckets.set(id, { copies: [], counts: new Map() });
    const { copies, counts } = buckets.get(id);
    const slot = counts.get(goal.groupId) ?? 0;
    counts.set(goal.groupId, slot + 1);
    if (!copies[slot]) {
      copies[slot] = [];
      clusters.push(copies[slot]);
    }
    copies[slot].push(goal);
  }
  return clusters;
}

export function goalCopies(goal, eligibleGoals) {
  const id = key(goal);
  return goalClusters(eligibleGoals.filter((item) => key(item) === id))
    .find((cluster) => cluster.some((item) => item.id === goal.id)) ?? [goal];
}
