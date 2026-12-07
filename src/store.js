import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR } from './config.js';

const STATE_FILE = path.join(DATA_DIR, 'state.json');

const DEFAULT_STATE = {
  guilds: {},
  channels: {},
  waitingRooms: {},
};

const DEFAULT_NAME_TEMPLATE = "{username}'s VC";

let state = structuredClone(DEFAULT_STATE);
let writeQueue = Promise.resolve();

export function normalizeGuildConfig(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const hubs = [];
  const seenJoinIds = new Set();

  if (Array.isArray(raw.hubs)) {
    for (const h of raw.hubs) {
      if (!h || typeof h !== 'object' || !h.joinToCreateChannelId) continue;
      if (seenJoinIds.has(h.joinToCreateChannelId)) continue;
      seenJoinIds.add(h.joinToCreateChannelId);
      hubs.push({
        joinToCreateChannelId: h.joinToCreateChannelId,
        categoryId: h.categoryId ?? null,
        interfaceChannelId: h.interfaceChannelId ?? null,
        interfaceMessageId: h.interfaceMessageId ?? null,
        defaultNameTemplate: h.defaultNameTemplate || DEFAULT_NAME_TEMPLATE,
      });
    }
  }

  // Migrate legacy single-hub fields into hubs[]
  if (raw.joinToCreateChannelId && !seenJoinIds.has(raw.joinToCreateChannelId)) {
    hubs.push({
      joinToCreateChannelId: raw.joinToCreateChannelId,
      categoryId: raw.categoryId ?? null,
      interfaceChannelId: raw.interfaceChannelId ?? null,
      interfaceMessageId: raw.interfaceMessageId ?? null,
      defaultNameTemplate: raw.defaultNameTemplate || DEFAULT_NAME_TEMPLATE,
    });
  }

  return {
    stayBotIds: Array.isArray(raw.stayBotIds) ? raw.stayBotIds : [],
    allowAnyBotStay: typeof raw.allowAnyBotStay === 'boolean' ? raw.allowAnyBotStay : null,
    hubs,
  };
}

export async function loadStore() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    const normalizedGuilds = {};
    if (parsed.guilds && typeof parsed.guilds === 'object') {
      for (const [guildId, cfg] of Object.entries(parsed.guilds)) {
        const norm = normalizeGuildConfig(cfg);
        if (norm) normalizedGuilds[guildId] = norm;
      }
    }
    state = {
      guilds: normalizedGuilds,
      channels: parsed.channels && typeof parsed.channels === 'object' ? parsed.channels : {},
      waitingRooms: parsed.waitingRooms && typeof parsed.waitingRooms === 'object' ? parsed.waitingRooms : {},
    };
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error('[Store] Failed to load state.json, starting fresh:', err.message);
    }
    state = structuredClone(DEFAULT_STATE);
    await saveStore();
  }
  return state;
}

export function saveStore() {
  const snapshot = JSON.stringify(state, null, 2);
  writeQueue = writeQueue
    .then(async () => {
      await fs.mkdir(DATA_DIR, { recursive: true });
      const tmp = `${STATE_FILE}.tmp`;
      await fs.writeFile(tmp, snapshot, 'utf8');
      await fs.rename(tmp, STATE_FILE);
    })
    .catch((err) => {
      console.error('[Store] Failed to save state.json:', err);
    });
  return writeQueue;
}

function ensureGuildConfig(guildId) {
  const existing = normalizeGuildConfig(state.guilds[guildId]);
  if (existing) {
    state.guilds[guildId] = existing;
    return existing;
  }
  const fresh = {
    stayBotIds: [],
    allowAnyBotStay: null,
    hubs: [],
  };
  state.guilds[guildId] = fresh;
  return fresh;
}

export function getGuildConfig(guildId) {
  return normalizeGuildConfig(state.guilds[guildId]);
}

export async function setGuildConfig(guildId, patch) {
  const current = ensureGuildConfig(guildId);
  state.guilds[guildId] = normalizeGuildConfig({ ...current, ...patch });
  await saveStore();
  return state.guilds[guildId];
}

export function getGuildHubs(guildId) {
  return getGuildConfig(guildId)?.hubs ?? [];
}

export function getGuildHubByJoinChannel(guildId, joinChannelId) {
  if (!joinChannelId) return null;
  return getGuildHubs(guildId).find((h) => h.joinToCreateChannelId === joinChannelId) ?? null;
}

export async function upsertGuildHub(guildId, hubInput) {
  const current = ensureGuildConfig(guildId);
  const entry = {
    joinToCreateChannelId: hubInput.joinToCreateChannelId,
    categoryId: hubInput.categoryId ?? null,
    interfaceChannelId: hubInput.interfaceChannelId ?? null,
    interfaceMessageId: hubInput.interfaceMessageId ?? null,
    defaultNameTemplate: hubInput.defaultNameTemplate || DEFAULT_NAME_TEMPLATE,
  };

  const idx = current.hubs.findIndex(
    (h) => h.joinToCreateChannelId === entry.joinToCreateChannelId
  );
  if (idx >= 0) {
    current.hubs[idx] = { ...current.hubs[idx], ...entry };
  } else {
    current.hubs.push(entry);
  }

  await saveStore();
  return idx >= 0 ? current.hubs[idx] : entry;
}

export async function removeGuildHub(guildId, joinChannelId) {
  const current = ensureGuildConfig(guildId);
  const before = current.hubs.length;
  current.hubs = current.hubs.filter((h) => h.joinToCreateChannelId !== joinChannelId);
  if (current.hubs.length === before) return false;
  await saveStore();
  return true;
}

export function getTempChannel(channelId) {
  return state.channels[channelId] ?? null;
}

export function getAllTempChannels() {
  return Object.values(state.channels);
}

export function getTempChannelByWaitingRoom(waitingRoomId) {
  const mainId = state.waitingRooms[waitingRoomId];
  if (!mainId) return null;
  return state.channels[mainId] ?? null;
}

export async function upsertTempChannel(record) {
  state.channels[record.channelId] = record;
  if (record.waitingRoomId) {
    state.waitingRooms[record.waitingRoomId] = record.channelId;
  }
  await saveStore();
  return record;
}

export async function removeWaitingRoomMapping(waitingRoomId) {
  if (!waitingRoomId) return;
  delete state.waitingRooms[waitingRoomId];
  await saveStore();
}

export async function deleteTempChannelRecord(channelId) {
  const existing = state.channels[channelId];
  if (!existing) return;
  if (existing.waitingRoomId) {
    delete state.waitingRooms[existing.waitingRoomId];
  }
  delete state.channels[channelId];
  await saveStore();
}

