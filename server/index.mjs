import express from 'express';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { demoCover, demoPortrait, migrateDiscovery, productionNotebook, seed, withUnexpectedMoments } from './seed.mjs';
import { decodePhoto, mountCheckins, mountUploads, photoError, removePhoto, savePhoto } from './checkins.mjs';
import { initializeAuth, mountAuth } from './auth.mjs';
import { mountSecurity, publicMode, uploadRequest } from './security.mjs';
import { goalTitleLength, MAX_GOAL_TITLE_LENGTH } from '../src/goal-title.mjs';
import { goalClusters, goalCopies, goalKey } from '../src/shared-goals.mjs';
import { clientEvents, countEvent, metricsSnapshot, resetFeatureEvents } from './metrics.mjs';
import { localStorage, postgresStorage } from './storage.mjs';
import { blobStorage } from './blob-storage.mjs';

const categories = ['Travel', 'Health', 'Career', 'Creative', 'Relationships', 'Money', 'Fun'];
const statuses = ['not_started', 'in_progress', 'achieved', 'rolled_over'];
const colors = ['#ebc9bc', '#e9d8aa', '#ced8bb', '#d9cce7', '#cddbe4', '#f0d1a7'];
const emptyReactions = () => ({ '🎉': 0, '🔥': 0, '❤️': 0 });
const clock = () => new Date().toISOString();
const clean = (value) => typeof value === 'string' ? value.trim() : '';
const validGoalTitle = (title) => Boolean(title) && goalTitleLength(title) <= MAX_GOAL_TITLE_LENGTH;
const validYear = (year) => Number.isInteger(year) && year >= 1900 && year < 9999;
const validVisibility = (visibility) => visibility === 'public' || visibility === 'private';
const canParticipate = (group, actor) => Boolean(actor && group?.memberIds.includes(actor) && (!group.accountOwned || actor.startsWith('account-')));
const canView = (group, actor) => Boolean(group && (group.visibility === 'public' || canParticipate(group, actor)));
const coverFor = ({ imageUrl, ...group }) => imageUrl === null ? undefined : imageUrl ?? demoCover(group);

function viewState(state, actor) {
  const groups = state.groups.filter((group) => canView(group, actor));
  const ids = new Set(groups.map((group) => group.id));
  const visibleMembers = new Set(groups.flatMap((group) => group.memberIds));
  const members = state.members.filter((member) => member.id === actor || visibleMembers.has(member.id) || (!publicMode() && !member.account))
    .map(({ account, avatarCustomized, avatarUrl, id, name, initials, avatarColor }) => ({
      id, name, initials, avatarColor,
      ...(account ? { signedInOnly: true } : {}),
      avatarUrl: avatarUrl ?? (avatarCustomized ? undefined : demoPortrait({ id })),
    }));
  return { members, groups: groups.map(({ imageUrl, inviteCode, ...group }) => ({
    ...group, imageUrl: coverFor({ ...group, imageUrl }),
  })), goals: state.goals.filter((goal) => ids.has(goal.groupId)), checkins: state.checkins.filter((item) => ids.has(item.groupId)),
  unexpectedMoments: state.unexpectedMoments.filter((item) => ids.has(item.groupId)) };
}

function photos(state) {
  return new Set([...state.checkins.map((item) => item.photoUrl), ...state.groups.map((group) => group.imageUrl),
    ...state.members.map((member) => member.avatarUrl), ...state.goals.map((goal) => goal.photoUrl)].filter(Boolean));
}

function localFile() {
  if (process.env.WISHBOOK_DATA_FILE) return process.env.WISHBOOK_DATA_FILE;
  const data = resolve(process.env.DATA_DIR || fileURLToPath(new URL('../data/', import.meta.url)));
  const legacy = resolve(data, 'wishbook.json');
  return existsSync(legacy) ? legacy : resolve(data, 'wishbook.sqlite');
}

function initialize(key, value) {
  if (key === 'auth') return initializeAuth(value);
  if (publicMode()) return productionNotebook(value);
  return value ? withUnexpectedMoments(migrateDiscovery(value)) : seed();
}

export async function createPersistentApp({ requirePersistentStorage = false } = {}) {
  const connectionString = process.env.POSTGRES_URL || process.env.DATABASE_URL;
  if (connectionString) {
    const storage = await postgresStorage(connectionString, initialize);
    try { return createApp(undefined, storage); }
    catch (error) { await storage.close(); throw error; }
  }
  if (process.env.BLOB_READ_WRITE_TOKEN) return createApp(undefined, await blobStorage(initialize, undefined, publicMode() ? productionNotebook : undefined));
  if (requirePersistentStorage) throw new Error('Configure Postgres or a private Vercel Blob store.');
  return createApp();
}

export function createApp(file, storage = localStorage(file ?? localFile())) {
  const app = express();
  const limitGoalPhoto = mountSecurity(app);
  if (!storage.middleware) for (const key of ['state', 'auth']) {
    const existing = storage.get(key);
    const value = initialize(key, existing);
    if (value !== existing) storage.set(key, value);
  }
  const getState = () => storage.get('state');
  const update = (next) => {
    const previous = getState();
    storage.set('state', next);
    const kept = photos(next);
    for (const url of photos(previous)) if (!kept.has(url)) removePhoto(storage, url);
  };
  const commit = (next, res, event) => {
    const state = event ? countEvent(next, event) : next;
    update(state);
    res.json(viewState(state, res.locals.actor));
  };
  const reject = (res, message, status = 400) => res.status(status).json({ error: message });
  const groupFor = (id) => getState().groups.find((group) => group.id === id);
  const invitedGroup = (state, code) => /^[A-Za-z0-9_-]{24}$/.test(code) && state.groups.find((group) => group.inviteCode === code);
  const addGroupMember = (state, group, actor) => ({
    ...state, groups: state.groups.map((item) => item === group ? { ...group, memberIds: [...group.memberIds, actor] } : item),
  });
  const persistPhoto = (image, saveWithUrl) => {
    const url = image && savePhoto(storage, image);
    try { return saveWithUrl(url); }
    catch (error) { removePhoto(storage, url); throw error; }
  };
  const editGroup = (group, res) => {
    if (!canView(group, res.locals.actor)) { reject(res, 'Group not found.', 404); return false; }
    if (!canParticipate(group, res.locals.actor)) { reject(res, 'Join this group to make changes.', 403); return false; }
    return true;
  };
  const copiedGoals = (state, target, sourceGroupId, goalIds, res) => {
    const actor = res.locals.accountMember?.id;
    if (!actor) { reject(res, 'Sign in to copy goals.', 401); return; }
    if (typeof sourceGroupId !== 'string' || !sourceGroupId || sourceGroupId === target.id ||
      (goalIds !== undefined && (!Array.isArray(goalIds) || goalIds.some((id) => typeof id !== 'string' || !id)))) {
      reject(res, 'Choose another group and valid goals.'); return;
    }
    const source = groupFor(sourceGroupId);
    if (!editGroup(source, res)) return;
    const mine = state.goals.filter((goal) => goal.authorId === actor);
    const sourceGoals = mine.filter((goal) => goal.groupId === source.id);
    const requested = goalIds && new Set(goalIds);
    const selected = requested ? sourceGoals.filter((goal) => requested.has(goal.id)) : sourceGoals;
    if (requested && selected.length !== requested.size) {
      reject(res, 'Choose only your own goals from that group.'); return;
    }
    if (!selected.length) return state.goals;
    const existing = new Set(mine.filter((goal) => goal.groupId === target.id).map(goalKey));
    const first = new Map();
    const clusters = new Map();
    const eligibleGroups = new Set(state.groups.filter((group) => canParticipate(group, actor)).map(({ id }) => id));
    for (const cluster of goalClusters(mine.filter((goal) => eligibleGroups.has(goal.groupId)))) {
      for (const goal of cluster) {
        clusters.set(goal.id, cluster);
        const key = goalKey(goal);
        if (!goal.copyLink && !first.has(key)) first.set(key, cluster);
      }
    }
    const links = new Map();
    const added = [];
    const now = clock();
    for (const original of selected) {
      const { title, category, year, status, photoUrl } = original;
      const key = goalKey(original);
      if (existing.has(key)) continue;
      existing.add(key);
      const cluster = clusters.get(original.id);
      const copyLink = original.copyLink ?? (cluster !== first.get(key) ? randomUUID() : undefined);
      if (copyLink && !original.copyLink) for (const goal of cluster) links.set(goal.id, copyLink);
      added.push({
        id: randomUUID(), groupId: target.id, authorId: actor, title, category, year, status,
        notes: '', reactions: emptyReactions(), createdAt: now, updatedAt: now,
        ...(photoUrl ? { photoUrl } : {}), ...(copyLink ? { copyLink } : {}),
      });
    }
    return added.length ? [...state.goals.map((goal) => links.has(goal.id) ? { ...goal, copyLink: links.get(goal.id) } : goal), ...added] : state.goals;
  };
  const editGoal = (id, res) => {
    const goal = getState().goals.find((item) => item.id === id);
    const group = goal && groupFor(goal.groupId);
    if (!canView(group, res.locals.actor)) {
      reject(res, 'Goal not found.', 404);
      return;
    }
    if (editGroup(group, res)) return { goal, group };
  };
  const manageGroup = (group, res) => {
    if (!editGroup(group, res)) return false;
    if ((publicMode() || group.accountOwned) && group.memberIds[0] !== res.locals.actor) {
      reject(res, 'Only the group owner can do that.', 403);
      return false;
    }
    return true;
  };
  const uploadJson = express.json({ limit: '7mb', inflate: false });
  const json = express.json({ limit: '128kb', inflate: false });
  app.use('/api', (req, res, next) => {
    (uploadRequest({ method: req.method, path: '/api' + req.path }) ? uploadJson : json)(req, res, next);
  });
  app.use(limitGoalPhoto);
  if (storage.middleware) app.use(['/api', '/uploads'], storage.middleware);
  const canAdmin = mountAuth(app, {
    storage,
    lookup: (id) => getState().members.find((member) => member.id === id && member.account),
    previewAdmin: (id) => ['yuki', 'member-yuki'].includes(id) && getState().members.some((member) => member.id === id && !member.account),
    register: (account, name, image) => {
      const state = getState();
      const existing = state.members.find((member) => member.account?.key === account.key);
      if (existing && !image) return existing;
      return persistPhoto(image, (upload) => {
        const member = {
          ...(existing ?? {
            id: `account-${randomUUID()}`, name, account, createdAt: clock(), avatarColor: colors[state.members.length % colors.length],
            initials: name.split(/\s+/u).slice(0, 2).map((part) => Array.from(part)[0]).join('').toUpperCase(),
          }),
          ...(upload ? { avatarUrl: upload, avatarCustomized: true } : {}),
        };
        const next = { ...state, members: existing ? state.members.map((item) => item === existing ? member : item) : [...state.members, member] };
        update(upload ? countEvent(next, 'profilePhotoUploads') : next);
        return member;
      });
    },
  });
  app.post('/api/admin/metrics/reset', (req, res) => {
    if (!canAdmin(req, res)) return reject(res, 'Admin access required.', 403);
    const state = resetFeatureEvents(getState());
    update(state);
    res.json(metricsSnapshot(state));
  });
  app.use((req, res, next) => {
    if (!/^\/(?:api|uploads)(?:\/|$)/i.test(req.path)) return next();
    const requested = req.get('X-Wishbook-Member') || (req.method === 'GET' || req.method === 'HEAD' ? req.query.as : undefined);
    if (!publicMode() && !res.locals.accountMember && req.get('X-Wishbook-Member')?.startsWith('account-')) return reject(res, 'Sign in again.', 401);
    res.locals.actor = res.locals.accountMember?.id ?? (publicMode() ? '' : getState().members.some((member) => member.id === requested && !member.account) ? requested : 'yuki');
    next();
  });
  app.use('/api', (req, res, next) => {
    if (publicMode() && !res.locals.accountMember && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return reject(res, 'Sign in to make changes.', 401);
    next();
  });
  app.get('/api/state', (_req, res) => res.json(viewState(getState(), res.locals.actor)));
  app.get('/api/invites/:code', (req, res) => {
    const group = invitedGroup(getState(), req.params.code);
    if (!group) return reject(res, 'This invite link is no longer valid.', 404);
    const { id, name, visibility, memberIds } = group;
    res.json({ group: { id, name, visibility, memberCount: memberIds.length,
      ...(visibility === 'public' ? { imageUrl: coverFor(group) } : {}) },
    alreadyMember: canParticipate(group, res.locals.accountMember?.id) });
  });
  app.post('/api/invites/:code/join', (req, res) => {
    const actor = res.locals.accountMember?.id;
    if (!actor) return reject(res, 'Sign in to join this group.', 401);
    const state = getState();
    const group = invitedGroup(state, req.params.code);
    if (!group) return reject(res, 'This invite link is no longer valid.', 404);
    const next = group.memberIds.includes(actor) ? state : addGroupMember(state, group, actor);
    if (next !== state) update(next);
    res.json({ ...viewState(next, actor), groupId: group.id });
  });
  app.get('/api/admin/metrics', (req, res) => {
    if (!canAdmin(req, res)) return reject(res, 'Admin access required.', 403);
    res.json(metricsSnapshot(getState()));
  });
  app.post('/api/events', (req, res) => {
    const state = getState();
    if (!res.locals.accountMember && !state.members.some((member) => !member.account && member.id === req.get('X-Wishbook-Member'))) {
      return reject(res, 'Sign in to record activity.', 403);
    }
    const { event } = req.body ?? {};
    if (!clientEvents.includes(event)) return reject(res, 'Unknown feature event.');
    update(countEvent(state, event));
    res.status(204).end();
  });
  mountCheckins(app, { storage, getState, commit, reject, clean, clock, emptyReactions, canView, canParticipate });
  mountUploads(app, storage, (url, actor) => {
    const state = getState();
    if (state.checkins.some((checkin) => checkin.photoUrl === url && canView(groupFor(checkin.groupId), actor))) return true;
    const group = state.groups.find((item) => item.imageUrl === url);
    if (group) return canView(group, actor);
    if (state.goals.some((goal) => goal.photoUrl === url && canView(groupFor(goal.groupId), actor))) return true;
    return viewState(state, actor).members.some((member) => member.avatarUrl === url);
  });

  app.patch('/api/profile', (req, res) => {
    const state = getState();
    const { photo } = req.body ?? {};
    const image = decodePhoto(photo);
    if (photo !== null && !image) return reject(res, photoError());
    const member = state.members.find((item) => item.id === res.locals.actor);
    if (!member) return reject(res, 'Member not found.', 404);
    persistPhoto(image, (avatarUrl) => commit({ ...state, members: state.members.map((item) => item === member
      ? { ...item, avatarUrl: avatarUrl || undefined, avatarCustomized: true } : item) }, res, avatarUrl && 'profilePhotoUploads'));
  });

  app.post('/api/groups', (req, res) => {
    const state = getState();
    const { name, description, emoji, visibility = 'private', memberId = res.locals.actor, photo, copyFromGroupId, copyGoalIds } = req.body ?? {};
    if (!state.members.some((member) => member.id === memberId)) return reject(res, 'Choose an existing member.');
    if ((res.locals.accountMember || req.get('X-Wishbook-Member') || state.members.some((member) => member.id === memberId && member.account)) && memberId !== res.locals.actor) return reject(res, 'Use your active member.', 403);
    res.locals.actor = memberId;
    if (!clean(name) || clean(name).length > 80) return reject(res, 'Enter a group name of up to 80 characters.');
    if (!validVisibility(visibility)) return reject(res, 'Choose Public or Private.');
    const image = decodePhoto(photo);
    if (photo != null && !image) return reject(res, photoError());
    const group = {
      id: randomUUID(), name: clean(name), description: clean(description).slice(0, 400),
      emoji: Array.from(clean(emoji)).slice(0, 8).join('') || '✦',
      color: colors[state.groups.length % colors.length], memberIds: [memberId], visibility, createdAt: clock(),
      ...(res.locals.accountMember ? { accountOwned: true } : {}),
    };
    const goals = copyFromGroupId !== undefined || copyGoalIds !== undefined ? copiedGoals(state, group, copyFromGroupId, copyGoalIds, res) : state.goals;
    if (!goals) return;
    persistPhoto(image, (imageUrl) => commit({ ...state, goals, groups: [...state.groups, imageUrl ? { ...group, imageUrl } : group] }, res, imageUrl && 'groupPhotoUploads'));
  });

  app.post('/api/groups/:groupId/copy-goals', (req, res) => {
    if (!res.locals.accountMember) return reject(res, 'Sign in to copy goals.', 401);
    const target = groupFor(req.params.groupId);
    if (!editGroup(target, res)) return;
    const { sourceGroupId, goalIds } = req.body ?? {};
    const state = getState();
    const goals = copiedGoals(state, target, sourceGroupId, goalIds, res);
    if (!goals) return;
    if (goals === state.goals) return res.json(viewState(state, res.locals.actor));
    commit({ ...state, goals }, res);
  });

  app.post('/api/groups/:groupId/invite', (req, res) => {
    if (!res.locals.accountMember) return reject(res, 'Sign in to share an invite.', 401);
    const group = groupFor(req.params.groupId);
    if (!editGroup(group, res)) return;
    const { reset = false } = req.body ?? {};
    if (typeof reset !== 'boolean') return reject(res, 'Choose whether to reset the invite link.');
    if (reset && group.memberIds[0] !== res.locals.actor) return reject(res, 'Only the group owner can reset the invite link.', 403);
    if (group.inviteCode && !reset) return res.json({ inviteCode: group.inviteCode });
    const inviteCode = randomBytes(18).toString('base64url');
    const state = getState();
    update({ ...state, groups: state.groups.map((item) => item === group ? { ...group, inviteCode } : item) });
    res.json({ inviteCode });
  });

  app.patch('/api/groups/:id', (req, res) => {
    const state = getState();
    const group = groupFor(req.params.id);
    if (!manageGroup(group, res)) return;
    const name = clean(req.body?.name);
    const { visibility = group.visibility, photo } = req.body ?? {};
    if (!name || name.length > 80) return reject(res, 'Enter a group name of up to 80 characters.');
    if (!validVisibility(visibility)) return reject(res, 'Choose Public or Private.');
    const image = decodePhoto(photo);
    if (photo != null && !image) return reject(res, photoError());
    persistPhoto(image, (imageUrl) => commit({ ...state, groups: state.groups.map((item) => item === group
      ? { ...item, name, visibility, ...(photo === undefined ? {} : { imageUrl: imageUrl || null }) } : item) }, res, imageUrl && 'groupPhotoUploads'));
  });

  app.delete('/api/groups/:id', (req, res) => {
    const state = getState();
    if (!manageGroup(groupFor(req.params.id), res)) return;
    const groups = state.groups.filter(({ id }) => id !== req.params.id);
    commit({ ...state, groups, goals: state.goals.filter((goal) => goal.groupId !== req.params.id),
      checkins: state.checkins.filter((item) => item.groupId !== req.params.id),
      unexpectedMoments: state.unexpectedMoments.filter((item) => item.groupId !== req.params.id) }, res);
  });

  app.post('/api/groups/:id/unexpected-moments', (req, res) => {
    const state = getState();
    const group = groupFor(req.params.id);
    if (!editGroup(group, res)) return;
    const year = req.body?.year;
    const text = clean(req.body?.text);
    if (!validYear(year) || !text || goalTitleLength(text) > 240) return reject(res, 'Choose a year and enter a moment up to 240 characters.');
    const moment = { id: randomUUID(), groupId: group.id, year, text };
    commit({ ...state, unexpectedMoments: [...state.unexpectedMoments, moment] }, res);
  });

  app.post('/api/groups/:id/members', (req, res) => {
    const state = getState();
    const group = groupFor(req.params.id);
    if (!manageGroup(group, res)) return;
    const name = clean(req.body?.name);
    const existing = state.members.find((member) => member.id === req.body?.memberId);
    if (req.body?.memberId && (!existing || ((publicMode() || group.accountOwned) &&
      !viewState(state, res.locals.actor).members.some((member) => member.id === existing.id)))) return reject(res, 'Member not found.', 404);
    if ((publicMode() || group.accountOwned) && !existing) return reject(res, 'Choose an existing signed-in member.');
    if (group.accountOwned && existing && !existing.account) return reject(res, 'Choose a signed-in member.');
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
    const state = getState();
    if (memberId === res.locals.actor ? !editGroup(group, res) : !manageGroup(group, res)) return;
    if (!group.memberIds.includes(memberId)) return reject(res, 'Group member not found.', 404);
    if (group.memberIds.length === 1) return reject(res, 'A group needs at least one member. Delete the group instead.');
    commit({ ...state, groups: state.groups.map((item) => item === group ? { ...group, memberIds: group.memberIds.filter((id) => id !== memberId) } : item),
      goals: state.goals.filter((goal) => goal.groupId !== group.id || goal.authorId !== memberId),
      checkins: state.checkins.filter((item) => item.groupId !== group.id || item.authorId !== memberId)
        .map((item) => item.groupId === group.id ? { ...item, comments: item.comments.filter((comment) => comment.authorId !== memberId) } : item) }, res);
  }
  app.delete('/api/groups/:id/members/:memberId', (req, res) => removeMember(groupFor(req.params.id), req.params.memberId, res));
  function membershipActor(req, res) {
    const state = getState();
    const memberId = req.body?.memberId;
    if (!state.members.some((member) => member.id === memberId)) { reject(res, 'Choose an existing member.'); return; }
    if ((res.locals.accountMember || req.get('X-Wishbook-Member') || state.members.some((member) => member.id === memberId && member.account)) && memberId !== res.locals.actor) { reject(res, 'Use your active member.', 403); return; }
    res.locals.actor = memberId;
    return memberId;
  }
  app.post('/api/groups/:id/leave', (req, res) => {
    const actor = membershipActor(req, res);
    if (actor) removeMember(groupFor(req.params.id), actor, res);
  });

  app.post('/api/groups/:id/join', (req, res) => {
    const state = getState();
    const group = groupFor(req.params.id);
    const actor = membershipActor(req, res);
    if (!actor) return;
    if (!group) return reject(res, 'Group not found.', 404);
    if ((publicMode() || group.accountOwned) && !canView(group, actor)) return reject(res, 'Group not found.', 404);
    if (group.visibility !== 'public') return reject(res, 'Private groups are invite-only.', 403);
    if (group.accountOwned && !res.locals.accountMember) return reject(res, 'Sign in to join this group.', 403);
    if (group.memberIds.includes(actor)) return reject(res, 'You already belong to this group.', 409);
    commit(addGroupMember(state, group, actor), res);
  });

  app.post(['/api/goals', '/api/goals/bulk'], (req, res) => {
    const state = getState();
    const { groupId, groupIds = [groupId], authorId, year, category, notes, titles, photo } = req.body ?? {};
    if (!Array.isArray(groupIds) || !groupIds.length || groupIds.length > 50 ||
      groupIds.some((id) => typeof id !== 'string' || !id) || new Set(groupIds).size !== groupIds.length ||
      (groupId !== undefined && (groupIds.length !== 1 || groupIds[0] !== groupId))) return reject(res, 'Choose up to 50 different groups.');
    for (const id of groupIds) {
      const group = groupFor(id);
      if (!editGroup(group, res)) return;
      if ((groupIds.length > 1 || publicMode() || group.accountOwned) && authorId !== res.locals.actor) return reject(res, 'Write goals as yourself.', 403);
      if (!group.memberIds.includes(authorId)) return reject(res, 'Choose a group, member, year, and category.');
    }
    if (!validYear(year) || !categories.includes(category)) {
      return reject(res, 'Choose a group, member, year, and category.');
    }
    if (!Array.isArray(titles) || !titles.length || titles.length > 50) return reject(res, 'Enter 1–50 goals.');
    if (titles.length * groupIds.length > 250) return reject(res, 'Choose fewer goals or groups (250 total copies per save).');
    for (const [index, title] of titles.entries()) {
      if (!clean(title)) return reject(res, `Enter a goal for item ${index + 1}.`);
      const length = goalTitleLength(title);
      if (length > MAX_GOAL_TITLE_LENGTH) return reject(res, `Goal ${index + 1}: ${length} / ${MAX_GOAL_TITLE_LENGTH} characters.`);
    }
    if (clean(notes).length > 2000) return reject(res, 'Keep notes to 2,000 characters or less.');
    const bulk = /\/bulk\/?$/i.test(req.path);
    const image = decodePhoto(photo);
    if (photo != null && (bulk || titles.length !== 1 || !image)) return reject(res, bulk || titles.length !== 1 ? 'Attach a photo to one goal at a time.' : photoError());
    const now = clock();
    return persistPhoto(image, (photoUrl) => {
      const goals = groupIds.flatMap((groupId) => titles.map((title) => ({
        id: randomUUID(), groupId, authorId, year, category, title: clean(title), notes: clean(notes),
        status: 'not_started', reactions: emptyReactions(), createdAt: now, updatedAt: now,
        ...(photoUrl ? { photoUrl } : {}),
      })));
      commit({ ...state, goals: [...state.goals, ...goals] }, res, bulk && 'quickListSaves');
    });
  });

  app.patch('/api/goals/:id', (req, res) => {
    const state = getState();
    const editable = editGoal(req.params.id, res);
    if (!editable) return;
    const { goal: original, group } = editable;
    if ((publicMode() || group.accountOwned) && original.authorId !== res.locals.actor) return reject(res, 'Only the author can edit this goal.', 403);
    const { title, notes, category, status, yearEndNote, undoRollover, photo } = req.body ?? {};
    if (title !== undefined && !validGoalTitle(clean(title))) return reject(res, `Enter a goal up to ${MAX_GOAL_TITLE_LENGTH} characters.`);
    if ((notes !== undefined && (typeof notes !== 'string' || clean(notes).length > 2000)) ||
      (yearEndNote !== undefined && (typeof yearEndNote !== 'string' || clean(yearEndNote).length > 2000)) ||
      (category !== undefined && !categories.includes(category)) ||
      (status !== undefined && !statuses.includes(status))) return reject(res, 'Check the goal details and try again.');
    const image = decodePhoto(photo);
    if (photo != null && !image) return reject(res, photoError());
    const now = clock();
    const sharedEdit = title !== undefined || category !== undefined || status !== undefined;
    const copies = sharedEdit && original.authorId === res.locals.actor
      ? goalCopies(original, state.goals.filter((goal) => goal.authorId === original.authorId && canParticipate(groupFor(goal.groupId), res.locals.actor)))
      : [original];
    const goals = new Map(state.goals.map((goal) => [goal.id, goal]));
    for (const current of copies) {
      const goal = { ...current, updatedAt: now,
        ...(title !== undefined ? { title: clean(title) } : {}),
        ...(category !== undefined ? { category } : {}),
        ...(status !== undefined ? { status } : {}),
        ...(current === original && notes !== undefined ? { notes: clean(notes) } : {}),
        ...(current === original && yearEndNote !== undefined ? { yearEndNote: clean(yearEndNote) } : {}),
      };
      if (current.status === 'rolled_over' && status && status !== 'rolled_over' && current.rolloverId) {
        const copy = goals.get(current.rolloverId);
        if (copy && !['remove', 'keep'].includes(undoRollover)) return reject(res, 'Choose whether to keep or remove the next-year copy.', 409);
        if (copy && undoRollover === 'remove') goals.delete(copy.id);
        if (!copy || undoRollover === 'remove') delete goal.rolloverId;
      }
      if (status === 'rolled_over' && !goals.has(goal.rolloverId)) {
        if (!validYear(goal.year + 1)) return reject(res, 'This goal cannot be rolled into the next year.');
        if (!validGoalTitle(goal.title)) return reject(res, `Shorten the goal to ${MAX_GOAL_TITLE_LENGTH} characters before rolling it over.`);
        goal.rolloverId = randomUUID();
        const { groupId, authorId, year, title, notes, category } = goal;
        goals.set(goal.rolloverId, { id: goal.rolloverId, groupId, authorId, year: year + 1, title, notes, category,
          status: 'not_started', reactions: emptyReactions(), createdAt: now, updatedAt: now });
      }
      goals.set(goal.id, goal);
    }
    return persistPhoto(image, (photoUrl) => {
      if (photo !== undefined) {
        const goal = goals.get(original.id);
        if (photoUrl) goal.photoUrl = photoUrl;
        else delete goal.photoUrl;
      }
      commit({ ...state, goals: [...goals.values()] }, res);
    });
  });

  app.post('/api/goals/:id/reactions', (req, res) => {
    const state = getState();
    const editable = editGoal(req.params.id, res);
    if (!editable) return;
    const { goal } = editable;
    const emoji = req.body?.emoji;
    if (!Object.hasOwn(emptyReactions(), emoji)) return reject(res, 'Choose a supported reaction.');
    const updated = { ...goal, updatedAt: clock(), reactions: { ...goal.reactions, [emoji]: goal.reactions[emoji] + 1 } };
    commit({ ...state, goals: state.goals.map((item) => item === goal ? updated : item) }, res);
  });

  app.delete('/api/goals/:id', (req, res) => {
    const state = getState();
    const editable = editGoal(req.params.id, res);
    if (!editable) return;
    const { goal, group } = editable;
    if ((publicMode() || group.accountOwned) && goal.authorId !== res.locals.actor) return reject(res, 'Only the author can delete this goal.', 403);
    const goals = state.goals.filter(({ id }) => id !== req.params.id);
    commit({ ...state, goals }, res);
  });

  app.use('/api', (_req, res) => reject(res, 'Endpoint not found.', 404));
  app.use(express.static(process.env.WISHBOOK_DIST ? resolve(process.env.WISHBOOK_DIST) : fileURLToPath(new URL('../dist/', import.meta.url))));
  app.use((error, _req, res, _next) => {
    if (error.status >= 400 && error.status < 500) return reject(res, 'Invalid request.', error.status);
    res.locals.storageFailed = true;
    console.error('[server] Request failed:', error.code ?? error.name);
    reject(res, 'GoalRats could not save your changes.', 500);
  });
  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  const app = await createPersistentApp();
  app.listen(port, '0.0.0.0', () => console.log(`GoalRats listening on port ${port}`));
}
