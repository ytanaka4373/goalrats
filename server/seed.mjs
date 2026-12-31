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

export function seed() {
  return {
    members, groups,
    goals: examples.map(([groupId, authorId, year, title, notes, category, status, [party = 0, fire = 0, heart = 0] = []], i) => ({
      id: `seed-${i + 1}`, groupId, authorId, year, title, notes, category, status,
      reactions: { '🎉': party, '🔥': fire, '❤️': heart }, createdAt, updatedAt: createdAt,
    })),
  };
}
