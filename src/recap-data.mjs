const dayMs = 86_400_000;
const cheers = (checkin) => Object.values(checkin.reactions).reduce((sum, count) => sum + count, 0);

function longestStreak(checkins) {
  const byMember = new Map();
  for (const { authorId, createdAt } of checkins) {
    if (!byMember.has(authorId)) byMember.set(authorId, new Set());
    byMember.get(authorId).add(Math.floor(Date.parse(createdAt) / dayMs));
  }
  let longest = 0;
  for (const days of byMember.values()) {
    let previous;
    let streak = 0;
    for (const day of [...days].sort((a, b) => a - b)) {
      streak = day === previous + 1 ? streak + 1 : 1;
      longest = Math.max(streak, longest);
      previous = day;
    }
  }
  return longest;
}

export function recapSections(groupId, year, { goals, members, checkins, unexpectedMoments }) {
  const groupGoals = goals.filter((goal) => goal.groupId === groupId && goal.year === year);
  const completed = groupGoals.filter((goal) => goal.status === 'achieved');
  const groupCheckins = checkins.filter((item) => item.groupId === groupId && new Date(item.createdAt).getUTCFullYear() === year);
  const counts = (list, id) => list.filter((item) => item.authorId === id).length;
  const scores = members.map(({ id, name }) => ({ id, name, total: counts(groupGoals, id), achieved: counts(completed, id) })).filter(({ total }) => total > 0);
  const crushed = Math.max(0, ...scores.map(({ achieved }) => achieved));
  const dreamed = Math.max(0, ...scores.map(({ total }) => total));
  const memberName = (id) => members.find((member) => member.id === id)?.name;
  return [
    { id: 'stats', title: 'Group achievement stats', empty: '', metrics: [
      { label: 'Completion', value: `${groupGoals.length ? Math.round(completed.length / groupGoals.length * 100) : 0}%` },
      { label: 'Goals achieved', value: `${completed.length} / ${groupGoals.length}` },
      { label: 'Check-ins', value: String(groupCheckins.length) },
      { label: 'Longest streak', value: `${longestStreak(groupCheckins)}d` },
    ], rows: [] },
    { id: 'achieved', title: 'Who achieved what?', empty: 'No goals to recap yet.', rows: [
      ...scores.sort((a, b) => b.achieved - a.achieved || a.name.localeCompare(b.name)).map(({ name, total, achieved }) => ({
        text: `${name} · ${achieved} / ${total} achieved`,
        detail: [achieved > 0 && achieved === crushed && 'Goal Crusher', total === dreamed && 'Big Dreamer'].filter(Boolean).join(' · '),
        mark: achieved ? 'check' : 'dot',
      })),
      ...completed.map(({ title, authorId }) => ({ text: title, detail: memberName(authorId), mark: 'check' })),
    ] },
    { id: 'changed', title: 'Which goals changed?', empty: 'No goals rolled over this year.', rows: groupGoals
      .filter(({ status }) => status === 'rolled_over')
      .map(({ title, authorId, rolloverId }) => {
        const copy = goals.find(({ id, groupId: idGroup }) => id === rolloverId && idGroup === groupId);
        return { text: title, detail: [memberName(authorId), copy ? `Rolled over to ${copy.year}` : 'Marked to roll over'].filter(Boolean).join(' · '), mark: 'arrow' };
      }) },
    { id: 'unexpected', title: 'Unexpected moments', empty: 'No unexpected moments yet.', rows: unexpectedMoments
      .filter((item) => item.groupId === groupId && item.year === year)
      .map(({ text }) => ({ text, mark: 'star' })) },
    { id: 'memories', title: 'Best memories', empty: 'No walkthrough notes or cheered check-ins yet.', rows: [
      ...groupGoals.filter(({ yearEndNote }) => yearEndNote?.trim()).map(({ title, yearEndNote, authorId }) => ({
        text: yearEndNote, detail: [memberName(authorId), title].filter(Boolean).join(' · '), mark: 'star',
      })),
      ...groupCheckins.filter((item) => cheers(item) > 0).sort((a, b) => cheers(b) - cheers(a) || b.createdAt.localeCompare(a.createdAt))
        .slice(0, 3).map((item) => ({
          text: item.title, detail: [memberName(item.authorId), `${cheers(item)} cheers`].filter(Boolean).join(' · '), mark: 'star',
        })),
    ] },
  ];
}

export function goalSheetSection(goals, streak) {
  return { id: 'goals', title: 'Goal sheet', empty: 'No goals for this year.',
    metrics: [
      { label: 'Goals achieved', value: `${goals.filter(({ status }) => status === 'achieved').length} / ${goals.length}` },
      { label: 'Active streak', value: `${streak}d` },
    ],
    rows: goals.map(({ title, category, status }) => ({
      text: title, detail: category, mark: status === 'achieved' ? 'check' : status === 'rolled_over' ? 'arrow' : 'dot',
    })),
  };
}

export function cardPages(section, story) {
  const limit = story ? (section.metrics ? 6 : 8) : (section.metrics ? 3 : 4);
  return Array.from({ length: Math.max(1, Math.ceil(section.rows.length / limit)) }, (_, index) =>
    section.rows.slice(index * limit, (index + 1) * limit));
}
