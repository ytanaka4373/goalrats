const members = [
  ['Yuki', 'YK', '#ebc9bc'], ['Maya', 'MA', '#e9d8aa'], ['Lucas', 'LU', '#ced8bb'],
  ['Priya', 'PR', '#d9cce7'], ['Kenji', 'KE', '#cddbe4'], ['Sofia', 'SO', '#f0d1a7'],
  ['Mateo', 'MT', '#f0c5bd'], ['Hana', 'HA', '#e5cbda'], ['Chloe', 'CH', '#cfdfce'],
].map(([name, initials, avatarColor]) => ({ id: name.toLowerCase(), name, initials, avatarColor }));

const createdAt = '2026-01-01T12:00:00.000Z';
const groups = [
  { id: 'college', name: 'College Crew', emoji: '🎓', color: '#f0e0d3', description: 'Still making plans after all these years.', memberIds: ['yuki', 'maya', 'lucas', 'priya'], createdAt },
  { id: 'runners', name: 'Sunday Runners', emoji: '🏃', color: '#e5eadb', description: 'Easy miles, good coffee, and a few big finish lines.', memberIds: ['yuki', 'kenji', 'sofia'], createdAt },
  { id: 'tokyo', name: 'Tokyo Trip Squad', emoji: '🗼', color: '#f0e0de', description: 'From the group chat to the other side of the world.', memberIds: ['yuki', 'mateo', 'hana', 'chloe'], createdAt },
];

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

export function seed() {
  const state = {
    members, groups,
    goals: examples.map(([groupId, authorId, year, title, notes, category, status, [party = 0, fire = 0, heart = 0] = []], i) => ({
      id: `seed-${i + 1}`, groupId, authorId, year, title, notes, category, status,
      reactions: { '🎉': party, '🔥': fire, '❤️': heart }, createdAt, updatedAt: createdAt,
    })),
  };
  return { ...state, checkins: seedCheckins(state) };
}
