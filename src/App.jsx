import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
} from 'react';
import {
  isEnabled as cloudEnabled,
  generateRoomId,
  cloudSet,
  cloudPull,
  cloudDelete,
  cloudSubscribe,
} from './cloudSync.js';
import {
  Users,
  RefreshCw,
  CheckCircle,
  Copy,
  Edit2,
  BarChart2,
  AlertCircle,
  X,
  Moon,
  Sun,
  RotateCcw,
  Check,
  LogIn,
  Timer,
  Eye,
  Coffee,
  Wifi,
  Hash,
  Play,
  Square,
  Settings,
  Share2,
  Plus,
} from 'lucide-react';

// ─────────────────────────────────────────────────────────────
// Storage abstraction (window.storage with localStorage fallback)
// ─────────────────────────────────────────────────────────────

const store = {
  _roomId: null,
  setRoom(id) { this._roomId = id; },
  get(key) {
    try {
      if (typeof window !== 'undefined' && window.storage?.get) {
        return window.storage.get(key);
      }
      const v = localStorage.getItem(key);
      return v != null ? JSON.parse(v) : null;
    } catch (e) {
      console.warn('[store.get]', key, e);
      return null;
    }
  },
  // Write to local storage only (no cloud sync) — used when applying remote data
  _rawSet(key, value) {
    try {
      if (typeof window !== 'undefined' && window.storage?.set) {
        window.storage.set(key, value, true);
      } else {
        if (value == null) {
          localStorage.removeItem(key);
        } else {
          localStorage.setItem(key, JSON.stringify(value));
        }
      }
      return true;
    } catch (e) {
      console.warn('[store._rawSet]', key, e);
      return false;
    }
  },
  set(key, value) {
    const ok = this._rawSet(key, value);
    if (ok && this._roomId) cloudSet(this._roomId, key, value);
    return ok;
  },
};

// ─────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────

const POLL_INTERVAL = 1500;
const HEARTBEAT_INTERVAL = 3000;
const OFFLINE_THRESHOLD = 10_000;

// Session stored at pp:session
// Votes stored at pp:votes:{round}
// Reveal stored at pp:reveal:{round}
// Heartbeat at pp:heartbeat:{username}
const KEYS = {
  SESSION: 'pp:session',
  votes: (r) => `pp:votes:${r}`,
  reveal: (r) => `pp:reveal:${r}`,
  heartbeat: (u) => `pp:heartbeat:${u}`,
};

const SCALES = {
  fibonacci: {
    label: 'Fibonacci',
    values: ['1', '2', '3', '5', '8', '13', '21', '?', '☕'],
  },
  tshirt: {
    label: 'T-Shirt',
    values: ['XS', 'S', 'M', 'L', 'XL', 'XXL', '?', '☕'],
  },
};

const TSHIRT_MAP = { XS: 1, S: 2, M: 3, L: 5, XL: 8, XXL: 13 };

// ─────────────────────────────────────────────────────────────
// Statistics
// ─────────────────────────────────────────────────────────────

function computeStats(voteMap) {
  const rawValues = Object.values(voteMap);
  if (!rawValues.length) return null;

  const numeric = rawValues
    .filter((v) => v !== '?' && v !== '☕')
    .map((v) => {
      if (TSHIRT_MAP[v] !== undefined) return TSHIRT_MAP[v];
      const n = Number(v);
      return isFinite(n) ? n : null;
    })
    .filter((v) => v !== null);

  if (!numeric.length) return { hasNumeric: false, total: rawValues.length };

  const sorted = [...numeric].sort((a, b) => a - b);
  const n = sorted.length;
  const sum = sorted.reduce((a, b) => a + b, 0);
  const avg = +(sum / n).toFixed(1);
  const median =
    n % 2 === 0
      ? +((sorted[n / 2 - 1] + sorted[n / 2]) / 2).toFixed(1)
      : sorted[Math.floor(n / 2)];
  const min = sorted[0];
  const max = sorted[n - 1];
  const variance = sorted.reduce((acc, v) => acc + (v - avg) ** 2, 0) / n;
  const stdDev = +Math.sqrt(variance).toFixed(2);

  const uniqueNonSpecial = new Set(
    rawValues.filter((v) => v !== '?' && v !== '☕')
  );
  const allSame =
    uniqueNonSpecial.size === 1 && numeric.length === rawValues.length;
  const spread = max - min;
  const level = allSame ? 'consensus' : spread <= 2 ? 'close' : 'divergent';

  return {
    hasNumeric: true,
    avg,
    median,
    min,
    max,
    stdDev,
    level,
    allSame,
    total: rawValues.length,
    numericCount: n,
  };
}

function isOutlier(vote, stats) {
  if (!stats?.hasNumeric) return false;
  const n =
    TSHIRT_MAP[vote] !== undefined ? TSHIRT_MAP[vote] : Number(vote);
  if (!isFinite(n)) return false;
  return Math.abs(n - stats.median) > stats.stdDev * 1.5 && stats.stdDev > 0;
}

// ─────────────────────────────────────────────────────────────
// Confetti
// ─────────────────────────────────────────────────────────────

function Confetti({ active }) {
  const canvasRef = useRef(null);
  const rafRef = useRef(null);

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const colors = [
      '#f43f5e', '#fb923c', '#facc15',
      '#4ade80', '#60a5fa', '#a78bfa', '#f472b6',
    ];
    const particles = Array.from({ length: 180 }, () => ({
      x: Math.random() * canvas.width,
      y: -20 - Math.random() * 120,
      size: 5 + Math.random() * 7,
      color: colors[Math.floor(Math.random() * colors.length)],
      vx: (Math.random() - 0.5) * 5,
      vy: 3 + Math.random() * 5,
      rotation: Math.random() * 360,
      rotVel: (Math.random() - 0.5) * 6,
      shape: Math.random() > 0.5 ? 'rect' : 'circle',
    }));

    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      let alive = false;
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.06;
        p.rotation += p.rotVel;
        if (p.y < canvas.height + 30) alive = true;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate((p.rotation * Math.PI) / 180);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = Math.max(0, 1 - p.y / (canvas.height * 1.1));
        if (p.shape === 'rect') {
          ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
        } else {
          ctx.beginPath();
          ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
      if (alive) rafRef.current = requestAnimationFrame(draw);
    };

    rafRef.current = requestAnimationFrame(draw);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [active]);

  if (!active) return null;
  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 pointer-events-none z-50"
      style={{ width: '100%', height: '100%' }}
    />
  );
}

// ─────────────────────────────────────────────────────────────
// Selectable voting card
// ─────────────────────────────────────────────────────────────

function SelectCard({ value, selected, onClick }) {
  const isSpecial = value === '?' || value === '☕';
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        'relative w-14 h-20 md:w-16 md:h-24 rounded-xl border-2 flex flex-col items-center justify-center',
        'font-bold text-lg select-none transition-all duration-150',
        selected
          ? 'bg-blue-600 border-blue-400 text-white -translate-y-4 shadow-xl shadow-blue-500/40 scale-105'
          : isSpecial
          ? 'bg-gray-700 border-gray-600 text-gray-300 hover:bg-gray-600 hover:border-gray-500 hover:-translate-y-2'
          : 'bg-gray-700 border-gray-600 text-white hover:bg-gray-600 hover:border-gray-500 hover:-translate-y-3 hover:shadow-lg',
      ].join(' ')}
    >
      {value === '☕' ? (
        <>
          <Coffee size={18} />
          <span className="text-xs mt-0.5">break</span>
        </>
      ) : (
        value
      )}
      {selected && (
        <span className="absolute -top-2 -right-2 w-5 h-5 bg-green-500 rounded-full flex items-center justify-center shadow">
          <Check size={10} className="text-white" />
        </span>
      )}
    </button>
  );
}

// ─────────────────────────────────────────────────────────────
// Revealed vote card
// ─────────────────────────────────────────────────────────────

function RevealCard({ value, voter, outlier, level }) {
  const borderColor = outlier
    ? 'border-red-500 bg-red-900/40'
    : level === 'consensus'
    ? 'border-green-500 bg-green-900/30'
    : 'border-gray-600 bg-gray-700';

  return (
    <div className="flex flex-col items-center gap-1.5">
      <div
        className={[
          'w-14 h-20 md:w-16 md:h-24 rounded-xl border-2 flex items-center justify-center',
          'font-bold text-xl shadow-lg animate-bounce-in',
          borderColor,
        ].join(' ')}
      >
        {value === '☕' ? <Coffee size={20} /> : value}
      </div>
      <span className="text-xs text-gray-400 max-w-[64px] truncate text-center">
        {voter}
      </span>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Online dot
// ─────────────────────────────────────────────────────────────

function StatusDot({ status }) {
  if (status === 'online')
    return <span className="w-2 h-2 rounded-full bg-green-400 shrink-0" />;
  if (status === 'away')
    return <span className="w-2 h-2 rounded-full bg-yellow-400 shrink-0" />;
  return <span className="w-2 h-2 rounded-full bg-gray-500 shrink-0" />;
}

// ─────────────────────────────────────────────────────────────
// Main component
// ─────────────────────────────────────────────────────────────

export default function PlanningPoker() {
  // ── Local state ──────────────────────────────────────────
  const [userName, setUserName] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [darkMode, setDarkMode] = useState(true);
  const [error, setError] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState(null);
  const [showConfetti, setShowConfetti] = useState(false);

  // ── Shared state (mirrored from storage) ──────────────────
  // session: { name, scale, customValues, facilitator, participants, topic, round }
  const [session, setSession] = useState(null);
  const [votes, setVotes] = useState({});
  const [revealed, setRevealed] = useState(false);
  const [participants, setParticipants] = useState({}); // { name → timestamp }
  const [round, setRound] = useState(1);

  // ── Setup form ───────────────────────────────────────────
  const [setupMode, setSetupMode] = useState(false);
  const [setupName, setSetupName] = useState('');
  const [setupTopic, setSetupTopic] = useState('');
  const [setupScale, setSetupScale] = useState('fibonacci');
  const [setupCustom, setSetupCustom] = useState('');

  // ── Topic editing ─────────────────────────────────────────
  const [editingTopic, setEditingTopic] = useState(false);
  const [editTopicVal, setEditTopicVal] = useState('');

  // ── Timer ─────────────────────────────────────────────────
  const [showTimer, setShowTimer] = useState(false);
  const [timerSeconds, setTimerSeconds] = useState(0);
  const [timerLimit, setTimerLimit] = useState(60);
  const [timerRunning, setTimerRunning] = useState(false);

  // ── Room / sharing ────────────────────────────────────────
  const [roomId, setRoomId] = useState(null);
  const [loadingRoom, setLoadingRoom] = useState(false);

  // ── Refs ──────────────────────────────────────────────────
  const pollRef = useRef(null);
  const heartbeatRef = useRef(null);
  const timerRef = useRef(null);
  const userRef = useRef('');
  const roomIdRef = useRef(null);
  const prevRevealedRef = useRef(false);
  const prevVoteCountRef = useRef(0);
  const toastTimeoutRef = useRef(null);

  useEffect(() => {
    userRef.current = userName;
  }, [userName]);

  // ── Derived ───────────────────────────────────────────────
  const isFacilitator = useMemo(
    () => !!session && session.facilitator === userName,
    [session, userName]
  );

  const scale = useMemo(() => {
    if (!session) return SCALES.fibonacci.values;
    if (session.scale === 'custom') return session.customValues || [];
    return SCALES[session.scale]?.values ?? SCALES.fibonacci.values;
  }, [session]);

  const onlineStatus = useMemo(() => {
    const now = Date.now();
    return Object.fromEntries(
      Object.entries(participants).map(([name, ts]) => {
        const age = now - ts;
        return [
          name,
          age < OFFLINE_THRESHOLD ? 'online' : age < 30_000 ? 'away' : 'offline',
        ];
      })
    );
  }, [participants]);

  const onlineCount = useMemo(
    () => Object.values(onlineStatus).filter((s) => s === 'online').length,
    [onlineStatus]
  );

  const voteCount = Object.keys(votes).length;
  const myVote = votes[userName];
  const stats = revealed ? computeStats(votes) : null;

  // ─────────────────────────────────────────────────────────
  // Toast helper
  // ─────────────────────────────────────────────────────────

  const showToast = useCallback((msg, duration = 3000) => {
    clearTimeout(toastTimeoutRef.current);
    setToast(msg);
    toastTimeoutRef.current = setTimeout(() => setToast(null), duration);
  }, []);

  // ─────────────────────────────────────────────────────────
  // Room sync helpers
  // ─────────────────────────────────────────────────────────

  // Apply Firebase room data to localStorage without triggering another cloud sync
  const applyRoomData = useCallback((data) => {
    if (!data || typeof data !== 'object') return;
    if ('session' in data) store._rawSet('pp:session', data.session);
    if (data.votes) Object.entries(data.votes).forEach(([r, v]) => store._rawSet(`pp:votes:${r}`, v));
    if (data.reveal) Object.entries(data.reveal).forEach(([r, v]) => store._rawSet(`pp:reveal:${r}`, v));
    if (data.heartbeat) Object.entries(data.heartbeat).forEach(([n, ts]) => store._rawSet(`pp:heartbeat:${n}`, ts));
  }, []);

  const activateRoom = useCallback((id) => {
    store.setRoom(id);
    roomIdRef.current = id;
    setRoomId(id);
    const url = new URL(window.location.href);
    url.searchParams.set('room', id);
    window.history.replaceState({}, '', url.toString());
  }, []);

  // On mount: read ?room= from URL and fetch initial state from Firebase
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const r = params.get('room');
    if (!r) return;
    store.setRoom(r);
    roomIdRef.current = r;
    setRoomId(r);
    if (!cloudEnabled()) return;
    setLoadingRoom(true);
    cloudPull(r)
      .then((data) => { applyRoomData(data); })
      .catch(() => {})
      .finally(() => setLoadingRoom(false));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ─────────────────────────────────────────────────────────
  // Storage load
  // ─────────────────────────────────────────────────────────

  const loadState = useCallback(() => {
    try {
      const sess = store.get(KEYS.SESSION);
      setSession(sess);

      if (sess) {
        const r = sess.round ?? 1;
        const v = store.get(KEYS.votes(r)) || {};
        const rev = store.get(KEYS.reveal(r)) || false;
        setVotes(v);
        setRevealed(rev);
        setRound(r);

        // Heartbeats
        const parts = {};
        (sess.participants || []).forEach((name) => {
          const ts = store.get(KEYS.heartbeat(name));
          if (ts) parts[name] = ts;
        });
        setParticipants(parts);
      }
    } catch (e) {
      console.error('loadState error', e);
    }
  }, []);

  // After initial room fetch completes, refresh UI from localStorage
  useEffect(() => {
    if (!loadingRoom) loadState();
  }, [loadingRoom, loadState]);

  // ─────────────────────────────────────────────────────────
  // Realtime subscription + polling fallback + heartbeat
  // ─────────────────────────────────────────────────────────

  useEffect(() => {
    if (!userName) return;

    // Realtime: fires immediately whenever DB changes
    let unsubscribe = () => {};
    if (roomIdRef.current && cloudEnabled()) {
      unsubscribe = cloudSubscribe(roomIdRef.current, (data) => {
        applyRoomData(data);
        loadState();
      });
    }

    // Polling fallback (less frequent now that Realtime covers most updates)
    pollRef.current = setInterval(async () => {
      setSyncing(true);
      if (roomIdRef.current && cloudEnabled()) {
        const data = await cloudPull(roomIdRef.current);
        if (data) applyRoomData(data);
      }
      loadState();
      setTimeout(() => setSyncing(false), 300);
    }, POLL_INTERVAL);

    heartbeatRef.current = setInterval(() => {
      const u = userRef.current;
      if (u) store.set(KEYS.heartbeat(u), Date.now());
    }, HEARTBEAT_INTERVAL);

    store.set(KEYS.heartbeat(userName), Date.now());

    return () => {
      unsubscribe();
      clearInterval(pollRef.current);
      clearInterval(heartbeatRef.current);
    };
  }, [userName, loadState]);

  useEffect(() => {
    loadState();
  }, [loadState]);

  // Confetti on reveal transition (consensus)
  useEffect(() => {
    if (revealed && !prevRevealedRef.current && voteCount > 0) {
      const s = computeStats(votes);
      if (s?.allSame) {
        setShowConfetti(true);
        showToast('🎉 Instant consensus!');
        setTimeout(() => setShowConfetti(false), 5000);
      }
    }
    prevRevealedRef.current = revealed;
  }, [revealed, votes, voteCount, showToast]);

  // "All votes in" notification
  useEffect(() => {
    if (
      voteCount > prevVoteCountRef.current &&
      voteCount >= onlineCount &&
      onlineCount > 0 &&
      !revealed
    ) {
      showToast('🔔 All votes are in!');
    }
    prevVoteCountRef.current = voteCount;
  }, [voteCount, onlineCount, revealed, showToast]);

  // Timer
  useEffect(() => {
    if (!timerRunning) {
      clearInterval(timerRef.current);
      return;
    }
    timerRef.current = setInterval(() => {
      setTimerSeconds((s) => {
        if (s >= timerLimit) {
          setTimerRunning(false);
          showToast('⏰ Time is up!');
          return s;
        }
        return s + 1;
      });
    }, 1000);
    return () => clearInterval(timerRef.current);
  }, [timerRunning, timerLimit, showToast]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!session || revealed || !userName) return;
    const handler = (e) => {
      if (
        e.target.tagName === 'INPUT' ||
        e.target.tagName === 'TEXTAREA' ||
        e.metaKey ||
        e.ctrlKey
      )
        return;
      const idx = parseInt(e.key, 10);
      if (!isNaN(idx) && idx >= 1 && idx <= scale.length) {
        handleVote(scale[idx - 1]);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [session, revealed, scale, userName]);

  // ─────────────────────────────────────────────────────────
  // Storage write helpers
  // ─────────────────────────────────────────────────────────

  const writeSession = useCallback(
    (updates) => {
      const updated = { ...session, ...updates };
      const ok = store.set(KEYS.SESSION, updated);
      if (ok) setSession(updated);
      else setError('Failed to save session.');
      return ok;
    },
    [session]
  );

  // ─────────────────────────────────────────────────────────
  // Event handlers
  // ─────────────────────────────────────────────────────────

  const handleJoin = async (e) => {
    e.preventDefault();
    const name = nameInput.trim();
    if (!name) return;

    // If joining via invite link, pull fresh room state so we see the session
    // immediately without relying on the earlier (possibly incomplete) background pull.
    let freshSession = null;
    if (roomIdRef.current && cloudEnabled()) {
      try {
        const data = await cloudPull(roomIdRef.current);
        if (data) {
          applyRoomData(data);
          freshSession = data.session ?? null;
        }
      } catch (_) { /* ignore — fall back to localStorage */ }
    }

    // Fall back to whatever is already in localStorage
    const sess = freshSession ?? store.get(KEYS.SESSION);
    if (sess) {
      const list = sess.participants || [];
      if (!list.includes(name)) {
        const updated = { ...sess, participants: [...list, name] };
        store.set(KEYS.SESSION, updated);
        freshSession = updated;
      } else {
        freshSession = sess;
      }
    }

    store.set(KEYS.heartbeat(name), Date.now());
    // Directly update React state — don't go through localStorage round-trip
    if (freshSession) setSession(freshSession);
    setUserName(name);
  };

  const handleCreateSession = (e) => {
    e.preventDefault();
    if (!setupName.trim()) {
      setError('Please enter a session name.');
      return;
    }
    if (!setupTopic.trim()) {
      setError('Please enter a topic to estimate.');
      return;
    }

    const customValues =
      setupScale === 'custom'
        ? setupCustom.split(',').map((v) => v.trim()).filter(Boolean)
        : null;

    if (setupScale === 'custom' && !customValues?.length) {
      setError('Please enter custom card values.');
      return;
    }

    const sess = {
      name: setupName.trim(),
      topic: setupTopic.trim(),
      scale: setupScale,
      customValues,
      facilitator: userName,
      participants: [userName],
      round: 1,
      createdAt: Date.now(),
    };

    // Activate cloud room before writing so first writes go to Firebase
    const newRoomId = generateRoomId();
    activateRoom(newRoomId);

    store.set(KEYS.SESSION, sess);
    store.set(KEYS.heartbeat(userName), Date.now());
    setSession(sess);
    setSetupMode(false);
    setVotes({});
    setRevealed(false);
    setRound(1);
    setError(null);
  };

  const handleVote = (value) => {
    if (!session || !userName) return;
    const key = KEYS.votes(round);
    const current = store.get(key) || {};
    const updated = { ...current, [userName]: value };
    const ok = store.set(key, updated);
    if (ok) setVotes(updated);
    else setError('Failed to save your vote.');
  };

  const handleReveal = () => {
    store.set(KEYS.reveal(round), true);
    setRevealed(true);
    setTimerRunning(false);
    const s = computeStats(votes);
    if (s?.allSame && voteCount > 0) {
      setShowConfetti(true);
      showToast('🎉 Instant consensus!');
      setTimeout(() => setShowConfetti(false), 5000);
    }
  };

  const handleClearVotes = () => {
    const nextRound = round + 1;
    writeSession({ round: nextRound });
    setRound(nextRound);
    setVotes({});
    setRevealed(false);
    setTimerSeconds(0);
    setTimerRunning(false);
    showToast('Votes cleared. Ready to vote again!');
  };

  const handleSaveTopic = () => {
    if (!editTopicVal.trim()) return;
    writeSession({ topic: editTopicVal.trim() });
    setEditingTopic(false);
  };

  const handleReset = async () => {
    if (roomIdRef.current && cloudEnabled()) {
      await cloudDelete(roomIdRef.current).catch(() => {});
      const url = new URL(window.location.href);
      url.searchParams.delete('room');
      window.history.replaceState({}, '', url.toString());
      store.setRoom(null);
      roomIdRef.current = null;
      setRoomId(null);
    }
    store._rawSet(KEYS.SESSION, null);
    if (session) {
      (session.participants || []).forEach((name) => {
        store._rawSet(KEYS.heartbeat(name), null);
      });
      for (let r = 1; r <= 50; r++) {
        store._rawSet(KEYS.votes(r), null);
        store._rawSet(KEYS.reveal(r), null);
      }
    }
    setSession(null);
    setVotes({});
    setRevealed(false);
    setRound(1);
    setSetupMode(false);
    showToast('Session reset.');
  };

  const handleCopyJoinInfo = () => {
    let text;
    if (roomId) {
      const base = window.location.href.split('?')[0];
      const link = `${base}?room=${roomId}`;
      text = `Join our Planning Poker session: "${session?.name}"\n${link}`;
    } else {
      text = `Join our Planning Poker session: "${session?.name}"\nOpen the app and enter your name to participate.`;
    }
    navigator.clipboard
      ?.writeText(text)
      .then(() => showToast(roomId ? 'Session link copied!' : 'Join info copied!'))
      .catch(() => setError('Could not copy.'));
  };

  const resetTimer = () => {
    setTimerSeconds(0);
    setTimerRunning(false);
  };

  // ─────────────────────────────────────────────────────────
  // Styling helpers
  // ─────────────────────────────────────────────────────────

  const bg = darkMode ? 'bg-gray-900 text-gray-100' : 'bg-gray-50 text-gray-900';
  const card = darkMode ? 'bg-gray-800 border-gray-700' : 'bg-white border-gray-200';
  const inp = darkMode
    ? 'bg-gray-700 border-gray-600 text-gray-100 placeholder-gray-500 focus:border-blue-500'
    : 'bg-white border-gray-300 text-gray-900 placeholder-gray-400 focus:border-blue-500';
  const muted = darkMode ? 'text-gray-400' : 'text-gray-500';
  const divider = darkMode ? 'border-gray-700' : 'border-gray-200';

  const timerPct = Math.min(100, (timerSeconds / timerLimit) * 100);
  const timeLeft = Math.max(0, timerLimit - timerSeconds);
  const timerWarning = timerRunning && timerPct >= 75;

  // ─────────────────────────────────────────────────────────
  // Render: Loading room from Firebase
  // ─────────────────────────────────────────────────────────

  if (loadingRoom) {
    return (
      <div className={`min-h-screen ${bg} flex items-center justify-center`}>
        <div className="text-center">
          <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className={`${muted} text-sm`}>Loading session…</p>
        </div>
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────
  // Render: Name entry
  // ─────────────────────────────────────────────────────────

  if (!userName) {
    const existingSession = store.get(KEYS.SESSION);
    return (
      <div className={`min-h-screen ${bg} flex items-center justify-center p-4`}>
        <div className={`${card} border rounded-2xl p-8 w-full max-w-md shadow-2xl`}>
          <div className="text-center mb-8">
            <div className="w-16 h-16 bg-blue-600 rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg">
              <Hash size={32} className="text-white" />
            </div>
            <h1 className="text-3xl font-bold mb-1">Planning Poker</h1>
            <p className={`${muted} text-sm`}>Agile estimation for remote teams</p>
            {existingSession ? (
              <div className="mt-4 px-4 py-2 bg-green-900/30 border border-green-700/50 rounded-lg text-sm text-green-400">
                {roomId ? 'You\'ve been invited to join: ' : 'Active session: '}
                <strong className="text-green-300">{existingSession.name}</strong>
              </div>
            ) : roomId ? (
              <div className="mt-4 px-4 py-2 bg-blue-900/30 border border-blue-700/50 rounded-lg text-sm text-blue-400">
                Room <strong className="text-blue-300">{roomId}</strong> — enter your name to join
              </div>
            ) : null}
          </div>
          <form onSubmit={handleJoin} className="space-y-4">
            <div>
              <label className={`block text-sm font-medium mb-2 ${muted}`}>
                Your name
              </label>
              <input
                className={`w-full px-4 py-3 border rounded-xl outline-none transition-colors ${inp}`}
                placeholder="Enter your name..."
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                autoFocus
              />
            </div>
            <button
              type="submit"
              disabled={!nameInput.trim()}
              className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-gray-600 disabled:cursor-not-allowed text-white py-3 rounded-xl font-semibold transition-colors flex items-center justify-center gap-2"
            >
              <LogIn size={18} />
              {existingSession ? 'Join Session' : 'Get Started'}
            </button>
          </form>
          <button
            onClick={() => setDarkMode((d) => !d)}
            className={`mt-6 flex items-center gap-2 mx-auto text-sm ${muted} hover:text-gray-200 transition-colors`}
          >
            {darkMode ? <Sun size={14} /> : <Moon size={14} />}
            {darkMode ? 'Light mode' : 'Dark mode'}
          </button>
        </div>
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────
  // Render: Session setup
  // ─────────────────────────────────────────────────────────

  if (setupMode) {
    return (
      <div className={`min-h-screen ${bg} p-4`}>
        <div className="max-w-lg mx-auto">
          <div className="flex items-center gap-3 mb-6">
            <button
              onClick={() => { setSetupMode(false); setError(null); }}
              className={`${muted} hover:text-gray-200 transition-colors`}
            >
              <X size={20} />
            </button>
            <h1 className="text-2xl font-bold">Create Session</h1>
            <span className={`ml-2 text-sm ${muted}`}>as {userName}</span>
          </div>

          <form onSubmit={handleCreateSession} className="space-y-4">
            {/* Session name */}
            <div className={`${card} border rounded-xl p-5 space-y-3`}>
              <h3 className="font-semibold flex items-center gap-2">
                <Settings size={16} className="text-blue-400" />
                Session Details
              </h3>
              <div>
                <label className={`block text-sm mb-1.5 ${muted}`}>Session name</label>
                <input
                  className={`w-full px-4 py-2.5 border rounded-xl outline-none transition-colors ${inp}`}
                  placeholder="e.g. Sprint 42 Planning"
                  value={setupName}
                  onChange={(e) => setSetupName(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className={`block text-sm mb-1.5 ${muted}`}>
                  Topic / item to estimate
                </label>
                <input
                  className={`w-full px-4 py-2.5 border rounded-xl outline-none transition-colors ${inp}`}
                  placeholder="e.g. User login flow, JIRA-123..."
                  value={setupTopic}
                  onChange={(e) => setSetupTopic(e.target.value)}
                  required
                />
              </div>
            </div>

            {/* Card scale */}
            <div className={`${card} border rounded-xl p-5`}>
              <h3 className="font-semibold flex items-center gap-2 mb-3">
                <Hash size={16} className="text-blue-400" />
                Card Scale
              </h3>
              <div className="grid grid-cols-2 gap-3 mb-3">
                {Object.entries(SCALES).map(([key, { label, values }]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSetupScale(key)}
                    className={[
                      'p-3 rounded-xl border text-left transition-all',
                      setupScale === key
                        ? 'bg-blue-600 border-blue-500 text-white'
                        : darkMode
                        ? 'bg-gray-700 border-gray-600 hover:bg-gray-600'
                        : 'bg-gray-100 border-gray-300 hover:bg-gray-200',
                    ].join(' ')}
                  >
                    <div className="font-semibold text-sm">{label}</div>
                    <div className="text-xs opacity-70 mt-0.5">
                      {values.slice(0, 6).join(', ')}…
                    </div>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setSetupScale('custom')}
                  className={[
                    'p-3 rounded-xl border text-left transition-all',
                    setupScale === 'custom'
                      ? 'bg-blue-600 border-blue-500 text-white'
                      : darkMode
                      ? 'bg-gray-700 border-gray-600 hover:bg-gray-600'
                      : 'bg-gray-100 border-gray-300 hover:bg-gray-200',
                  ].join(' ')}
                >
                  <div className="font-semibold text-sm">Custom</div>
                  <div className="text-xs opacity-70 mt-0.5">Your own values</div>
                </button>
              </div>
              {setupScale === 'custom' && (
                <input
                  className={`w-full px-4 py-2.5 border rounded-xl outline-none transition-colors ${inp}`}
                  placeholder="Comma-separated values (e.g. 1, 2, 4, 8, 16, ?)"
                  value={setupCustom}
                  onChange={(e) => setSetupCustom(e.target.value)}
                />
              )}
            </div>

            {error && (
              <div className="flex items-center gap-2 text-red-400 bg-red-900/20 border border-red-800 rounded-xl p-3 text-sm">
                <AlertCircle size={15} />
                {error}
              </div>
            )}

            <button
              type="submit"
              className="w-full bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl font-semibold transition-colors flex items-center justify-center gap-2"
            >
              <Play size={18} />
              Start Session
            </button>
          </form>
        </div>
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────
  // Render: No session (lobby)
  // ─────────────────────────────────────────────────────────

  if (!session) {
    return (
      <div className={`min-h-screen ${bg} flex items-center justify-center p-4`}>
        <div className={`${card} border rounded-2xl p-8 w-full max-w-md shadow-2xl text-center`}>
          <div className="w-16 h-16 bg-gray-700 rounded-2xl flex items-center justify-center mx-auto mb-5">
            <Users size={32} className="text-gray-400" />
          </div>
          {roomId ? (
            <>
              <h2 className="text-2xl font-bold mb-2">Waiting for Session</h2>
              <p className={`${muted} text-sm mb-6`}>
                Welcome, <strong>{userName}</strong>! The facilitator hasn&apos;t
                started a session yet. Hang tight or refresh to check.
              </p>
            </>
          ) : (
            <>
              <h2 className="text-2xl font-bold mb-2">No Active Session</h2>
              <p className={`${muted} text-sm mb-6`}>
                Welcome, <strong>{userName}</strong>! Create a new session or wait
                for the facilitator to set one up.
              </p>
            </>
          )}
          {!roomId && (
            <button
              onClick={() => setSetupMode(true)}
              className="w-full bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl font-semibold transition-colors flex items-center justify-center gap-2 mb-3"
            >
              <Plus size={18} />
              Create Session
            </button>
          )}
          <button
            onClick={async () => {
              if (roomId && cloudEnabled()) {
                const data = await cloudPull(roomId);
                if (data) {
                  applyRoomData(data);
                  if (data.session) { setSession(data.session); }
                }
              }
              loadState();
              showToast('Checking for sessions…');
            }}
            className={`w-full border ${divider} py-3 rounded-xl font-semibold transition-colors flex items-center justify-center gap-2 ${muted} hover:bg-gray-700/50`}
          >
            <RefreshCw size={18} />
            Refresh
          </button>
        </div>
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────
  // Render: Main voting view
  // ─────────────────────────────────────────────────────────

  return (
    <div className={`min-h-screen ${bg}`}>
      <Confetti active={showConfetti} />

      {/* Toast */}
      {toast && (
        <div className="fixed top-4 right-4 z-50 bg-gray-800 border border-gray-600 text-white px-4 py-2 rounded-xl shadow-xl text-sm flex items-center gap-2">
          {toast}
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 bg-red-900 border border-red-700 text-white px-4 py-2 rounded-xl shadow-xl text-sm flex items-center gap-2">
          <AlertCircle size={14} />
          {error}
          <button onClick={() => setError(null)}><X size={14} /></button>
        </div>
      )}

      {/* Header */}
      <header className={`border-b ${divider} ${darkMode ? 'bg-gray-800' : 'bg-white'} px-4 py-3 sticky top-0 z-30`}>
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center shrink-0">
              <Hash size={15} className="text-white" />
            </div>
            <div className="min-w-0">
              <h1 className="font-bold leading-tight truncate">{session.name}</h1>
              <p className={`text-xs ${muted} truncate`}>
                {userName}
                {isFacilitator && (
                  <span className="text-blue-400"> · Facilitator</span>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {syncing && (
              <div className={`flex items-center gap-1 text-xs ${muted}`}>
                <div className="w-1.5 h-1.5 bg-blue-400 rounded-full animate-pulse" />
                syncing
              </div>
            )}
            <div className={`flex items-center gap-1 text-sm ${muted}`}>
              <Wifi size={13} className="text-green-400" />
              <span>{onlineCount}</span>
            </div>
            {roomId && (
              <span
                className={`hidden sm:inline-flex items-center gap-1 text-xs font-mono px-2 py-0.5 rounded-md border ${darkMode ? 'border-gray-600 text-gray-400' : 'border-gray-300 text-gray-500'}`}
                title="Room code — share with teammates"
              >
                {roomId}
              </span>
            )}
            <button
              onClick={handleCopyJoinInfo}
              title={roomId ? 'Copy session link' : 'Copy join info'}
              className={`${muted} hover:text-gray-200 transition-colors`}
            >
              <Share2 size={16} />
            </button>
            <button
              onClick={() => setDarkMode((d) => !d)}
              className={`${muted} hover:text-gray-200 transition-colors`}
            >
              {darkMode ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            {isFacilitator && (
              <button
                onClick={handleReset}
                title="Reset session"
                className={`${muted} hover:text-red-400 transition-colors`}
              >
                <RotateCcw size={16} />
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="max-w-4xl mx-auto p-4 grid grid-cols-1 lg:grid-cols-4 gap-4">
        {/* ── Left panel: participants ── */}
        <aside className="lg:col-span-1">
          <div className={`${card} border rounded-xl overflow-hidden`}>
            <div className={`px-3 py-2.5 border-b ${divider} flex items-center gap-2`}>
              <Users size={13} className={muted} />
              <span className="text-sm font-semibold">Team</span>
              {!revealed && (
                <span className={`ml-auto text-xs ${muted}`}>
                  {voteCount}/{onlineCount} voted
                </span>
              )}
            </div>
            <div className="p-3 space-y-2">
              {!onlineStatus[userName] && (
                <div className="flex items-center gap-2 text-sm">
                  <StatusDot status="online" />
                  <span className="flex-1 truncate">{userName}</span>
                  <span className={`text-xs ${muted}`}>you</span>
                </div>
              )}
              {Object.entries(onlineStatus).map(([name, status]) => {
                const voted = votes[name] !== undefined;
                return (
                  <div key={name} className="flex items-center gap-2 text-sm">
                    <StatusDot status={status} />
                    <span
                      className={[
                        'flex-1 truncate',
                        status === 'offline' ? muted : '',
                      ].join(' ')}
                    >
                      {name}
                    </span>
                    {name === userName && (
                      <span className={`text-xs ${muted}`}>you</span>
                    )}
                    <div className="ml-auto shrink-0">
                      {voted ? (
                        revealed ? (
                          <span className="text-xs font-bold text-blue-300">
                            {votes[name]}
                          </span>
                        ) : (
                          <Check size={12} className="text-green-400" />
                        )
                      ) : (
                        <span className={`text-xs ${muted}`}>—</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            {roomId && (
              <div className={`px-3 pb-3 border-t ${divider} pt-3`}>
                <button
                  onClick={handleCopyJoinInfo}
                  className="w-full flex items-center justify-center gap-2 text-xs py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium transition-colors"
                >
                  <Share2 size={13} />
                  Invite teammates
                </button>
                <p className={`text-xs text-center mt-1.5 ${muted} font-mono`}>{roomId}</p>
              </div>
            )}
          </div>
        </aside>

        {/* ── Main area ── */}
        <main className="lg:col-span-3 space-y-4">
          {/* Topic card */}
          <div className={`${card} border rounded-xl p-4`}>
            <div className="flex items-start gap-3">
              <div className="flex-1 min-w-0">
                {editingTopic ? (
                  <div className="space-y-2">
                    <input
                      className={`w-full px-3 py-2 border rounded-lg outline-none ${inp}`}
                      value={editTopicVal}
                      onChange={(e) => setEditTopicVal(e.target.value)}
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSaveTopic();
                        if (e.key === 'Escape') setEditingTopic(false);
                      }}
                    />
                    <div className="flex gap-2">
                      <button
                        onClick={handleSaveTopic}
                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium transition-colors"
                      >
                        Save
                      </button>
                      <button
                        onClick={() => setEditingTopic(false)}
                        className={`px-3 py-1.5 border ${divider} rounded-lg text-sm font-medium ${muted} hover:bg-gray-700 transition-colors`}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className={`text-xs ${muted} mb-1`}>
                      Round {round}
                    </div>
                    <h2 className="text-xl font-bold leading-snug">
                      {session.topic}
                    </h2>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {isFacilitator && !editingTopic && (
                  <button
                    onClick={() => {
                      setEditTopicVal(session.topic);
                      setEditingTopic(true);
                    }}
                    className={`${muted} hover:text-gray-200 transition-colors`}
                    title="Edit topic"
                  >
                    <Edit2 size={15} />
                  </button>
                )}
                <button
                  onClick={() => setShowTimer((t) => !t)}
                  className={`transition-colors ${
                    timerRunning
                      ? timerWarning
                        ? 'text-red-400'
                        : 'text-orange-400'
                      : `${muted} hover:text-gray-200`
                  }`}
                  title="Toggle timer"
                >
                  <Timer size={15} />
                </button>
              </div>
            </div>

            {/* Timer */}
            {showTimer && (
              <div className={`mt-3 pt-3 border-t ${divider}`}>
                <div className="flex items-center gap-3 flex-wrap">
                  <div
                    className={`text-3xl font-mono font-bold tabular-nums ${
                      timerWarning ? 'text-red-400' : 'text-gray-300'
                    }`}
                  >
                    {String(Math.floor(timeLeft / 60)).padStart(2, '0')}:
                    {String(timeLeft % 60).padStart(2, '0')}
                  </div>
                  <div className="flex gap-2 items-center">
                    {!timerRunning ? (
                      <button
                        onClick={() => { setTimerSeconds(0); setTimerRunning(true); }}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-green-700 hover:bg-green-600 text-white rounded-lg text-sm font-medium transition-colors"
                      >
                        <Play size={13} />
                        Start
                      </button>
                    ) : (
                      <button
                        onClick={() => setTimerRunning(false)}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-red-700 hover:bg-red-600 text-white rounded-lg text-sm font-medium transition-colors"
                      >
                        <Square size={13} />
                        Stop
                      </button>
                    )}
                    <button onClick={resetTimer} className={`${muted} hover:text-gray-200 transition-colors`}>
                      <RotateCcw size={14} />
                    </button>
                    <select
                      value={timerLimit}
                      onChange={(e) => { setTimerLimit(Number(e.target.value)); resetTimer(); }}
                      className={`px-2 py-1.5 border rounded-lg text-sm outline-none ${inp}`}
                    >
                      <option value={30}>30s</option>
                      <option value={60}>1m</option>
                      <option value={120}>2m</option>
                      <option value={180}>3m</option>
                      <option value={300}>5m</option>
                    </select>
                  </div>
                  <div
                    className={`flex-1 h-1.5 rounded-full overflow-hidden min-w-[80px] ${
                      darkMode ? 'bg-gray-700' : 'bg-gray-200'
                    }`}
                  >
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        timerWarning ? 'bg-red-500' : 'bg-blue-500'
                      }`}
                      style={{ width: `${timerPct}%` }}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Voting cards */}
          {!revealed && (
            <div className={`${card} border rounded-xl p-5`}>
              <div className={`text-sm font-medium ${muted} mb-4 flex items-center gap-2 flex-wrap`}>
                Pick your estimate
                {myVote !== undefined && (
                  <span className="text-blue-400">
                    — selected: <strong className="text-white">{myVote}</strong>
                  </span>
                )}
                <span className={`ml-auto text-xs ${muted}`}>
                  Keys 1–{Math.min(scale.length, 9)} for shortcuts
                </span>
              </div>
              <div className="flex flex-wrap gap-3 justify-center">
                {scale.map((val) => (
                  <SelectCard
                    key={val}
                    value={val}
                    selected={myVote === val}
                    onClick={() => handleVote(val)}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Facilitator controls */}
          {isFacilitator && (
            <div className="flex flex-wrap gap-3 items-center">
              {!revealed ? (
                <button
                  onClick={handleReveal}
                  className="flex items-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-semibold transition-colors shadow-lg"
                >
                  <Eye size={17} />
                  Reveal Votes ({voteCount})
                </button>
              ) : (
                <button
                  onClick={handleClearVotes}
                  className="flex items-center gap-2 px-5 py-2.5 bg-orange-700 hover:bg-orange-600 text-white rounded-xl font-semibold transition-colors shadow-lg"
                >
                  <RotateCcw size={17} />
                  Clear Votes &amp; Vote Again
                </button>
              )}
            </div>
          )}

          {/* Results panel */}
          {revealed && (
            <div className={`${card} border rounded-xl p-5`}>
              <div className="flex items-center gap-3 mb-5 flex-wrap">
                <div className="flex items-center gap-2">
                  <BarChart2 size={16} />
                  <span className="font-semibold">Results</span>
                </div>
                {stats && (
                  <span
                    className={[
                      'px-2.5 py-0.5 rounded-full text-xs font-bold border',
                      stats.level === 'consensus'
                        ? 'bg-green-900/50 text-green-400 border-green-700'
                        : stats.level === 'close'
                        ? 'bg-yellow-900/50 text-yellow-400 border-yellow-700'
                        : 'bg-red-900/50 text-red-400 border-red-700',
                    ].join(' ')}
                  >
                    {stats.level === 'consensus'
                      ? '✓ Consensus!'
                      : stats.level === 'close'
                      ? '~ Close'
                      : '✗ Divergent'}
                  </span>
                )}
              </div>

              {/* Vote cards */}
              <div className="flex flex-wrap gap-4 mb-6">
                {Object.entries(votes).map(([voter, vote]) => (
                  <RevealCard
                    key={voter}
                    value={vote}
                    voter={voter}
                    outlier={isOutlier(vote, stats)}
                    level={stats?.level}
                  />
                ))}
              </div>

              {/* Stats */}
              {stats?.hasNumeric && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    { label: 'Average', value: stats.avg },
                    { label: 'Median', value: stats.median },
                    { label: 'Min', value: stats.min },
                    { label: 'Max', value: stats.max },
                  ].map(({ label, value }) => (
                    <div
                      key={label}
                      className={`rounded-xl p-3 text-center ${
                        darkMode ? 'bg-gray-700/50' : 'bg-gray-50'
                      }`}
                    >
                      <div className="text-2xl font-bold">{value}</div>
                      <div className={`text-xs ${muted} mt-0.5`}>{label}</div>
                    </div>
                  ))}
                </div>
              )}

              {/* Non-facilitator waiting message */}
              {!isFacilitator && (
                <p className={`mt-4 text-sm ${muted}`}>
                  Waiting for the facilitator to clear votes…
                </p>
              )}
            </div>
          )}

          {/* Non-facilitator status */}
          {!isFacilitator && !revealed && (
            <div className={`${card} border rounded-xl p-4 flex items-center gap-3 text-sm ${muted}`}>
              {myVote === undefined ? (
                <>
                  <Hash size={16} />
                  Select a card above, then wait for the facilitator to reveal.
                </>
              ) : (
                <>
                  <Check size={16} className="text-green-400" />
                  <span>
                    You voted{' '}
                    <strong className="text-blue-300">{myVote}</strong>.
                    Waiting for others ({voteCount}/{onlineCount})…
                  </span>
                </>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
