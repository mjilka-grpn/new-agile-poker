import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
} from 'react';
import {
  Users,
  Clock,
  RefreshCw,
  CheckCircle,
  ChevronRight,
  Copy,
  Plus,
  Trash2,
  Edit2,
  BarChart2,
  AlertCircle,
  X,
  Moon,
  Sun,
  RotateCcw,
  Check,
  ArrowRight,
  Award,
  LogIn,
  Timer,
  Eye,
  Download,
  List,
  ChevronUp,
  ChevronDown,
  Coffee,
  Wifi,
  WifiOff,
  Hash,
  Play,
  Square,
  Zap,
  Settings,
  Share2,
} from 'lucide-react';

// ─────────────────────────────────────────────────────────────
// Storage abstraction (window.storage with localStorage fallback)
// ─────────────────────────────────────────────────────────────

const store = {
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
  set(key, value) {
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
      console.warn('[store.set]', key, e);
      return false;
    }
  },
};

// ─────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────

const POLL_INTERVAL = 1500;
const HEARTBEAT_INTERVAL = 3000;
const OFFLINE_THRESHOLD = 10_000; // ms

const KEYS = {
  SESSION: 'pp:session',
  STORIES: 'pp:stories',
  votes: (sId, r) => `pp:votes:${sId}:${r}`,
  reveal: (sId, r) => `pp:reveal:${sId}:${r}`,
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

const genId = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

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
  const variance =
    sorted.reduce((acc, v) => acc + (v - avg) ** 2, 0) / n;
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
// Confetti Canvas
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
// Revealed vote card (with flip animation)
// ─────────────────────────────────────────────────────────────

function RevealCard({ value, voter, outlier, level, animate }) {
  const borderColor =
    outlier
      ? 'border-red-500 bg-red-900/40'
      : level === 'consensus'
      ? 'border-green-500 bg-green-900/30'
      : 'border-gray-600 bg-gray-700';

  return (
    <div className="flex flex-col items-center gap-1.5">
      <div
        className={[
          'w-14 h-20 md:w-16 md:h-24 rounded-xl border-2 flex items-center justify-center',
          'font-bold text-xl shadow-lg',
          borderColor,
          animate ? 'animate-bounce-in' : '',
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
  const [session, setSession] = useState(null);
  const [stories, setStories] = useState([]);
  const [votes, setVotes] = useState({});
  const [revealed, setRevealed] = useState(false);
  const [participants, setParticipants] = useState({}); // { name → timestamp }
  const [currentRound, setCurrentRound] = useState(1);

  // ── Setup form ───────────────────────────────────────────
  const [setupMode, setSetupMode] = useState(false);
  const [setupName, setSetupName] = useState('');
  const [setupScale, setSetupScale] = useState('fibonacci');
  const [setupCustom, setSetupCustom] = useState('');
  const [setupStories, setSetupStories] = useState([
    { id: genId(), title: '', desc: '' },
  ]);

  // ── Story management ──────────────────────────────────────
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [editId, setEditId] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');

  // ── Timer ─────────────────────────────────────────────────
  const [showTimer, setShowTimer] = useState(false);
  const [timerSeconds, setTimerSeconds] = useState(0);
  const [timerLimit, setTimerLimit] = useState(60);
  const [timerRunning, setTimerRunning] = useState(false);

  // ── Custom accept input ───────────────────────────────────
  const [customAccept, setCustomAccept] = useState('');
  const [showCustomAccept, setShowCustomAccept] = useState(false);

  // ── Refs ──────────────────────────────────────────────────
  const pollRef = useRef(null);
  const heartbeatRef = useRef(null);
  const timerRef = useRef(null);
  const userRef = useRef('');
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

  const currentStory = useMemo(
    () => (stories.length ? stories[session?.currentStoryIndex ?? 0] : null),
    [stories, session]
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
    () =>
      Object.values(onlineStatus).filter((s) => s === 'online').length,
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
  // Storage load
  // ─────────────────────────────────────────────────────────

  const loadState = useCallback(() => {
    try {
      const sess = store.get(KEYS.SESSION);
      const strs = store.get(KEYS.STORIES) || [];
      setSession(sess);
      setStories(strs);

      if (sess && strs.length) {
        const idx = sess.currentStoryIndex ?? 0;
        const story = strs[idx];
        if (story) {
          const round = sess.rounds?.[story.id] ?? 1;
          const v = store.get(KEYS.votes(story.id, round)) || {};
          const r = store.get(KEYS.reveal(story.id, round)) || false;
          setVotes(v);
          setRevealed(r);
          setCurrentRound(round);
        }
      }

      // Heartbeats for all known participants
      if (sess?.participants?.length) {
        const parts = {};
        sess.participants.forEach((name) => {
          const ts = store.get(KEYS.heartbeat(name));
          if (ts) parts[name] = ts;
        });
        setParticipants(parts);
      }
    } catch (e) {
      console.error('loadState error', e);
    }
  }, []);

  // ─────────────────────────────────────────────────────────
  // Polling + heartbeat effects
  // ─────────────────────────────────────────────────────────

  useEffect(() => {
    if (!userName) return;

    pollRef.current = setInterval(() => {
      setSyncing(true);
      loadState();
      setTimeout(() => setSyncing(false), 300);
    }, POLL_INTERVAL);

    heartbeatRef.current = setInterval(() => {
      const u = userRef.current;
      if (u) store.set(KEYS.heartbeat(u), Date.now());
    }, HEARTBEAT_INTERVAL);

    store.set(KEYS.heartbeat(userName), Date.now());

    return () => {
      clearInterval(pollRef.current);
      clearInterval(heartbeatRef.current);
    };
  }, [userName, loadState]);

  // Initial load
  useEffect(() => {
    loadState();
  }, [loadState]);

  // Confetti on reveal transition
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
    if (!session || !currentStory || revealed || !userName) return;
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
  }, [session, currentStory, revealed, scale, userName]);

  // ─────────────────────────────────────────────────────────
  // Storage write helpers
  // ─────────────────────────────────────────────────────────

  const writeSession = useCallback(
    (updates) => {
      const updated = { ...session, ...updates };
      const ok = store.set(KEYS.SESSION, updated);
      if (ok) setSession(updated);
      else setError('Failed to save session. Check storage availability.');
      return ok;
    },
    [session]
  );

  const writeStories = useCallback((newStories) => {
    const ok = store.set(KEYS.STORIES, newStories);
    if (ok) setStories(newStories);
    else setError('Failed to save stories.');
    return ok;
  }, []);

  // ─────────────────────────────────────────────────────────
  // Event handlers
  // ─────────────────────────────────────────────────────────

  const handleJoin = (e) => {
    e.preventDefault();
    const name = nameInput.trim();
    if (!name) return;

    // Register in session participants list if session exists
    const sess = store.get(KEYS.SESSION);
    if (sess) {
      const list = sess.participants || [];
      if (!list.includes(name)) {
        store.set(KEYS.SESSION, {
          ...sess,
          participants: [...list, name],
        });
      }
    }

    store.set(KEYS.heartbeat(name), Date.now());
    setUserName(name);
    // loadState will fire via polling
  };

  const handleCreateSession = (e) => {
    e.preventDefault();
    if (!setupName.trim()) {
      setError('Please enter a session name.');
      return;
    }

    const customValues =
      setupScale === 'custom'
        ? setupCustom
            .split(',')
            .map((v) => v.trim())
            .filter(Boolean)
        : null;

    if (setupScale === 'custom' && (!customValues || !customValues.length)) {
      setError('Please enter custom card values.');
      return;
    }

    const storyList = setupStories
      .filter((s) => s.title.trim())
      .map((s) => ({
        id: s.id,
        title: s.title.trim(),
        description: s.desc?.trim() || '',
        finalEstimate: null,
        roundCount: 0,
      }));

    if (!storyList.length) {
      setError('Please add at least one story.');
      return;
    }

    const sess = {
      name: setupName.trim(),
      scale: setupScale,
      customValues,
      facilitator: userName,
      participants: [userName],
      currentStoryIndex: 0,
      phase: 'voting',
      rounds: {},
      createdAt: Date.now(),
    };

    store.set(KEYS.SESSION, sess);
    store.set(KEYS.STORIES, storyList);
    store.set(KEYS.heartbeat(userName), Date.now());

    setSession(sess);
    setStories(storyList);
    setSetupMode(false);
    setVotes({});
    setRevealed(false);
    setCurrentRound(1);
    setError(null);
  };

  const handleVote = (value) => {
    if (!currentStory || !userName) return;
    const key = KEYS.votes(currentStory.id, currentRound);
    const current = store.get(key) || {};
    const updated = { ...current, [userName]: value };
    const ok = store.set(key, updated);
    if (ok) setVotes(updated);
    else setError('Failed to save your vote.');
  };

  const handleReveal = () => {
    if (!currentStory) return;
    store.set(KEYS.reveal(currentStory.id, currentRound), true);
    setRevealed(true);
    setTimerRunning(false);
    const s = computeStats(votes);
    if (s?.allSame && voteCount > 0) {
      setShowConfetti(true);
      showToast('🎉 Instant consensus!');
      setTimeout(() => setShowConfetti(false), 5000);
    }
  };

  const handleAccept = (estimate) => {
    if (!currentStory || !session) return;
    const finalEst =
      estimate ?? stats?.median ?? Object.values(votes)[0] ?? '?';

    const updatedStories = stories.map((s, i) =>
      i === (session.currentStoryIndex ?? 0)
        ? { ...s, finalEstimate: String(finalEst), roundCount: currentRound }
        : s
    );
    writeStories(updatedStories);

    const nextIdx = (session.currentStoryIndex ?? 0) + 1;
    const allDone = nextIdx >= stories.length;

    if (allDone) {
      writeSession({ phase: 'summary' });
    } else {
      writeSession({ currentStoryIndex: nextIdx });
      setVotes({});
      setRevealed(false);
      setCurrentRound(1);
      resetTimer();
    }
    setShowCustomAccept(false);
    setCustomAccept('');
  };

  const handleReVote = () => {
    if (!currentStory || !session) return;
    const next = currentRound + 1;
    const updatedRounds = { ...(session.rounds || {}), [currentStory.id]: next };
    writeSession({ rounds: updatedRounds });
    setCurrentRound(next);
    setVotes({});
    setRevealed(false);
    resetTimer();
  };

  const handleSelectStory = (idx) => {
    if (!isFacilitator) return;
    writeSession({ currentStoryIndex: idx });
    setVotes({});
    setRevealed(false);
    setCurrentRound(1);
    resetTimer();
  };

  const handleAddStory = (e) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const story = {
      id: genId(),
      title: newTitle.trim(),
      description: newDesc.trim(),
      finalEstimate: null,
      roundCount: 0,
    };
    writeStories([...stories, story]);
    setNewTitle('');
    setNewDesc('');
  };

  const handleDeleteStory = (id) => {
    const updated = stories.filter((s) => s.id !== id);
    const newIdx = Math.min(
      session?.currentStoryIndex ?? 0,
      Math.max(0, updated.length - 1)
    );
    writeStories(updated);
    if (updated.length && newIdx !== session?.currentStoryIndex) {
      writeSession({ currentStoryIndex: newIdx });
    }
  };

  const handleSaveEdit = () => {
    writeStories(
      stories.map((s) =>
        s.id === editId
          ? { ...s, title: editTitle.trim(), description: editDesc.trim() }
          : s
      )
    );
    setEditId(null);
  };

  const handleMoveStory = (idx, dir) => {
    if (!isFacilitator) return;
    const newIdx = idx + dir;
    if (newIdx < 0 || newIdx >= stories.length) return;
    const arr = [...stories];
    [arr[idx], arr[newIdx]] = [arr[newIdx], arr[idx]];
    writeStories(arr);
    if (session?.currentStoryIndex === idx) {
      writeSession({ currentStoryIndex: newIdx });
    }
  };

  const handleReset = () => {
    // Clear all pp: keys
    store.set(KEYS.SESSION, null);
    store.set(KEYS.STORIES, null);
    if (session) {
      (session.participants || []).forEach((name) => {
        store.set(KEYS.heartbeat(name), null);
      });
      stories.forEach((s) => {
        for (let r = 1; r <= 20; r++) {
          store.set(KEYS.votes(s.id, r), null);
          store.set(KEYS.reveal(s.id, r), null);
        }
      });
    }
    setSession(null);
    setStories([]);
    setVotes({});
    setRevealed(false);
    setCurrentRound(1);
    setSetupMode(false);
    showToast('Session reset.');
  };

  const handleExport = () => {
    const lines = [
      `# Planning Poker – ${session?.name || 'Session'}`,
      `Date: ${new Date().toLocaleDateString()}`,
      '',
      '| Story | Estimate | Rounds |',
      '|-------|----------|--------|',
      ...stories.map(
        (s) => `| ${s.title} | ${s.finalEstimate ?? '—'} | ${s.roundCount || 1} |`
      ),
    ];
    const text = lines.join('\n');
    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(() => showToast('Summary copied to clipboard!'))
        .catch(() => setError('Could not copy — please copy manually.'));
    } else {
      // Fallback
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      showToast('Summary copied!');
    }
  };

  const handleCopyJoinInfo = () => {
    const text = `Join our Planning Poker session: "${session?.name}"\nOpen the app and enter your name to participate.`;
    navigator.clipboard
      ?.writeText(text)
      .then(() => showToast('Join info copied!'))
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
  const card = darkMode
    ? 'bg-gray-800 border-gray-700'
    : 'bg-white border-gray-200';
  const inp = darkMode
    ? 'bg-gray-700 border-gray-600 text-gray-100 placeholder-gray-500 focus:border-blue-500'
    : 'bg-white border-gray-300 text-gray-900 placeholder-gray-400 focus:border-blue-500';
  const muted = darkMode ? 'text-gray-400' : 'text-gray-500';
  const divider = darkMode ? 'border-gray-700' : 'border-gray-200';

  // ─────────────────────────────────────────────────────────
  // Render: Name entry
  // ─────────────────────────────────────────────────────────

  if (!userName) {
    const existingSession = store.get(KEYS.SESSION);
    return (
      <div className={`min-h-screen ${bg} flex items-center justify-center p-4`}>
        <div
          className={`${card} border rounded-2xl p-8 w-full max-w-md shadow-2xl animate-slide-up`}
        >
          <div className="text-center mb-8">
            <div className="w-16 h-16 bg-blue-600 rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg">
              <Hash size={32} className="text-white" />
            </div>
            <h1 className="text-3xl font-bold mb-1">Planning Poker</h1>
            <p className={`${muted} text-sm`}>
              Agile estimation for remote teams
            </p>
            {existingSession && (
              <div className="mt-4 px-4 py-2 bg-green-900/30 border border-green-700/50 rounded-lg text-sm text-green-400">
                Active session:{' '}
                <strong className="text-green-300">{existingSession.name}</strong>
              </div>
            )}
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
  // Render: Session setup (facilitator only)
  // ─────────────────────────────────────────────────────────

  if (setupMode) {
    return (
      <div className={`min-h-screen ${bg} p-4`}>
        <div className="max-w-2xl mx-auto">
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

          <form onSubmit={handleCreateSession} className="space-y-5">
            {/* Session name */}
            <div className={`${card} border rounded-xl p-5`}>
              <h3 className="font-semibold mb-3 flex items-center gap-2">
                <Settings size={16} className="text-blue-400" />
                Session Details
              </h3>
              <input
                className={`w-full px-4 py-2.5 border rounded-xl outline-none transition-colors ${inp}`}
                placeholder="Session name (e.g. Sprint 42 Planning)"
                value={setupName}
                onChange={(e) => setSetupName(e.target.value)}
                required
              />
            </div>

            {/* Card scale */}
            <div className={`${card} border rounded-xl p-5`}>
              <h3 className="font-semibold mb-3 flex items-center gap-2">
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

            {/* Stories */}
            <div className={`${card} border rounded-xl p-5`}>
              <h3 className="font-semibold mb-3 flex items-center gap-2">
                <List size={16} className="text-blue-400" />
                Stories to Estimate
              </h3>
              <div className="space-y-3 mb-3">
                {setupStories.map((story, i) => (
                  <div key={story.id} className="flex gap-2">
                    <div className="flex-1 space-y-1.5">
                      <input
                        className={`w-full px-3 py-2 border rounded-lg outline-none text-sm transition-colors ${inp}`}
                        placeholder={`Story ${i + 1} title...`}
                        value={story.title}
                        onChange={(e) => {
                          const arr = [...setupStories];
                          arr[i] = { ...arr[i], title: e.target.value };
                          setSetupStories(arr);
                        }}
                      />
                      <input
                        className={`w-full px-3 py-2 border rounded-lg outline-none text-sm transition-colors ${inp}`}
                        placeholder="Description (optional)"
                        value={story.desc || ''}
                        onChange={(e) => {
                          const arr = [...setupStories];
                          arr[i] = { ...arr[i], desc: e.target.value };
                          setSetupStories(arr);
                        }}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setSetupStories(setupStories.filter((_, j) => j !== i))
                      }
                      className={`${muted} hover:text-red-400 transition-colors self-start pt-2`}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() =>
                  setSetupStories([
                    ...setupStories,
                    { id: genId(), title: '', desc: '' },
                  ])
                }
                className="flex items-center gap-1.5 text-blue-400 hover:text-blue-300 text-sm transition-colors"
              >
                <Plus size={15} />
                Add story
              </button>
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
      <div
        className={`min-h-screen ${bg} flex items-center justify-center p-4`}
      >
        <div
          className={`${card} border rounded-2xl p-8 w-full max-w-md shadow-2xl text-center animate-slide-up`}
        >
          <div className="w-16 h-16 bg-gray-700 rounded-2xl flex items-center justify-center mx-auto mb-5">
            <Users size={32} className="text-gray-400" />
          </div>
          <h2 className="text-2xl font-bold mb-2">No Active Session</h2>
          <p className={`${muted} text-sm mb-6`}>
            Welcome, <strong>{userName}</strong>! Create a new session or wait
            for the facilitator to set one up.
          </p>
          <button
            onClick={() => setSetupMode(true)}
            className="w-full bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl font-semibold transition-colors flex items-center justify-center gap-2 mb-3"
          >
            <Plus size={18} />
            Create Session
          </button>
          <button
            onClick={() => {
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
  // Render: Summary
  // ─────────────────────────────────────────────────────────

  if (session.phase === 'summary') {
    const totalEstimated = stories.filter((s) => s.finalEstimate).length;
    return (
      <div className={`min-h-screen ${bg} p-4`}>
        <Confetti active={showConfetti} />
        {toast && (
          <div className="fixed top-4 right-4 z-50 bg-gray-800 border border-gray-600 text-white px-4 py-2 rounded-xl shadow-xl text-sm animate-slide-up">
            {toast}
          </div>
        )}
        <div className="max-w-3xl mx-auto">
          <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
            <div>
              <h1 className="text-2xl font-bold">{session.name}</h1>
              <p className={`${muted} text-sm`}>
                {totalEstimated}/{stories.length} stories estimated
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={handleExport}
                className="flex items-center gap-2 px-4 py-2 bg-green-700 hover:bg-green-600 text-white rounded-lg text-sm font-medium transition-colors"
              >
                <Copy size={15} />
                Copy Markdown
              </button>
              {isFacilitator && (
                <button
                  onClick={handleReset}
                  className="flex items-center gap-2 px-4 py-2 bg-red-900/50 hover:bg-red-800 border border-red-700 text-red-400 rounded-lg text-sm font-medium transition-colors"
                >
                  <RotateCcw size={15} />
                  New Session
                </button>
              )}
            </div>
          </div>

          <div className={`${card} border rounded-xl overflow-hidden`}>
            <div className={`px-4 py-3 border-b ${divider}`}>
              <div className="flex items-center gap-2 text-green-400 font-semibold">
                <Award size={18} />
                Estimation Summary
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr
                    className={darkMode ? 'bg-gray-700/40' : 'bg-gray-50'}
                  >
                    <th className={`text-left p-4 text-sm font-medium ${muted}`}>
                      Story
                    </th>
                    <th
                      className={`text-center p-4 text-sm font-medium ${muted}`}
                    >
                      Estimate
                    </th>
                    <th
                      className={`text-center p-4 text-sm font-medium ${muted}`}
                    >
                      Rounds
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {stories.map((story) => (
                    <tr
                      key={story.id}
                      className={`border-t ${divider}`}
                    >
                      <td className="p-4">
                        <div className="font-medium">{story.title}</div>
                        {story.description && (
                          <div className={`text-sm ${muted} mt-0.5`}>
                            {story.description}
                          </div>
                        )}
                      </td>
                      <td className="p-4 text-center">
                        <span
                          className={[
                            'inline-block px-3 py-1 rounded-full font-bold text-sm',
                            story.finalEstimate
                              ? 'bg-blue-900/50 text-blue-300 border border-blue-700'
                              : 'bg-gray-700 text-gray-500',
                          ].join(' ')}
                        >
                          {story.finalEstimate ?? '—'}
                        </span>
                      </td>
                      <td className={`p-4 text-center text-sm ${muted}`}>
                        {story.roundCount || 1}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────
  // Render: Main voting view
  // ─────────────────────────────────────────────────────────

  const timerPct = Math.min(100, (timerSeconds / timerLimit) * 100);
  const timeLeft = Math.max(0, timerLimit - timerSeconds);
  const timerWarning = timerRunning && timerPct >= 75;

  return (
    <div className={`min-h-screen ${bg}`}>
      <Confetti active={showConfetti} />

      {/* Toast */}
      {toast && (
        <div className="fixed top-4 right-4 z-50 bg-gray-800 border border-gray-600 text-white px-4 py-2 rounded-xl shadow-xl text-sm animate-slide-up flex items-center gap-2">
          {toast}
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 bg-red-900 border border-red-700 text-white px-4 py-2 rounded-xl shadow-xl text-sm flex items-center gap-2 animate-slide-up">
          <AlertCircle size={14} />
          {error}
          <button onClick={() => setError(null)}>
            <X size={14} />
          </button>
        </div>
      )}

      {/* Header */}
      <header
        className={`border-b ${divider} ${darkMode ? 'bg-gray-800' : 'bg-white'} px-4 py-3 sticky top-0 z-30`}
      >
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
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
            {isFacilitator && (
              <button
                onClick={handleCopyJoinInfo}
                title="Copy join info"
                className={`${muted} hover:text-gray-200 transition-colors`}
              >
                <Share2 size={16} />
              </button>
            )}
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

      <div className="max-w-6xl mx-auto p-4 grid grid-cols-1 lg:grid-cols-4 gap-4">
        {/* ── Left panel: stories + participants ── */}
        <aside className="lg:col-span-1 space-y-3">
          {/* Story list */}
          <div className={`${card} border rounded-xl overflow-hidden`}>
            <div className={`px-3 py-2.5 border-b ${divider} flex items-center gap-2`}>
              <List size={13} className={muted} />
              <span className="text-sm font-semibold">
                Stories{' '}
                <span className={`font-normal ${muted}`}>
                  ({stories.filter((s) => s.finalEstimate).length}/
                  {stories.length})
                </span>
              </span>
            </div>
            <div className={`divide-y ${divider}`}>
              {stories.map((story, i) => {
                const active = i === (session.currentStoryIndex ?? 0);
                return (
                  <div
                    key={story.id}
                    onClick={() => isFacilitator && handleSelectStory(i)}
                    className={[
                      'px-3 py-2.5 cursor-pointer transition-colors group',
                      active
                        ? 'bg-blue-900/30 border-l-2 border-l-blue-500'
                        : darkMode
                        ? 'hover:bg-gray-700/40'
                        : 'hover:bg-gray-50',
                    ].join(' ')}
                  >
                    <div className="flex items-start gap-1.5">
                      <div className="flex-1 min-w-0">
                        <div
                          className={`text-sm font-medium truncate ${
                            active ? 'text-blue-300' : ''
                          }`}
                        >
                          {story.title}
                        </div>
                        {story.finalEstimate && (
                          <span className="text-xs font-bold text-green-400">
                            {story.finalEstimate}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                        {isFacilitator && (
                          <>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleMoveStory(i, -1);
                              }}
                              className={`${muted} hover:text-gray-200 disabled:opacity-30`}
                              disabled={i === 0}
                            >
                              <ChevronUp size={13} />
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleMoveStory(i, 1);
                              }}
                              className={`${muted} hover:text-gray-200 disabled:opacity-30`}
                              disabled={i === stories.length - 1}
                            >
                              <ChevronDown size={13} />
                            </button>
                            {!active && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteStory(story.id);
                                }}
                                className={`${muted} hover:text-red-400`}
                              >
                                <Trash2 size={12} />
                              </button>
                            )}
                          </>
                        )}
                        {story.finalEstimate && (
                          <Check size={12} className="text-green-400" />
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Add story form */}
            {isFacilitator && (
              <form
                onSubmit={handleAddStory}
                className={`p-3 border-t ${divider} space-y-1.5`}
              >
                <input
                  className={`w-full px-2.5 py-1.5 border rounded-lg outline-none text-sm transition-colors ${inp}`}
                  placeholder="New story title..."
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                />
                <input
                  className={`w-full px-2.5 py-1.5 border rounded-lg outline-none text-xs transition-colors ${inp}`}
                  placeholder="Description (optional)"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                />
                <button
                  type="submit"
                  disabled={!newTitle.trim()}
                  className={`w-full flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    darkMode
                      ? 'bg-gray-700 hover:bg-gray-600 disabled:opacity-40 text-gray-300'
                      : 'bg-gray-100 hover:bg-gray-200 disabled:opacity-40 text-gray-600'
                  }`}
                >
                  <Plus size={13} />
                  Add Story
                </button>
              </form>
            )}
          </div>

          {/* Participants */}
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
              {/* Show current user if not yet in list */}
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
          </div>
        </aside>

        {/* ── Main area ── */}
        <main className="lg:col-span-3 space-y-4">
          {currentStory ? (
            <>
              {/* Current story card */}
              <div className={`${card} border rounded-xl p-4`}>
                <div className="flex items-start gap-3">
                  <div className="flex-1 min-w-0">
                    {editId === currentStory.id ? (
                      <div className="space-y-2">
                        <input
                          className={`w-full px-3 py-2 border rounded-lg outline-none ${inp}`}
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          autoFocus
                        />
                        <input
                          className={`w-full px-3 py-2 border rounded-lg outline-none text-sm ${inp}`}
                          value={editDesc}
                          onChange={(e) => setEditDesc(e.target.value)}
                          placeholder="Description…"
                        />
                        <div className="flex gap-2">
                          <button
                            onClick={handleSaveEdit}
                            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium transition-colors"
                          >
                            Save
                          </button>
                          <button
                            onClick={() => setEditId(null)}
                            className={`px-3 py-1.5 border ${divider} rounded-lg text-sm font-medium ${muted} hover:bg-gray-700 transition-colors`}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className={`flex items-center gap-2 text-xs ${muted} mb-1`}>
                          <span>
                            Story {(session.currentStoryIndex ?? 0) + 1} of{' '}
                            {stories.length}
                          </span>
                          <span>·</span>
                          <span>Round {currentRound}</span>
                          {currentStory.finalEstimate && (
                            <>
                              <span>·</span>
                              <span className="text-green-400 font-medium">
                                Estimated: {currentStory.finalEstimate}
                              </span>
                            </>
                          )}
                        </div>
                        <h2 className="text-xl font-bold mb-1 leading-snug">
                          {currentStory.title}
                        </h2>
                        {currentStory.description && (
                          <p className={`text-sm ${muted}`}>
                            {currentStory.description}
                          </p>
                        )}
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isFacilitator && !editId && (
                      <button
                        onClick={() => {
                          setEditId(currentStory.id);
                          setEditTitle(currentStory.title);
                          setEditDesc(currentStory.description || '');
                        }}
                        className={`${muted} hover:text-gray-200 transition-colors`}
                        title="Edit story"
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
                          : muted + ' hover:text-gray-200'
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
                            onClick={() => {
                              setTimerSeconds(0);
                              setTimerRunning(true);
                            }}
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
                        <button
                          onClick={resetTimer}
                          className={`${muted} hover:text-gray-200 transition-colors`}
                        >
                          <RotateCcw size={14} />
                        </button>
                        <select
                          value={timerLimit}
                          onChange={(e) => {
                            setTimerLimit(Number(e.target.value));
                            resetTimer();
                          }}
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
                        className={`flex-1 h-1.5 rounded-full overflow-hidden ${
                          darkMode ? 'bg-gray-700' : 'bg-gray-200'
                        } min-w-[80px]`}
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

              {/* Voting cards (hidden after reveal) */}
              {!revealed && (
                <div className={`${card} border rounded-xl p-5`}>
                  <div className={`text-sm font-medium ${muted} mb-4 flex items-center gap-2`}>
                    Pick your estimate
                    {myVote !== undefined && (
                      <span className="text-blue-400">
                        — selected:{' '}
                        <strong className="text-white">{myVote}</strong>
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
                    <>
                      <button
                        onClick={() => handleAccept(stats?.median)}
                        className="flex items-center gap-2 px-5 py-2.5 bg-green-700 hover:bg-green-600 text-white rounded-xl font-semibold transition-colors shadow-lg"
                      >
                        <CheckCircle size={17} />
                        Accept{stats?.median !== undefined ? ` ${stats.median}` : ''}
                      </button>
                      <button
                        onClick={handleReVote}
                        className="flex items-center gap-2 px-5 py-2.5 bg-orange-700 hover:bg-orange-600 text-white rounded-xl font-semibold transition-colors"
                      >
                        <RotateCcw size={17} />
                        Re-vote
                      </button>
                    </>
                  )}
                  {(session.currentStoryIndex ?? 0) < stories.length - 1 && (
                    <button
                      onClick={() =>
                        handleSelectStory((session.currentStoryIndex ?? 0) + 1)
                      }
                      className={`flex items-center gap-1.5 px-4 py-2.5 border ${divider} rounded-xl text-sm font-medium ${muted} hover:bg-gray-700/50 transition-colors ml-auto`}
                    >
                      Skip
                      <ChevronRight size={16} />
                    </button>
                  )}
                </div>
              )}

              {/* Results panel (after reveal) */}
              {revealed && (
                <div className={`${card} border rounded-xl p-5`}>
                  {/* Header */}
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
                        animate
                      />
                    ))}
                  </div>

                  {/* Stats */}
                  {stats?.hasNumeric && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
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

                  {/* Custom accept */}
                  {isFacilitator && (
                    <div className={`pt-4 border-t ${divider}`}>
                      <button
                        onClick={() => setShowCustomAccept((s) => !s)}
                        className={`text-sm ${muted} hover:text-gray-200 transition-colors flex items-center gap-1.5 mb-3`}
                      >
                        <Settings size={13} />
                        {showCustomAccept
                          ? 'Hide custom accept'
                          : 'Accept custom value'}
                      </button>
                      {showCustomAccept && (
                        <div className="flex flex-wrap gap-2">
                          {scale.map((val) => (
                            <button
                              key={val}
                              onClick={() => handleAccept(val)}
                              className={`px-3 py-1.5 border ${divider} rounded-lg text-sm font-medium transition-colors ${
                                darkMode
                                  ? 'hover:bg-blue-700 hover:border-blue-500'
                                  : 'hover:bg-blue-50 hover:border-blue-400'
                              }`}
                            >
                              {val}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Non-facilitator waiting state */}
              {!isFacilitator && !revealed && myVote === undefined && (
                <div
                  className={`${card} border rounded-xl p-4 flex items-center gap-3 text-sm ${muted}`}
                >
                  <Clock size={16} />
                  Select a card above, then wait for the facilitator to reveal
                  votes.
                </div>
              )}
              {!isFacilitator && !revealed && myVote !== undefined && (
                <div
                  className={`${card} border rounded-xl p-4 flex items-center gap-3 text-sm`}
                >
                  <Check size={16} className="text-green-400" />
                  You voted{' '}
                  <strong className="text-blue-300">{myVote}</strong>. Waiting
                  for others ({voteCount}/{onlineCount})…
                </div>
              )}
              {!isFacilitator && revealed && (
                <div
                  className={`${card} border rounded-xl p-4 flex items-center gap-3 text-sm ${muted}`}
                >
                  <Clock size={16} />
                  Waiting for facilitator to accept an estimate or start a
                  re-vote.
                </div>
              )}
            </>
          ) : (
            <div
              className={`${card} border rounded-xl p-10 text-center ${muted}`}
            >
              {isFacilitator
                ? 'Add stories in the panel on the left to get started.'
                : 'Waiting for the facilitator to add stories…'}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
