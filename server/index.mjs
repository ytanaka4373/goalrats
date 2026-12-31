import express from 'express';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrateDiscovery, seed } from './seed.mjs';
import { mountCheckins, removeCheckinPhoto } from './checkins.mjs';

const categories = ['Travel', 'Health', 'Career', 'Creative', 'Relationships', 'Money', 'Fun'];
const statuses = ['not_started', 'in_progress', 'achieved', 'rolled_over'];
const colors = ['#ebc9bc', '#e9d8aa', '#ced8bb', '#d9cce7', '#cddbe4', '#f0d1a7'];
const emptyReactions = () => ({ '🎉': 0, '🔥': 0, '❤️': 0 });
const clock = () => new Date().toISOString();
const clean = (value) => typeof value === 'string' ? value.trim() : '';
const validYear = (year) => Number.isInteger(year) && year >= 1900 && year < 9999;
const validVisibility = (visibility) => visibility === 'public' || visibility === 'private';
const canView = (group, actor) => Boolean(group && (group.visibility === 'public' || group.memberIds.includes(actor)));

function viewState(state, actor) {
  const groups = state.groups.filter((group) => canView(group, actor));
  const ids = new Set(groups.map((group) => group.id));
  return { members: state.members, groups, goals: state.goals.filter((goal) => ids.has(goal.groupId)), checkins: state.checkins.filter((item) => ids.has(item.groupId)) };
}

export function createApp(file = process.env.WISHBOOK_DATA_FILE || fileURLToPath(new URL('../data/wishbook.json', import.meta.url))) {
  const app = express();
  const uploads = join(dirname(file), 'uploads');
  const save = (state) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify(state, null, 2));
    renameSync(`${file}.tmp`, file);
  };
  const existing = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  let state = existing ? migrateDiscovery(existing) : seed();
  if (state !== existing) save(state);
  const commit = (next, res) => {
    save(next);
    if (state.checkins !== next.checkins) {
      const kept = new Set(next.checkins.filter((item) => item.photoUrl).map((item) => item.photoUrl));
      for (const item of state.checkins) {
        if (item.photoUrl && !kept.has(item.photoUrl)) removeCheckinPhoto(uploads, item.photoUrl);
      }
    }
    state = next;
    res.json(viewState(state, res.locals.actor));
  };
  const reject = (res, message, status = 400) => res.status(status).json({ error: message });
  const groupFor = (id) => state.groups.find((group) => group.id === id);
  const editGroup = (group, res) => {
    if (!canView(group, res.locals.actor)) { reject(res, 'Group not found.', 404); return false; }
    if (!group.memberIds.includes(res.locals.actor)) { reject(res, 'Join this group to make changes.', 403); return false; }
    return true;
  };
  app.use((req, res, next) => {
    const requested = req.get('X-Wishbook-Member') || (req.method === 'GET' || req.method === 'HEAD' ? req.query.as : undefined);
    res.locals.actor = state.members.some((member) => member.id === requested) ? requested : 'yuki';
    next();
  });
  app.use('/api', (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  app.post('/api/checkins', express.json({ limit: '7mb' }));
  app.use(express.json({ limit: '128kb' }));
  app.get('/api/state', (_req, res) => res.json(viewState(state, res.locals.actor)));
  mountCheckins(app, { uploads, getState: () => state, commit, reject, clean, clock, emptyReactions, canView });

  app.post('/api/groups', (req, res) => {
    const { name, description, emoji, visibility = 'private', memberId = res.locals.actor } = req.body ?? {};
    if (!state.members.some((member) => member.id === memberId)) return reject(res, 'Choose an existing member.');
    if (req.get('X-Wishbook-Member') && memberId !== res.locals.actor) return reject(res, 'Use your active member.', 403);
    res.locals.actor = memberId;
    if (!clean(name) || clean(name).length > 80) return reject(res, 'Enter a group name of up to 80 characters.');
    if (!validVisibility(visibility)) return reject(res, 'Choose Public or Private.');
    const group = {
      id: randomUUID(), name: clean(name), description: clean(description).slice(0, 400),
      emoji: Array.from(clean(emoji)).slice(0, 8).join('') || '✦',
      color: colors[state.groups.length % colors.length], memberIds: [memberId], visibility, createdAt: clock(),
    };
    commit({ ...state, groups: [...state.groups, group] }, res);
  });

  app.patch('/api/groups/:id', (req, res) => {
    const group = groupFor(req.params.id);
    if (!editGroup(group, res)) return;
    const name = clean(req.body?.name);
    const { visibility = group.visibility } = req.body ?? {};
    if (!name || name.length > 80) return reject(res, 'Enter a group name of up to 80 characters.');
    if (!validVisibility(visibility)) return reject(res, 'Choose Public or Private.');
    commit({ ...state, groups: state.groups.map((item) => item === group ? { ...item, name, visibility } : item) }, res);
  });

  app.delete('/api/groups/:id', (req, res) => {
    if (!editGroup(groupFor(req.params.id), res)) return;
    const groups = state.groups.filter(({ id }) => id !== req.params.id);
    commit({ ...state, groups, goals: state.goals.filter((goal) => goal.groupId !== req.params.id),
      checkins: state.checkins.filter((item) => item.groupId !== req.params.id) }, res);
  });

  app.post('/api/groups/:id/members', (req, res) => {
    const group = groupFor(req.params.id);
    if (!editGroup(group, res)) return;
    const name = clean(req.body?.name);
    const existing = state.members.find((member) => member.id === req.body?.memberId);
    if (req.body?.memberId && !existing) return reject(res, 'Member not found.', 404);
    if (!existing && (!name || name.length > 60)) return reject(res, 'Enter a name of up to 60 characters.');
    const member = existing ?? {
      id: randomUUID(), name, avatarColor: colors[state.members.length % colors.length],
      initials: name.split(/\s+/u).slice(0, 2).map((part) => Array.from(part)[0]).join('').toUpperCase(),
    };
    if (group.memberIds.includes(member.id)) return reject(res, 'This friend is already in the group.');
    commit({ ...state, members: existing ? state.members : [...state.members, member],
      groups: state.groups.map((item) => item === group ? { ...group, memberIds: [...group.memberIds, member.id] } : item) }, res);
  });

  function removeMember(group, memberId, res) {
    if (!editGroup(group, res)) return;
    if (!group.memberIds.includes(memberId)) return reject(res, 'Group member not found.', 404);
    if (group.memberIds.length === 1) return reject(res, 'A group needs at least one member. Delete the group instead.');
    commit({ ...state, groups: state.groups.map((item) => item === group ? { ...group, memberIds: group.memberIds.filter((id) => id !== memberId) } : item),
      goals: state.goals.filter((goal) => goal.groupId !== group.id || goal.authorId !== memberId),
      checkins: state.checkins.filter((item) => item.groupId !== group.id || item.authorId !== memberId)
        .map((item) => item.groupId === group.id ? { ...item, comments: item.comments.filter((comment) => comment.authorId !== memberId) } : item) }, res);
  }
  app.delete('/api/groups/:id/members/:memberId', (req, res) => removeMember(groupFor(req.params.id), req.params.memberId, res));
  function membershipActor(req, res) {
    const memberId = req.body?.memberId;
    if (!state.members.some((member) => member.id === memberId)) { reject(res, 'Choose an existing member.'); return; }
    if (req.get('X-Wishbook-Member') && memberId !== res.locals.actor) { reject(res, 'Use your active member.', 403); return; }
    res.locals.actor = memberId;
    return memberId;
  }
  app.post('/api/groups/:id/leave', (req, res) => {
    const actor = membershipActor(req, res);
    if (actor) removeMember(groupFor(req.params.id), actor, res);
  });

  app.post('/api/groups/:id/join', (req, res) => {
    const group = groupFor(req.params.id);
    const actor = membershipActor(req, res);
    if (!actor) return;
    if (!group) return reject(res, 'Group not found.', 404);
    if (group.visibility !== 'public') return reject(res, 'Private groups are invite-only.', 403);
    if (group.memberIds.includes(actor)) return reject(res, 'You already belong to this group.', 409);
    commit({ ...state, groups: state.groups.map((item) => item === group ? { ...group, memberIds: [...group.memberIds, actor] } : item) }, res);
  });

  app.post('/api/goals', (req, res) => {
    const { groupId, authorId, year, category, notes, titles } = req.body ?? {};
    const group = groupFor(groupId);
    if (!editGroup(group, res)) return;
    if (!group?.memberIds.includes(authorId) || !validYear(year) || !categories.includes(category)) {
      return reject(res, 'Choose a group, member, year, and category.');
    }
    if (!Array.isArray(titles) || !titles.length || titles.length > 50 || titles.some((title) => !clean(title) || clean(title).length > 180)) {
      return reject(res, 'Enter 1–50 goals, up to 180 characters each.');
    }
    if (clean(notes).length > 2000) return reject(res, 'Keep notes to 2,000 characters or less.');
    const now = clock();
    const goals = titles.map((title) => ({
      id: randomUUID(), groupId, authorId, year, category, title: clean(title), notes: clean(notes),
      status: 'not_started', reactions: emptyReactions(), createdAt: now, updatedAt: now,
    }));
    commit({ ...state, goals: [...state.goals, ...goals] }, res);
  });

  app.patch('/api/goals/:id', (req, res) => {
    const original = state.goals.find(({ id }) => id === req.params.id);
    if (!original) return reject(res, 'Goal not found.', 404);
    if (!editGroup(groupFor(original.groupId), res)) return;
    const { title, notes, category, status, yearEndNote, undoRollover } = req.body ?? {};
    if ((title !== undefined && (!clean(title) || clean(title).length > 180)) ||
      (notes !== undefined && (typeof notes !== 'string' || clean(notes).length > 2000)) ||
      (yearEndNote !== undefined && (typeof yearEndNote !== 'string' || clean(yearEndNote).length > 2000)) ||
      (category !== undefined && !categories.includes(category)) ||
      (status !== undefined && !statuses.includes(status))) return reject(res, 'Check the goal details and try again.');
    const now = clock();
    const goal = { ...original, updatedAt: now,
      ...(title !== undefined ? { title: clean(title) } : {}),
      ...(notes !== undefined ? { notes: clean(notes) } : {}),
      ...(yearEndNote !== undefined ? { yearEndNote: clean(yearEndNote) } : {}),
      ...(category !== undefined ? { category } : {}),
      ...(status !== undefined ? { status } : {}),
    };
    let goals = state.goals.map((item) => item === original ? goal : item);
    if (original.status === 'rolled_over' && status && status !== 'rolled_over' && original.rolloverId) {
      const copy = goals.find((item) => item.id === original.rolloverId);
      if (copy && !['remove', 'keep'].includes(undoRollover)) return reject(res, 'Choose whether to keep or remove the next-year copy.', 409);
      if (copy && undoRollover === 'remove') {
        goals = goals.filter((item) => item !== copy);
        delete goal.rolloverId;
      } else if (!copy) delete goal.rolloverId;
    }
    if (status === 'rolled_over' && !goals.some((item) => item.id === goal.rolloverId)) {
      if (!validYear(goal.year + 1)) return reject(res, 'This goal cannot be rolled into the next year.');
      goal.rolloverId = randomUUID();
      const { groupId, authorId, year, title, notes, category } = goal;
      goals.push({ id: goal.rolloverId, groupId, authorId, year: year + 1, title, notes, category,
        status: 'not_started', reactions: emptyReactions(), createdAt: now, updatedAt: now });
    }
    commit({ ...state, goals }, res);
  });

  app.post('/api/goals/:id/reactions', (req, res) => {
    const goal = state.goals.find(({ id }) => id === req.params.id);
    if (!goal) return reject(res, 'Goal not found.', 404);
    if (!editGroup(groupFor(goal.groupId), res)) return;
    const emoji = req.body?.emoji;
    if (!Object.hasOwn(emptyReactions(), emoji)) return reject(res, 'Choose a supported reaction.');
    const updated = { ...goal, updatedAt: clock(), reactions: { ...goal.reactions, [emoji]: goal.reactions[emoji] + 1 } };
    commit({ ...state, goals: state.goals.map((item) => item === goal ? updated : item) }, res);
  });

  app.delete('/api/goals/:id', (req, res) => {
    const goal = state.goals.find(({ id }) => id === req.params.id);
    if (!goal) return reject(res, 'Goal not found.', 404);
    if (!editGroup(groupFor(goal.groupId), res)) return;
    const goals = state.goals.filter(({ id }) => id !== req.params.id);
    commit({ ...state, goals }, res);
  });

  app.use('/api', (_req, res) => reject(res, 'Endpoint not found.', 404));
  app.use(express.static(process.env.WISHBOOK_DIST ? resolve(process.env.WISHBOOK_DIST) : fileURLToPath(new URL('../dist/', import.meta.url))));
  app.use((error, _req, res, _next) => {
    if (error.status >= 400 && error.status < 500) return reject(res, 'Invalid request.', error.status);
    console.error(error);
    reject(res, 'GoalRats could not save your changes.', 500);
  });
  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  createApp().listen(port, '0.0.0.0', () => console.log(`GoalRats listening on port ${port}`));
}
