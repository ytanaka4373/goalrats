const members = [
  ['Yuki', 'YK', '#ebc9bc'], ['Maya', 'MA', '#e9d8aa'], ['Lucas', 'LU', '#ced8bb'],
  ['Priya', 'PR', '#d9cce7'], ['Kenji', 'KE', '#cddbe4'], ['Sofia', 'SO', '#f0d1a7'],
  ['Mateo', 'MT', '#f0c5bd'], ['Hana', 'HA', '#e5cbda'], ['Chloe', 'CH', '#cfdfce'],
].map(([name, initials, avatarColor]) => ({ id: name.toLowerCase(), name, initials, avatarColor }));

const createdAt = '2026-01-01T12:00:00.000Z';
const groups = [
  { id: 'college', name: 'College Crew', emoji: '🎓', visibility: 'private', color: '#f0e0d3', description: 'Still making plans after all these years.', memberIds: ['yuki', 'maya', 'lucas', 'priya'], createdAt },
  { id: 'runners', name: 'Sunday Runners', emoji: '🏃', visibility: 'public', color: '#e5eadb', description: 'Easy miles, good coffee, and a few big finish lines.', memberIds: ['yuki', 'kenji', 'sofia'], createdAt },
  { id: 'tokyo', name: 'Tokyo Trip Squad', emoji: '🗼', visibility: 'public', color: '#f0e0de', description: 'From the group chat to the other side of the world.', memberIds: ['yuki', 'mateo', 'hana', 'chloe'], createdAt },
  { id: 'book-club', name: '2026 Book Club', emoji: 'books', visibility: 'public', color: '#eee0cb', description: 'One chapter at a time, with good company and better book recommendations.', memberIds: ['maya', 'priya', 'chloe'], createdAt },
  { id: 'builders', name: 'Side Project Builders', emoji: 'tools', visibility: 'public', color: '#e1e4d6', description: 'Make the things we keep talking about, one small release at a time.', memberIds: ['lucas', 'kenji', 'mateo'], createdAt },
];

const demoPortraits = new Set(members.filter(({ id }) => id !== 'yuki').map(({ id }) => id));
const demoCovers = new Set(groups.map(({ id }) => id));

export function demoPortrait({ id }) {
  return demoPortraits.has(id) ? `/demo/portraits.svg#${id}` : undefined;
}

export function demoCover({ id }) {
  return demoCovers.has(id) ? `/canva/${id}.webp` : undefined;
}

const examples = [
  ['college', 'yuki', 2026, 'Take a pottery class', 'Make one mug good enough to gift to a friend.', 'Creative', 'achieved', [3, 1, 2]],
  ['runners', 'yuki', 2026, 'Run my first half marathon', 'The goal is to finish smiling, not to chase a time.', 'Health', 'in_progress', [2, 4, 0]],
  ['tokyo', 'yuki', 2026, 'Learn 100 Japanese phrases', 'Enough to order ramen and have a tiny conversation.', 'Travel', 'in_progress', [1, 0, 2]],
  ['college', 'yuki', 2026, 'Host a dinner for the whole crew', 'One big table and everyone brings a dish.', 'Relationships', 'not_started'],
  ['tokyo', 'yuki', 2026, 'Save for the Tokyo trip', 'Set a little aside each payday.', 'Money', 'achieved', [2, 0, 1]],
  ['college', 'yuki', 2026, 'Make a photo zine', 'Print the photos instead of leaving them on my phone.', 'Creative', 'not_started'],
  ['college', 'maya', 2026, 'Read a book every month', 'Trade favorites with the group in December.', 'Fun', 'achieved', [2, 0, 1]],
  ['college', 'maya', 2026, 'Ask for a new project at work', '', 'Career', 'in_progress'],
  ['college', 'lucas', 2026, 'Learn to bake sourdough', 'Bring the first decent loaf to dinner.', 'Fun', 'achieved'],
  ['college', 'lucas', 2026, 'Call an old friend every month', '', 'Relationships', 'not_started'],
  ['college', 'priya', 2026, 'Finish my first short story', 'Send a draft to the crew.', 'Creative', 'in_progress'],
  ['college', 'priya', 2026, 'Build a three-month emergency fund', '', 'Money', 'achieved'],
  ['runners', 'kenji', 2026, 'Run a trail race', '', 'Health', 'achieved'],
  ['runners', 'sofia', 2026, 'Organize a sunrise group run', '', 'Fun', 'not_started'],
  ['tokyo', 'mateo', 2026, 'Plan our first day in Tokyo', 'Leave plenty of time for jet lag.', 'Travel', 'in_progress'],
  ['tokyo', 'hana', 2026, 'Make a map of favorite cafés', '', 'Fun', 'achieved'],
  ['tokyo', 'chloe', 2026, 'Buy a secondhand film camera', '', 'Creative', 'not_started'],
  ['college', 'yuki', 2027, 'Book a cabin weekend with the crew', '', 'Travel', 'not_started'],
  ['college', 'maya', 2027, 'Start a monthly cookbook club', '', 'Relationships', 'not_started'],
  ['college', 'lucas', 2027, 'Take a woodworking class', '', 'Creative', 'not_started'],
  ['college', 'priya', 2027, 'Mentor a new teammate', '', 'Career', 'not_started'],
  ['runners', 'yuki', 2027, 'Run somewhere new every month', '', 'Health', 'not_started'],
  ['runners', 'kenji', 2027, 'Volunteer at a race', '', 'Relationships', 'not_started'],
  ['runners', 'sofia', 2027, 'Try a weekend hiking trip', '', 'Travel', 'not_started'],
  ['tokyo', 'yuki', 2027, 'Print a Tokyo trip album', '', 'Creative', 'not_started'],
  ['tokyo', 'mateo', 2027, 'Learn to make ramen at home', '', 'Fun', 'not_started'],
  ['tokyo', 'hana', 2027, 'Send postcards from Japan', '', 'Relationships', 'not_started'],
  ['tokyo', 'chloe', 2027, 'Take a day trip to Kamakura', '', 'Travel', 'not_started'],
  ['book-club', 'maya', 2026, 'Read six books by local authors', 'Start with the independent bookshop shelf.', 'Fun', 'in_progress'],
  ['book-club', 'priya', 2026, 'Host our first book swap', '', 'Relationships', 'achieved'],
  ['book-club', 'chloe', 2026, 'Keep a reading journal', '', 'Creative', 'in_progress'],
  ['builders', 'lucas', 2026, 'Launch my recipe notebook', 'Start with six bread recipes.', 'Creative', 'in_progress'],
  ['builders', 'kenji', 2026, 'Publish a trail map prototype', '', 'Career', 'achieved'],
  ['builders', 'mateo', 2026, 'Share a first public demo', '', 'Creative', 'in_progress'],
];

const checkinExamples = [
  ['college', 'yuki', 0, 'seed-1', 'Glazed my first mug', 'Slightly wonky handle, very proud anyway.', [3, 1, 4], ['maya', 'Save me a sip from the first batch!']],
  ['college', 'yuki', 1, 'seed-6', 'Picked twelve photos for the zine', 'Finally got past the blank page.', [2, 2, 1], ['priya', 'The first edit is the hardest.']],
  ['college', 'yuki', 2, 'seed-4', 'Tested my dinner-party pasta', 'Needs more lemon, otherwise we have a winner.', [1, 0, 3]],
  ['college', 'maya', 0, 'seed-7', 'Finished The Thursday Murder Club', 'A cozy page-turner for our next book swap.', [3, 0, 2], ['lucas', 'Putting this on my library list.']],
  ['college', 'maya', 1, null, 'Packed two books for the train', '', [0, 1, 2]],
  ['college', 'lucas', 2, 'seed-9', 'Baked a loaf with a real crust', 'The starter finally survived the weekend.', [2, 2, 1], ['yuki', 'Bring a slice next time!']],
  ['college', 'priya', 3, 'seed-11', 'Wrote the opening scene', 'One page over coffee before work.', [1, 1, 3]],
  ['runners', 'yuki', 0, 'seed-2', 'Morning 5K at Ibirapuera', 'Easy pace, good company, and a coffee after.', [3, 4, 2], ['sofia', 'That last kilometer looked effortless!']],
  ['runners', 'yuki', 1, 'seed-2', 'Did my ten-minute mobility routine', '', [1, 2, 0]],
  ['runners', 'kenji', 0, 'seed-13', 'Finished the forest loop', 'Mud everywhere. Worth every step.', [2, 3, 1], ['yuki', 'Tell us where the trailhead is!']],
  ['runners', 'kenji', 1, 'seed-13', 'Scouted the course map', 'Marked the two steep climbs.', [1, 2, 0]],
  ['runners', 'sofia', 2, 'seed-14', 'Found our sunrise meetup spot', 'Meet by the east gate for the best view.', [2, 0, 4], ['kenji', 'I’ll bring the thermos.']],
  ['tokyo', 'yuki', 0, 'seed-3', 'Practiced ordering ramen in Japanese', 'Ten minutes out loud. The cat was unimpressed.', [3, 1, 3], ['hana', 'Next time try asking for an extra egg.']],
  ['tokyo', 'yuki', 2, 'seed-5', 'Put the next deposit in the trip fund', '', [1, 2, 2]],
  ['tokyo', 'mateo', 1, 'seed-15', 'Mapped the first afternoon', 'A long walk and an early dinner seem just right.', [2, 0, 2], ['chloe', 'Perfect after that flight.']],
  ['tokyo', 'hana', 0, 'seed-16', 'Added a kissaten to the café map', 'It opens at 8 and apparently makes incredible toast.', [3, 0, 4], ['yuki', 'Toast is now officially on the itinerary.']],
  ['tokyo', 'hana', 1, 'seed-16', 'Sorted cafés by neighborhood', '', [1, 0, 2]],
  ['tokyo', 'chloe', 3, 'seed-17', 'Tested a secondhand film camera', 'The light meter works. Time for a roll of film.', [2, 2, 2]],
  ['book-club', 'maya', 0, 'seed-29', 'Picked the first local read', 'The bookseller handed me a signed copy.', [3, 0, 2], ['priya', 'I’ll reserve a copy too.']],
  ['book-club', 'priya', 1, 'seed-30', 'Swapped our first stack of books', 'Six books found a new home over coffee.', [4, 1, 3], ['chloe', 'Already halfway through mine!']],
  ['book-club', 'chloe', 2, 'seed-31', 'Filled the first journal page', 'A quote, a question, and a tiny sketch.', [1, 1, 2]],
  ['builders', 'lucas', 0, 'seed-32', 'Built the recipe card layout', 'The starter gets its own little notes field.', [2, 1, 3], ['mateo', 'This is exactly what my flour-covered phone needs.']],
  ['builders', 'kenji', 1, 'seed-33', 'Shared the first trail map', 'Friends can find the trailhead without texting me now.', [3, 2, 2], ['lucas', 'Taking it out this weekend.']],
  ['builders', 'mateo', 2, 'seed-34', 'Recorded a 60-second demo', 'Three takes, then I hit send.', [1, 3, 1]],
];

export function seedCheckins(state, now = Date.now()) {
  return checkinExamples.flatMap(([groupId, authorId, daysAgo, goalId, title, notes, [party, fire, heart], comment], i) => {
    const group = state.groups.find((item) => item.id === groupId);
    if (!group?.memberIds.includes(authorId)) return [];
    const timestamp = now - daysAgo * 86_400_000 - (i % 5 + 1) * 600_000;
    const id = `example-checkin-${i + 1}`;
    return [{ id, groupId, authorId, title, notes,
      ...(state.goals.some((goal) => goal.id === goalId && goal.groupId === groupId && goal.authorId === authorId) ? { goalId } : {}),
      createdAt: new Date(timestamp).toISOString(), reactions: { '🎉': party, '🔥': fire, '❤️': heart },
      comments: comment && group.memberIds.includes(comment[0]) ? [{ id: `${id}-comment`, authorId: comment[0], text: comment[1], createdAt: new Date(timestamp + 300_000).toISOString() }] : [],
    }];
  });
}

export function withUnexpectedMoments(state) {
  if (Array.isArray(state.unexpectedMoments)) return state;
  const moments = {
    college: 'A planning brunch turned into an impromptu campus scavenger hunt.',
    runners: 'A rain-soaked training run ended with the whole crew crossing the finish together.',
    tokyo: 'A wrong turn led the group to their favorite tiny ramen shop.',
    'book-club': 'The group found a signed copy of their pick in a neighborhood bookshop.',
    builders: 'A last-minute demo turned into the first real user signup.',
  };
  return { ...state, unexpectedMoments: state.groups.filter(({ id }) => Object.hasOwn(moments, id))
    .map(({ id: groupId }) => ({ id: `demo-moment-${groupId}`, groupId, year: 2026, text: moments[groupId] })) };
}

export function seed() {
  const state = {
    members, groups,
    goals: examples.map(([groupId, authorId, year, title, notes, category, status, [party = 0, fire = 0, heart = 0] = []], i) => ({
      id: `seed-${i + 1}`, groupId, authorId, year, title, notes, category, status,
      reactions: { '🎉': party, '🔥': fire, '❤️': heart }, createdAt, updatedAt: createdAt,
    })),
  };
  return withUnexpectedMoments({ ...state, checkins: seedCheckins(state), discoverySeeded: true });
}

export function productionNotebook(state) {
  if (state?.demoRemoved) return state;
  const realGroups = (state?.groups ?? []).filter(({ id }) => !demoCovers.has(id));
  const realGroupIds = new Set(realGroups.map(({ id }) => id));
  const goals = (state?.goals ?? []).filter(({ groupId }) => realGroupIds.has(groupId));
  const checkins = (state?.checkins ?? []).filter(({ groupId }) => realGroupIds.has(groupId));
  const referencedMembers = new Set([
    ...realGroups.flatMap(({ memberIds }) => memberIds),
    ...goals.map(({ authorId }) => authorId),
    ...checkins.flatMap(({ authorId, comments }) => [authorId, ...comments.map((comment) => comment.authorId)]),
  ]);
  const demoMembers = new Set(members.map(({ id }) => id));
  return {
    ...state,
    groups: realGroups.map((group) => ['public', 'private'].includes(group.visibility) ? group : { ...group, visibility: 'private' }),
    members: (state?.members ?? []).filter(({ id, account }) => account || !demoMembers.has(id) || referencedMembers.has(id)),
    goals, checkins,
    unexpectedMoments: (state?.unexpectedMoments ?? []).filter(({ groupId }) => realGroupIds.has(groupId)),
    discoverySeeded: true,
    demoRemoved: true,
  };
}

export function migrateDiscovery(state) {
  if (state.discoverySeeded && Array.isArray(state.checkins) && state.groups.every((group) => ['public', 'private'].includes(group.visibility))) return state;
  const demo = seed();
  const existing = state.groups.map((group) => ({ ...group,
    visibility: group.visibility === 'public' ? 'public' : 'private',
  }));
  const extra = (state.discoverySeeded ? [] : groups.slice(3)).filter((group) => !existing.some((item) => item.id === group.id))
    .map((group) => ({ ...group, memberIds: group.memberIds.filter((id) => state.members.some((member) => member.id === id)) }))
    .filter((group) => group.memberIds.length);
  const extraIds = new Set(extra.map((group) => group.id));
  const goals = [...state.goals, ...demo.goals.filter((goal) => extraIds.has(goal.groupId) && extra.find((group) => group.id === goal.groupId).memberIds.includes(goal.authorId))];
  const next = { ...state, groups: [...existing, ...extra], goals, discoverySeeded: true };
  const checkins = seedCheckins(next);
  return { ...next, checkins: Array.isArray(state.checkins) ? [...state.checkins, ...checkins.filter((item) => extraIds.has(item.groupId))] : checkins };
}
