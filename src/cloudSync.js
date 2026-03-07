// Supabase REST API sync layer.
// Requires a `rooms` table: room_id TEXT PRIMARY KEY, state JSONB NOT NULL DEFAULT '{}'
// Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to enable cross-device sharing.
// Without them the app works in local-only mode (same browser/device).

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export const isEnabled = () => !!SUPABASE_URL && !!SUPABASE_ANON_KEY;

// Generate a short human-friendly room code (no 0/O/I/1 ambiguity)
export function generateRoomId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 6 }, () =>
    chars[Math.floor(Math.random() * chars.length)]
  ).join('');
}

const authHeaders = () => ({
  'Content-Type': 'application/json',
  'apikey': SUPABASE_ANON_KEY,
  'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
});

// ─── In-memory cache ───────────────────────────────────────────────────────
// We maintain a local copy of each room's full state so that per-key writes
// (store.set) can be accumulated and pushed as a single full-state upsert.
const _cache = {}; // { roomId: { session, votes, reveal, heartbeat } }
const _pushTimers = {};

function applyKeyToCache(roomId, localKey, value) {
  if (!_cache[roomId]) _cache[roomId] = {};
  const state = _cache[roomId];
  // pp:session      → state.session
  // pp:votes:3      → state.votes['3']
  // pp:reveal:3     → state.reveal['3']
  // pp:heartbeat:Al → state.heartbeat['Al']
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
  if (!isEnabled() || !_cache[roomId]) return;
  try {
    await fetch(`${SUPABASE_URL}/rest/v1/rooms`, {
      method: 'POST',
      headers: { ...authHeaders(), 'Prefer': 'resolution=merge-duplicates' },
      body: JSON.stringify({ room_id: roomId, state: _cache[roomId] }),
    });
  } catch (e) {
    console.warn('[cloudSync.push]', e);
  }
}

// Write a key to the cloud room (debounced full-state push)
export function cloudSet(roomId, localKey, value) {
  if (!isEnabled()) return;
  applyKeyToCache(roomId, localKey, value);
  clearTimeout(_pushTimers[roomId]);
  _pushTimers[roomId] = setTimeout(() => _push(roomId), 200);
}

// Read all room data from Supabase.
// Returns { session, votes, reveal, heartbeat } or null on failure.
export async function cloudPull(roomId) {
  if (!isEnabled()) return null;
  try {
    const r = await fetch(
      `${SUPABASE_URL}/rest/v1/rooms?room_id=eq.${roomId}&select=state`,
      { headers: authHeaders() }
    );
    if (!r.ok) return null;
    const rows = await r.json();
    if (!Array.isArray(rows) || !rows.length) return null;
    const state = rows[0].state;
    // Seed the cache so incremental writes merge into existing data
    _cache[roomId] = state ? { ...state } : {};
    return state;
  } catch (e) {
    console.warn('[cloudSync.pull]', e);
    return null;
  }
}

// Delete entire room from Supabase
export async function cloudDelete(roomId) {
  if (!isEnabled()) return;
  delete _cache[roomId];
  clearTimeout(_pushTimers[roomId]);
  try {
    await fetch(
      `${SUPABASE_URL}/rest/v1/rooms?room_id=eq.${roomId}`,
      { method: 'DELETE', headers: authHeaders() }
    );
  } catch (e) {
    console.warn('[cloudSync.delete]', e);
  }
}
