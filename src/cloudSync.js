// Supabase real-time sync layer.
// Requires a `rooms` table: room_id TEXT PRIMARY KEY, state JSONB NOT NULL DEFAULT '{}'
// Enable Realtime on the table in Supabase Dashboard → Database → Replication.
// Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to enable cross-device sharing.
// Without them the app works in local-only mode (same browser/device).

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export const isEnabled = () => !!SUPABASE_URL && !!SUPABASE_ANON_KEY;

let _supabase = null;
function getClient() {
  if (!_supabase && isEnabled()) {
    _supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  }
  return _supabase;
}

// Generate a short human-friendly room code (no 0/O/I/1 ambiguity)
export function generateRoomId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 6 }, () =>
    chars[Math.floor(Math.random() * chars.length)]
  ).join('');
}

// ─── In-memory cache ───────────────────────────────────────────────────────
// Always refreshed from the DB before each push to prevent stale overwrites.
const _cache = {}; // { roomId: { session, votes, reveal, heartbeat } }
const _pushTimers = {};
const _pendingChanges = {}; // { roomId: { 'pp:session': val, ... } } - changes to merge on next push

function deepMerge(base, overlay) {
  if (!overlay || typeof overlay !== 'object') return base ?? overlay;
  if (!base || typeof base !== 'object') return overlay;
  const result = { ...base };
  for (const key of Object.keys(overlay)) {
    if (
      overlay[key] !== null &&
      typeof overlay[key] === 'object' &&
      !Array.isArray(overlay[key]) &&
      base[key] &&
      typeof base[key] === 'object' &&
      !Array.isArray(base[key])
    ) {
      result[key] = deepMerge(base[key], overlay[key]);
    } else {
      result[key] = overlay[key];
    }
  }
  return result;
}

function applyKeyToState(state, localKey, value) {
  const [group, ...rest] = localKey.replace(/^pp:/, '').split(':');
  if (!rest.length) {
    if (value == null) delete state[group];
    else state[group] = value;
  } else {
    const subKey = rest.join(':');
    if (!state[group]) state[group] = {};
    if (value == null) delete state[group][subKey];
    else state[group][subKey] = value;
  }
}

async function _push(roomId) {
  if (!isEnabled()) return;
  const sb = getClient();
  const changes = _pendingChanges[roomId];
  if (!changes || !Object.keys(changes).length) return;
  delete _pendingChanges[roomId];

  try {
    // 1. Fetch latest server state to avoid overwriting concurrent writes
    const { data: rows } = await sb
      .from('rooms')
      .select('state')
      .eq('room_id', roomId)
      .limit(1);

    const serverState = rows?.[0]?.state ?? {};
    // 2. Deep-merge server state with our local cache (which was seeded from server)
    const merged = deepMerge(serverState, _cache[roomId] ?? {});
    // 3. Apply pending changes on top
    const final = { ...merged };
    for (const [k, v] of Object.entries(changes)) {
      applyKeyToState(final, k, v);
    }
    // 4. Update cache to reflect true server state
    _cache[roomId] = final;

    // 5. Upsert
    await sb.from('rooms').upsert({ room_id: roomId, state: final });
  } catch (e) {
    console.warn('[cloudSync.push]', e);
    // Restore pending changes so they can be retried
    _pendingChanges[roomId] = { ...(changes || {}), ...(_pendingChanges[roomId] || {}) };
  }
}

// Write a key to the cloud room (debounced, with safe merge)
export function cloudSet(roomId, localKey, value) {
  if (!isEnabled()) return;
  // Track pending changes separately from cache
  if (!_pendingChanges[roomId]) _pendingChanges[roomId] = {};
  _pendingChanges[roomId][localKey] = value;
  // Also optimistically update local cache
  if (!_cache[roomId]) _cache[roomId] = {};
  applyKeyToState(_cache[roomId], localKey, value);

  clearTimeout(_pushTimers[roomId]);
  _pushTimers[roomId] = setTimeout(() => _push(roomId), 150);
}

// Read all room data from Supabase.
export async function cloudPull(roomId) {
  if (!isEnabled()) return null;
  const sb = getClient();
  try {
    const { data: rows, error } = await sb
      .from('rooms')
      .select('state')
      .eq('room_id', roomId)
      .limit(1);
    if (error || !rows?.length) return null;
    const state = rows[0].state;
    _cache[roomId] = state ? { ...state } : {};
    return state;
  } catch (e) {
    console.warn('[cloudSync.pull]', e);
    return null;
  }
}

// Subscribe to real-time changes for a room.
// `onUpdate(state)` is called whenever the server state changes.
// Returns an unsubscribe function.
export function cloudSubscribe(roomId, onUpdate) {
  if (!isEnabled()) return () => {};
  const sb = getClient();
  const channel = sb
    .channel(`room-${roomId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'rooms',
        filter: `room_id=eq.${roomId}`,
      },
      (payload) => {
        const state = payload.new?.state;
        if (state) {
          _cache[roomId] = { ...state };
          onUpdate(state);
        }
      }
    )
    .subscribe();

  return () => {
    sb.removeChannel(channel);
  };
}

// Delete entire room from Supabase
export async function cloudDelete(roomId) {
  if (!isEnabled()) return;
  delete _cache[roomId];
  delete _pendingChanges[roomId];
  clearTimeout(_pushTimers[roomId]);
  const sb = getClient();
  try {
    await sb.from('rooms').delete().eq('room_id', roomId);
  } catch (e) {
    console.warn('[cloudSync.delete]', e);
  }
}
