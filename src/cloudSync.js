// Firebase Realtime Database REST API sync layer.
// Set VITE_FIREBASE_DB_URL to your Firebase RTDB URL to enable cross-device sharing.
// Without it the app works in local-only mode (same browser/device).

const DB_URL = (import.meta.env.VITE_FIREBASE_DB_URL || '').replace(/\/$/, '');

export const isEnabled = () => !!DB_URL;

// Generate a short human-friendly room code (no 0/O/I/1 ambiguity)
export function generateRoomId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 6 }, () =>
    chars[Math.floor(Math.random() * chars.length)]
  ).join('');
}

// Map local storage key (pp:X:Y) to a Firebase path segment (X/Y)
function toPath(localKey) {
  return localKey.replace(/^pp:/, '').replace(/:/g, '/');
}

// Write a single key to Firebase (fire-and-forget)
export async function cloudSet(roomId, localKey, value) {
  if (!DB_URL) return;
  const path = toPath(localKey);
  const url = `${DB_URL}/rooms/${roomId}/${path}.json`;
  try {
    if (value == null) {
      await fetch(url, { method: 'DELETE' });
    } else {
      await fetch(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(value),
      });
    }
  } catch (e) {
    console.warn('[cloudSync.set]', localKey, e);
  }
}

// Read all room data from Firebase.
// Returns { session, votes: {round: {...}}, reveal: {round: bool}, heartbeat: {name: ts} }
// or null on failure.
export async function cloudPull(roomId) {
  if (!DB_URL) return null;
  try {
    const r = await fetch(`${DB_URL}/rooms/${roomId}.json`);
    if (!r.ok) return null;
    const data = await r.json();
    return data && typeof data === 'object' ? data : null;
  } catch (e) {
    console.warn('[cloudSync.pull]', e);
    return null;
  }
}

// Delete entire room from Firebase
export async function cloudDelete(roomId) {
  if (!DB_URL) return;
  try {
    await fetch(`${DB_URL}/rooms/${roomId}.json`, { method: 'DELETE' });
  } catch (e) {
    console.warn('[cloudSync.delete]', e);
  }
}
