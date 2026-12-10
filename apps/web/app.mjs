// QuantChat Sovereign Superapp Web Client (Zero external deps, MIT SVG icons, zero emojis, zero inline styles)

const INR_FORMATTER = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
});

function formatInrPaise(paise) {
  return INR_FORMATTER.format(paise / 100);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatTimer(totalSeconds) {
  const mins = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
  const secs = String(totalSeconds % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

function toneClass(tone) {
  const allowed = new Set(['emerald', 'indigo', 'blue', 'sky', 'violet', 'teal', 'slate']);
  return allowed.has(tone) ? `qc-tone-${tone}` : 'qc-tone-emerald';
}

function accentToTone(accent) {
  if (accent === '#0284C7') return 'qc-tone-sky';
  if (accent === '#7C3AED') return 'qc-tone-violet';
  if (accent === '#0D9488') return 'qc-tone-teal';
  if (accent === '#4F46E5') return 'qc-tone-indigo';
  if (accent === '#0F6CBD') return 'qc-tone-blue';
  return 'qc-tone-emerald';
}

const ICONS = {
  shieldCheck:
    '<svg viewBox="0 0 24 24" class="qc-ico-xs" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></svg>',
  shieldAlert:
    '<svg viewBox="0 0 24 24" class="qc-ico-sm" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M12 8v4M12 16h.01"/></svg>',
  lock:
    '<svg viewBox="0 0 24 24" class="qc-ico-xs" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
  zap:
    '<svg viewBox="0 0 24 24" class="qc-ico-xs" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
  camera:
    '<svg viewBox="0 0 24 24" class="qc-ico-sm" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>',
  phone:
    '<svg viewBox="0 0 24 24" class="qc-ico-sm" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg>',
  video:
    '<svg viewBox="0 0 24 24" class="qc-ico-sm" aria-hidden="true"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>',
  qr:
    '<svg viewBox="0 0 24 24" class="qc-ico-sm" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM17 17h4v4M14 20h3"/></svg>',
  mapPin:
    '<svg viewBox="0 0 24 24" class="qc-ico-sm" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>',
  send:
    '<svg viewBox="0 0 24 24" class="qc-ico-sm" aria-hidden="true"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>',
  sparkles:
    '<svg viewBox="0 0 24 24" class="qc-ico-sm" aria-hidden="true"><path d="M12 2l2.4 7.2L22 12l-7.6 2.8L12 22l-2.4-7.2L2 12l7.6-2.8z"/></svg>',
  chevronDown:
    '<svg viewBox="0 0 24 24" class="qc-ico-xs" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  chevronRight:
    '<svg viewBox="0 0 24 24" class="qc-ico-xs" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>',
  more:
    '<svg viewBox="0 0 24 24" class="qc-ico-sm" aria-hidden="true"><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/><circle cx="5" cy="12" r="1.5"/></svg>',
  close:
    '<svg viewBox="0 0 24 24" class="qc-ico-sm" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
  minimize:
    '<svg viewBox="0 0 24 24" class="qc-ico-sm" aria-hidden="true"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>',
  maximize:
    '<svg viewBox="0 0 24 24" class="qc-ico-xs" aria-hidden="true"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>',
  mic:
    '<svg viewBox="0 0 24 24" class="qc-ico-sm" aria-hidden="true"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/></svg>',
  volume:
    '<svg viewBox="0 0 24 24" class="qc-ico-sm" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>',
  screenShare:
    '<svg viewBox="0 0 24 24" class="qc-ico-sm" aria-hidden="true"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>',
  creditCard:
    '<svg viewBox="0 0 24 24" class="qc-ico-sm" aria-hidden="true"><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>',
};

const INITIAL_THREADS = [
  {
    id: 't-quanti',
    name: 'Quanti AI',
    handle: '@quanty',
    initials: 'QA',
    tone: 'indigo',
    verified: true,
    verifiedTier: 'System Copilot',
    pinned: true,
    unread: 1,
    time: '09:41',
    snapStreak: 0,
    snapState: null,
    preview: 'Summary of Q4 vendor settlement & 2 open approvals ready.',
    messages: [
      {
        id: 'm1',
        sender: 'Quanti AI',
        outgoing: false,
        time: '09:40',
        kind: 'text',
        text: 'Scoped session active (quant.chat.read). Ask me to summarize unread threads or inspect QuantMini permissions.',
      },
      {
        id: 'm2',
        sender: 'Quanti AI',
        outgoing: false,
        time: '09:41',
        kind: 'text',
        text: 'Q4 Design Review checklist is complete. Tap CityBite below if you want to test the live QuantMini verified container.',
      },
    ],
  },
  {
    id: 't-aarav',
    name: 'Aarav Mehta',
    handle: '@aarav.quant',
    initials: 'AM',
    tone: 'emerald',
    verified: true,
    verifiedTier: 'Passkey Verified',
    pinned: true,
    unread: 2,
    time: '09:36',
    snapStreak: 14,
    snapState: 'new',
    preview: 'New ephemeral Snap (10s) · Lunch order in CityBite',
    messages: [
      {
        id: 'm3',
        sender: 'Aarav Mehta',
        outgoing: false,
        time: '09:34',
        kind: 'snap',
        ttlSeconds: 10,
        opened: false,
      },
      {
        id: 'm4',
        sender: 'Aarav Mehta',
        outgoing: false,
        time: '09:35',
        kind: 'miniapp',
        appId: 'city-bite',
        appName: 'CityBite',
        tagline: 'Split lunch order · Indiranagar',
        tone: 'emerald',
      },
      {
        id: 'm5',
        sender: 'You',
        outgoing: true,
        time: '09:36',
        kind: 'text',
        text: 'Opening the verified CityBite container now.',
      },
    ],
  },
  {
    id: 't-design',
    name: 'Design Team (12)',
    handle: 'group:design-core',
    initials: 'DT',
    tone: 'blue',
    verified: true,
    verifiedTier: 'Acme Corp Group',
    pinned: false,
    unread: 3,
    time: '09:12',
    snapStreak: 0,
    snapState: null,
    preview: 'Meera: Uploaded AMOLED contrast specs for QuantUI.',
    messages: [
      {
        id: 'm6',
        sender: 'Meera Nair',
        outgoing: false,
        time: '09:10',
        kind: 'text',
        text: 'AMOLED dark contrast verified at 18.6:1 for #FFFC00 + #090A0E highlight chips.',
      },
      {
        id: 'm7',
        sender: 'Rohan Kulkarni',
        outgoing: false,
        time: '09:12',
        kind: 'text',
        text: 'Ready for LiveKit call walkthrough whenever you are free.',
      },
    ],
  },
  {
    id: 't-priya',
    name: 'Priya Sharma',
    handle: '@priya.quant',
    initials: 'PS',
    tone: 'violet',
    verified: true,
    verifiedTier: 'Passkey Verified',
    pinned: false,
    unread: 0,
    time: 'Yesterday',
    snapStreak: 7,
    snapState: 'opened',
    preview: 'Opened Snap · MetroPass QR works smoothly',
    messages: [
      {
        id: 'm8',
        sender: 'Priya Sharma',
        outgoing: false,
        time: 'Yesterday',
        kind: 'text',
        text: 'MetroPass QR gate cleared in under 200ms.',
      },
    ],
  },
];

const OFFICIAL_ACCOUNTS = [
  {
    id: 'off-brewcraft',
    name: 'BrewCraft Roasters',
    handle: '@brewcraft.official',
    tier: 'Verified Business',
    time: '09:30',
    preview: 'Order #BC-482 confirmed via Stage-3 Checkout',
  },
  {
    id: 'off-quantpay',
    name: 'QuantPay Notices',
    handle: '@quantpay.official',
    tier: 'Verified Official',
    time: 'Yesterday',
    preview: 'Settlement receipt ₹1,450.00 archived',
  },
  {
    id: 'off-quantstore',
    name: 'QuantStore Security',
    handle: '@quantstore.official',
    tier: 'Verified Official',
    time: 'Mon',
    preview: 'Ed25519 JWKS rotation completed (kid: q4)',
  },
];

const MOMENTS_DATA = [
  {
    id: 'mom-1',
    author: 'Aarav Mehta',
    initials: 'AM',
    tone: 'emerald',
    source: 'QuantGram · Friends',
    sourceLink: 'Open in QuantGram',
    audience: 'Close Friends',
    time: '18m ago',
    visualClass: 'qc-moment-visual-a',
    visualTitle: 'Bengaluru Rainy Morning Filter',
    visualSubtitle: 'Shot on-device with LensCraft AR · 0 frames uploaded',
    text: 'Zero server upload for AR landmark inference. Exporting only the final compressed frame.',
    likes: 24,
    liked: false,
  },
  {
    id: 'mom-2',
    author: 'Meera Nair',
    initials: 'MN',
    tone: 'sky',
    source: 'QuantWave · Public',
    sourceLink: 'Open in QuantWave',
    audience: 'Public ATProto',
    time: '1h ago',
    visualClass: 'qc-moment-visual-b',
    visualTitle: 'QuantOS Superapp Architecture Note',
    visualSubtitle: 'Zero duplicate social DBs — read-through ACL surface only',
    text: 'Moments pulls live surfaces from QuantGram and QuantWave with strict upstream ACL verification.',
    likes: 41,
    liked: true,
  },
];

const DEFAULT_MINI_CATALOG = [
  {
    appId: 'city-bite',
    displayName: 'CityBite',
    tagline: 'Fresh local dining & instant table checkout',
    version: '2.4.1',
    categoryLabel: 'Food & Local',
    accent: '#07C160',
    trustBadge: { tier: 'verified_business', label: 'Verified Business', issuer: 'QuantOfficial' },
    domains: ['api.citybite.example'],
  },
  {
    appId: 'metro-pass',
    displayName: 'MetroPass',
    tagline: 'QR metro gates, smart cards & route passes',
    version: '1.8.0',
    categoryLabel: 'Transit & Passes',
    accent: '#0284C7',
    trustBadge: { tier: 'verified_business', label: 'Verified Business', issuer: 'QuantOfficial' },
    domains: ['transit.quantrinity.example'],
  },
  {
    appId: 'lens-craft',
    displayName: 'LensCraft Studio',
    tagline: 'On-device spatial filters & frame presets',
    version: '3.1.0',
    categoryLabel: 'AR & Media',
    accent: '#7C3AED',
    trustBadge: { tier: 'verified_creator', label: 'Verified Creator', issuer: 'QuantOfficial' },
    domains: ['cdn.lenscraft.example'],
  },
  {
    appId: 'split-ledger',
    displayName: 'SplitLedger',
    tagline: 'Shared trip expenses & merchant receipt splits',
    version: '1.2.4',
    categoryLabel: 'Group Bills',
    accent: '#0D9488',
    trustBadge: { tier: 'verified_business', label: 'Verified Business', issuer: 'QuantOfficial' },
    domains: ['api.splitledger.example'],
  },
];

const state = {
  theme: 'light',
  activeTab: 'chats',
  chatFilter: 'all',
  officialOpen: false,
  activeThreadId: 't-aarav',
  mobileStageOpen: false,
  threads: INITIAL_THREADS,
  moments: MOMENTS_DATA,
  momentAudience: 'Close Friends',
  catalog: DEFAULT_MINI_CATALOG,
  crlEntries: [],
  user: {
    name: 'Arpita',
    handle: '@arpita.quant',
    sub: 'qid-arpita-01',
    org: 'Acme Corp',
    orgs: ['Acme Corp', 'Personal'],
  },
  snapMapSharing: false,
  snapMapPrecision: 'Approximate (~1 km)',
  quantiDrawerOpen: false,
  quantiTier: 'Mantle',
  quantiMessages: [
    {
      role: 'assistant',
      text: 'Ready on https://ai.quantrinity.in/v1 (Mantle). Context pinned safely with randomized session nonce.',
      trace: 'mcp:chat.read (14 ms · Read)',
    },
  ],
  call: {
    active: false,
    minimized: false,
    peerName: 'Aarav Mehta',
    mode: 'video',
    seconds: 0,
    muted: false,
    cameraOff: false,
    speaker: true,
    arLens: false,
    screenShare: false,
    timerId: null,
  },
  miniSession: null,
  grantedPermissions: {},
  consentSheet: null,
  consentTimerId: null,
  modal: null,
  qrState: {
    torch: false,
    selectedPreset: 'merchant',
  },
  paletteQuery: '',
};

const el = {
  workspace: document.getElementById('qc-workspace'),
  listPane: document.getElementById('qc-list-pane'),
  stagePane: document.getElementById('qc-stage-pane'),
  quantiDrawer: document.getElementById('qc-quanti-drawer'),
  pipCapsule: document.getElementById('pip-capsule'),
  modalRoot: document.getElementById('modal-root'),
  consentRoot: document.getElementById('consent-root'),
  toastRoot: document.getElementById('toast-root'),
  topbarTitle: document.getElementById('topbar-title'),
  mobileBackBtn: document.getElementById('mobile-back-btn'),
  railUnread: document.getElementById('rail-unread-count'),
  mobileUnread: document.getElementById('mobile-unread-count'),
};

function showToast(message) {
  const node = document.createElement('div');
  node.className = 'qc-toast';
  node.textContent = message;
  el.toastRoot.appendChild(node);
  setTimeout(() => node.remove(), 2600);
}

function getActiveThread() {
  return state.threads.find((t) => t.id === state.activeThreadId) ?? state.threads[0];
}

function totalUnread() {
  return state.threads.reduce((sum, t) => sum + (t.unread || 0), 0);
}

function syncUnreadBadges() {
  const count = totalUnread();
  for (const badge of [el.railUnread, el.mobileUnread]) {
    if (!badge) continue;
    badge.textContent = String(count);
    badge.classList.toggle('qc-hidden', count === 0);
  }
}

function setTheme(theme) {
  state.theme = theme;
  document.documentElement.setAttribute('data-theme', theme);
  if (state.activeTab === 'me') render();
}

function cycleTheme() {
  const order = ['light', 'dark', 'amoled'];
  const next = order[(order.indexOf(state.theme) + 1) % order.length];
  setTheme(next);
  showToast(`Theme: ${next.toUpperCase()}`);
}

function setTab(tab) {
  state.activeTab = tab;
  state.mobileStageOpen = tab !== 'chats';
  render();
}

function updateNavIndicators() {
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.tab === state.activeTab);
  });

  const isMobileThread = state.activeTab === 'chats' && state.mobileStageOpen;
  el.workspace.classList.toggle('mobile-stage-open', state.mobileStageOpen);
  el.workspace.classList.toggle('has-quanti-drawer', state.quantiDrawerOpen);
  el.mobileBackBtn.classList.toggle('qc-hidden', !isMobileThread);

  const titles = {
    chats: 'QuantChat',
    moments: 'Moments',
    discover: 'Discover',
    me: 'Me / Pay',
  };
  el.topbarTitle.textContent = isMobileThread ? getActiveThread().name : titles[state.activeTab];
}

/* -------------------- List Pane Renderers -------------------- */

function renderChatsListPane() {
  const filtered = state.threads.filter((t) => {
    if (state.chatFilter === 'unread') return t.unread > 0;
    if (state.chatFilter === 'snaps') return t.snapStreak > 0 || t.snapState;
    return true;
  });

  const rowsHtml = filtered
    .map((t) => {
      const isActive = t.id === state.activeThreadId;
      return `
        <button type="button" class="qc-thread-row ${isActive ? 'is-active' : ''}" data-open-thread="${escapeHtml(t.id)}">
          <span class="qc-avatar ${toneClass(t.tone)}">${escapeHtml(t.initials)}</span>
          <span class="qc-thread-main">
            <span class="qc-thread-top">
              <span class="qc-thread-name">
                <span>${escapeHtml(t.name)}</span>
                ${t.verified ? `<span class="qc-badge qc-badge-verified" title="${escapeHtml(t.verifiedTier)}">${ICONS.shieldCheck}</span>` : ''}
              </span>
              <span class="qc-thread-time tabular">${escapeHtml(t.time)}</span>
            </span>
            <span class="qc-thread-bottom">
              <span class="qc-thread-preview">${escapeHtml(t.preview)}</span>
              ${
                t.snapStreak > 0
                  ? `<span class="qc-snap-pill tabular" title="Snap Streak">${ICONS.zap}<span>${t.snapStreak}</span></span>`
                  : ''
              }
              ${t.unread > 0 ? `<span class="qc-unread-pill tabular">${t.unread}</span>` : ''}
            </span>
          </span>
        </button>
      `;
    })
    .join('');

  const officialItemsHtml = state.officialOpen
    ? `
      <div class="qc-official-items">
        ${OFFICIAL_ACCOUNTS.map(
          (acc) => `
          <button type="button" class="qc-thread-row" data-official-toast="${escapeHtml(acc.name)}">
            <span class="qc-avatar qc-avatar-sm qc-tone-blue">${escapeHtml(acc.name.slice(0, 2).toUpperCase())}</span>
            <span class="qc-thread-main">
              <span class="qc-thread-top">
                <span class="qc-thread-name">${escapeHtml(acc.name)} ${ICONS.shieldCheck}</span>
                <span class="qc-thread-time tabular">${escapeHtml(acc.time)}</span>
              </span>
              <span class="qc-thread-preview">${escapeHtml(acc.preview)}</span>
            </span>
          </button>`,
        ).join('')}
      </div>`
    : '';

  return `
    <div class="qc-filter-row" role="tablist" aria-label="Filter chats">
      <button type="button" class="qc-chip ${state.chatFilter === 'all' ? 'is-active' : ''}" data-chat-filter="all">All</button>
      <button type="button" class="qc-chip ${state.chatFilter === 'unread' ? 'is-active' : ''}" data-chat-filter="unread">Unread</button>
      <button type="button" class="qc-chip ${state.chatFilter === 'snaps' ? 'is-active' : ''}" data-chat-filter="snaps">Snaps</button>
    </div>

    <button type="button" class="qc-snap-strip" id="btn-snap-camera-strip">
      <span class="qc-snap-strip-meta">
        ${ICONS.camera}
        <span>Snap Camera &amp; AR Lenses</span>
      </span>
      <span class="qc-snap-strip-tag">On-Device</span>
    </button>

    <div class="qc-official-folder">
      <button type="button" class="qc-official-trigger" id="btn-toggle-official" aria-expanded="${state.officialOpen}">
        <span class="qc-thread-name">
          ${ICONS.shieldCheck}
          <span>Official Accounts (${OFFICIAL_ACCOUNTS.length})</span>
        </span>
        ${state.officialOpen ? ICONS.chevronDown : ICONS.chevronRight}
      </button>
      ${officialItemsHtml}
    </div>

    <div class="qc-pane-scroll">
      <div class="qc-thread-list">${rowsHtml}</div>
    </div>
  `;
}

function renderMomentsListPane() {
  return `
    <div class="qc-pane-scroll">
      <div class="qc-card">
        <div class="qc-card-header">
          <h2 class="qc-card-title">Moments Sources</h2>
          <span class="qc-badge qc-badge-verified">Zero Duplicate DB</span>
        </div>
        <p class="qc-m0 qc-mb-12 qc-secondary qc-txt-13">
          Live read-through aggregator for QuantChat Ephemeral Snaps, QuantGram, and QuantWave ATProto posts.
        </p>
        <div class="qc-action-list">
          <div class="qc-action-row">
            <span class="qc-action-row-left">
              ${ICONS.zap}
              <span>QuantChat 24h Snaps</span>
            </span>
            <span class="qc-badge qc-badge-snap">2 Active</span>
          </div>
          <div class="qc-action-row">
            <span class="qc-action-row-left">
              ${ICONS.camera}
              <span>QuantGram Feed</span>
            </span>
            <span class="qc-badge qc-badge-verified">ACL Synced</span>
          </div>
          <div class="qc-action-row">
            <span class="qc-action-row-left">
              ${ICONS.sparkles}
              <span>QuantWave Highlights</span>
            </span>
            <span class="qc-badge qc-badge-creator">ATProto</span>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderDiscoverListPane() {
  return `
    <div class="qc-pane-scroll">
      <div class="qc-card qc-mb-12">
        <div class="qc-card-header">
          <h2 class="qc-card-title">Superapp Services</h2>
          <span class="qc-badge qc-badge-verified">6-Step Verified</span>
        </div>
        <div class="qc-action-list">
          <button type="button" class="qc-action-row" data-jump-tab="moments">
            <span class="qc-action-row-left">${ICONS.sparkles}<span>Moments Feed</span></span>
            ${ICONS.chevronRight}
          </button>
          <button type="button" class="qc-action-row" id="discover-scan-qr">
            <span class="qc-action-row-left">${ICONS.qr}<span>Scan QR Code</span></span>
            ${ICONS.chevronRight}
          </button>
          <button type="button" class="qc-action-row" id="discover-toggle-map">
            <span class="qc-action-row-left">${ICONS.mapPin}<span>Snap Map</span></span>
            <span class="qc-badge ${state.snapMapSharing ? 'qc-badge-verified' : 'qc-badge-warn'}">
              ${state.snapMapSharing ? 'Live 15m' : 'Ghost Mode'}
            </span>
          </button>
        </div>
      </div>

      <div class="qc-card">
        <div class="qc-card-header">
          <h2 class="qc-card-title">Installed QuantMini</h2>
          <span class="tabular qc-txt-12 qc-muted">${state.catalog.length} verified</span>
        </div>
        <div class="qc-action-list">
          ${state.catalog
            .map(
              (app) => `
            <button type="button" class="qc-action-row" data-launch-mini="${escapeHtml(app.appId)}">
              <span class="qc-action-row-left">
                <span class="qc-mini-icon qc-mini-icon-sm ${accentToTone(app.accent)}">${escapeHtml(app.displayName.slice(0, 2).toUpperCase())}</span>
                <span>
                  <strong class="qc-block qc-txt-13">${escapeHtml(app.displayName)}</strong>
                  <span class="qc-txt-11 qc-muted">${escapeHtml(app.categoryLabel)}</span>
                </span>
              </span>
              <span class="qc-badge qc-badge-verified">Launch</span>
            </button>`,
            )
            .join('')}
        </div>
      </div>
    </div>
  `;
}

function renderMeListPane() {
  return `
    <div class="qc-pane-scroll">
      <div class="qc-card">
        <div class="qc-card-header">
          <div class="qc-row qc-gap-12">
            <span class="qc-avatar qc-avatar-lg qc-tone-blue">${escapeHtml(state.user.name.slice(0, 2).toUpperCase())}</span>
            <div>
              <div class="qc-txt-16 qc-bold">${escapeHtml(state.user.name)}</div>
              <div class="mono qc-txt-12 qc-muted">${escapeHtml(state.user.handle)}</div>
            </div>
          </div>
          <span class="qc-badge qc-badge-verified">${ICONS.shieldCheck}<span>Passkey</span></span>
        </div>
        <div class="qc-flex qc-gap-8 qc-wrap">
          <button type="button" class="qc-btn-secondary qc-min-btn" id="btn-me-myqr">${ICONS.qr}<span>My QR</span></button>
          <button type="button" class="qc-btn-secondary qc-min-btn" id="btn-me-switcher"><span>Org: ${escapeHtml(state.user.org)}</span></button>
        </div>
      </div>
    </div>
  `;
}

/* -------------------- Stage Pane Renderers -------------------- */

function renderChatStage() {
  const thread = getActiveThread();
  const messagesHtml = thread.messages
    .map((msg) => {
      if (msg.kind === 'snap') {
        return `
          <div class="qc-msg-row ${msg.outgoing ? 'is-out' : 'is-in'}">
            <span class="qc-msg-sender">${escapeHtml(msg.sender)}</span>
            <button type="button" class="qc-snap-card ${msg.opened ? 'is-opened' : ''}" data-open-snap="${escapeHtml(msg.id)}">
              ${ICONS.zap}
              <span>
                <span class="qc-block qc-txt-13">${msg.opened ? 'Opened Ephemeral Snap' : 'Tap to View Ephemeral Snap'}</span>
                <span class="tabular qc-block qc-txt-11 qc-opacity-85">${msg.opened ? 'Wiped from local view' : `${msg.ttlSeconds}s self-destruct TTL`}</span>
              </span>
            </button>
            <span class="qc-msg-meta tabular">${escapeHtml(msg.time)}</span>
          </div>
        `;
      }

      if (msg.kind === 'miniapp') {
        return `
          <div class="qc-msg-row ${msg.outgoing ? 'is-out' : 'is-in'}">
            <span class="qc-msg-sender">${escapeHtml(msg.sender)}</span>
            <div class="qc-mini-share-card">
              <div class="qc-mini-share-head">
                <span class="qc-mini-icon ${toneClass(msg.tone)}">${escapeHtml(msg.appName.slice(0, 2).toUpperCase())}</span>
                <div class="qc-flex-1">
                  <div class="qc-bold qc-txt-14">${escapeHtml(msg.appName)}</div>
                  <div class="qc-txt-12 qc-muted">${escapeHtml(msg.tagline)}</div>
                </div>
                <span class="qc-badge qc-badge-verified">${ICONS.shieldCheck}<span>QuantMini</span></span>
              </div>
              <button type="button" class="qc-btn-primary" data-launch-mini="${escapeHtml(msg.appId)}">
                ${ICONS.shieldCheck}
                <span>Verify &amp; Open ${escapeHtml(msg.appName)}</span>
              </button>
            </div>
            <span class="qc-msg-meta tabular">${escapeHtml(msg.time)}</span>
          </div>
        `;
      }

      return `
        <div class="qc-msg-row ${msg.outgoing ? 'is-out' : 'is-in'}">
          ${msg.outgoing ? '' : `<span class="qc-msg-sender">${escapeHtml(msg.sender)}</span>`}
          <div class="qc-bubble">${escapeHtml(msg.text)}</div>
          <span class="qc-msg-meta tabular">${escapeHtml(msg.time)}</span>
        </div>
      `;
    })
    .join('');

  return `
    <div class="qc-stage-header">
      <div class="qc-stage-title-group">
        <span class="qc-avatar ${toneClass(thread.tone)}">${escapeHtml(thread.initials)}</span>
        <div class="qc-min-w0">
          <div class="qc-stage-title">${escapeHtml(thread.name)}</div>
          <div class="qc-stage-subtitle">
            <span>${escapeHtml(thread.handle)}</span>
            <span>·</span>
            <span class="qc-accent-txt qc-semibold">${escapeHtml(thread.verifiedTier)}</span>
          </div>
        </div>
      </div>
      <div class="qc-stage-actions">
        <button type="button" class="qc-icon-btn" id="btn-stage-voice-call" aria-label="Voice Call" title="LiveKit Voice Call">
          ${ICONS.phone}
        </button>
        <button type="button" class="qc-icon-btn" id="btn-stage-video-call" aria-label="Video Call" title="LiveKit Video Call">
          ${ICONS.video}
        </button>
        <button type="button" class="qc-icon-btn" id="btn-stage-launch-mini" aria-label="Launch QuantMini" title="Open CityBite QuantMini">
          ${ICONS.shieldCheck}
        </button>
      </div>
    </div>

    <div class="qc-messages-scroll" id="chat-messages-scroll">
      <div class="qc-e2ee-notice">
        ${ICONS.lock}
        <span>Messages and calls are protected with Matrix E2EE keys and LiveKit SRTP.</span>
      </div>
      ${messagesHtml}
    </div>

    <form class="qc-composer" id="chat-composer-form">
      <button type="button" class="qc-icon-btn" id="btn-send-snap-msg" aria-label="Send Ephemeral Snap" title="Send 10s Snap">
        ${ICONS.zap}
      </button>
      <input
        type="text"
        id="chat-input"
        class="qc-composer-input"
        placeholder="Message ${escapeHtml(thread.name)}..."
        autocomplete="off"
      />
      <button type="submit" class="qc-btn-primary">
        ${ICONS.send}
        <span>Send</span>
      </button>
    </form>
  `;
}

function renderMomentsStage() {
  return `
    <div class="qc-stage-scroll">
      <div class="qc-stage-container">
        <div class="qc-card">
          <div class="qc-card-header">
            <h2 class="qc-card-title">24h Story Rings</h2>
            <span class="qc-badge qc-badge-snap">Ephemeral</span>
          </div>
          <div class="qc-stories-rail">
            <button type="button" class="qc-story-item" id="btn-moment-new-snap">
              <span class="qc-story-ring"><span class="qc-story-ring-inner qc-tone-slate">+</span></span>
              <span class="qc-story-label">My Snap</span>
            </button>
            ${state.threads
              .map(
                (t) => `
              <button type="button" class="qc-story-item" data-story-toast="${escapeHtml(t.name)}">
                <span class="qc-story-ring"><span class="qc-story-ring-inner ${toneClass(t.tone)}">${escapeHtml(t.initials)}</span></span>
                <span class="qc-story-label">${escapeHtml(t.name.split(' ')[0])}</span>
              </button>`,
              )
              .join('')}
          </div>
        </div>

        <div class="qc-card">
          <div class="qc-card-header">
            <h2 class="qc-card-title">Post a Moment</h2>
            <div class="qc-tier-bar" role="group" aria-label="Moment Audience">
              ${['Close Friends', 'All Contacts', '24h Ephemeral']
                .map(
                  (aud) => `
                <button type="button" class="qc-tier-btn ${state.momentAudience === aud ? 'is-active' : ''}" data-moment-aud="${escapeHtml(aud)}">${escapeHtml(aud)}</button>`,
                )
                .join('')}
            </div>
          </div>
          <form id="moment-compose-form" class="qc-flex qc-gap-8 qc-wrap">
            <input type="text" id="moment-input" class="qc-composer-input" placeholder="Share a Moment to ${escapeHtml(state.momentAudience)}..." />
            <button type="submit" class="qc-btn-primary">Post</button>
          </form>
        </div>

        ${state.moments
          .map(
            (m) => `
          <article class="qc-card">
            <div class="qc-card-header">
              <div class="qc-row qc-gap-10">
                <span class="qc-avatar ${toneClass(m.tone)}">${escapeHtml(m.initials)}</span>
                <div>
                  <div class="qc-bold qc-txt-14">${escapeHtml(m.author)}</div>
                  <div class="tabular qc-txt-11 qc-muted">${escapeHtml(m.time)} · Audience: ${escapeHtml(m.audience)}</div>
                </div>
              </div>
              <span class="qc-badge qc-badge-creator">${escapeHtml(m.source)}</span>
            </div>
            <p class="qc-m0 qc-txt-14">${escapeHtml(m.text)}</p>
            <div class="qc-moment-visual ${escapeHtml(m.visualClass)}">
              <div class="qc-bold qc-txt-15">${escapeHtml(m.visualTitle)}</div>
              <div class="qc-txt-12 qc-opacity-90">${escapeHtml(m.visualSubtitle)}</div>
            </div>
            <div class="qc-between qc-gap-8">
              <button type="button" class="qc-chip ${m.liked ? 'is-active' : ''}" data-like-moment="${escapeHtml(m.id)}">
                <span class="tabular">${m.liked ? 'Liked' : 'Like'} · ${m.likes}</span>
              </button>
              <button type="button" class="qc-chip" data-moment-source="${escapeHtml(m.sourceLink)}">${escapeHtml(m.sourceLink)}</button>
            </div>
          </article>`,
          )
          .join('')}
      </div>
    </div>
  `;
}

function renderDiscoverStage() {
  return `
    <div class="qc-stage-scroll">
      <div class="qc-stage-container">
        <div class="qc-card">
          <div class="qc-card-header">
            <h2 class="qc-card-title">Recent Mini-Apps</h2>
            <span class="qc-badge qc-badge-verified">${ICONS.shieldCheck}<span>Isolated Sandbox</span></span>
          </div>
          <div class="qc-recent-shelf">
            ${state.catalog
              .map(
                (app) => `
              <button type="button" class="qc-recent-app" data-launch-mini="${escapeHtml(app.appId)}">
                <span class="qc-recent-square ${accentToTone(app.accent)}">${escapeHtml(app.displayName.slice(0, 2).toUpperCase())}</span>
                <span class="qc-txt-12 qc-semibold qc-max-72 qc-truncate">${escapeHtml(app.displayName)}</span>
              </button>`,
              )
              .join('')}
          </div>
        </div>

        <div class="qc-card">
          <div class="qc-card-header">
            <div>
              <h2 class="qc-card-title">QuantStore Verified Mini-Apps</h2>
              <div class="qc-txt-12 qc-muted">6-step Ed25519 + ZIP + Manifest + CRL verification via live Mini-Broker</div>
            </div>
            <button type="button" class="qc-btn-secondary" id="btn-test-tamper">
              ${ICONS.shieldAlert}
              <span>Test Tampered Bundle</span>
            </button>
          </div>
          <div class="qc-mini-grid">
            ${state.catalog
              .map(
                (app) => `
              <div class="qc-mini-card">
                <div class="qc-start-between qc-gap-8">
                  <div class="qc-row qc-gap-10">
                    <span class="qc-mini-icon ${accentToTone(app.accent)}">${escapeHtml(app.displayName.slice(0, 2).toUpperCase())}</span>
                    <div>
                      <div class="qc-bold qc-txt-14">${escapeHtml(app.displayName)}</div>
                      <div class="mono tabular qc-txt-11 qc-muted">v${escapeHtml(app.version)}</div>
                    </div>
                  </div>
                  <span class="qc-badge ${app.trustBadge.tier === 'verified_creator' ? 'qc-badge-creator' : 'qc-badge-verified'}">
                    ${ICONS.shieldCheck}<span>${escapeHtml(app.trustBadge.label)}</span>
                  </span>
                </div>
                <p class="qc-m0 qc-txt-12 qc-secondary">${escapeHtml(app.tagline)}</p>
                <div class="mono qc-txt-11 qc-muted">${escapeHtml(app.domains.join(', '))}</div>
                <button type="button" class="qc-btn-primary" data-launch-mini="${escapeHtml(app.appId)}">
                  ${ICONS.shieldCheck}<span>Verify &amp; Launch</span>
                </button>
              </div>`,
              )
              .join('')}
          </div>
        </div>

        <div class="qc-card">
          <div class="qc-card-header">
            <div>
              <h2 class="qc-card-title">Snap Map Privacy Layer</h2>
              <div class="qc-txt-12 qc-muted">Ghost Mode by default · ${escapeHtml(state.snapMapPrecision)}</div>
            </div>
            <button type="button" class="qc-btn-secondary" id="btn-stage-toggle-map">
              ${state.snapMapSharing ? 'Stop Sharing' : 'Enable 15m Share'}
            </button>
          </div>
          <div class="qc-map-preview">
            <div class="qc-between">
              <span class="qc-badge ${state.snapMapSharing ? 'qc-badge-verified' : 'qc-badge-warn'}">
                ${state.snapMapSharing ? 'Sharing Live Location · 15m TTL' : 'Ghost Mode · Location Hidden'}
              </span>
              <span class="mono qc-txt-11 qc-secondary">@quant/maps-sdk</span>
            </div>
            <span class="qc-osm-badge">&copy; OpenStreetMap contributors</span>
          </div>
        </div>

        <div class="qc-card">
          <div class="qc-card-header">
            <h2 class="qc-card-title">Live CRL Kill-Switch Feed (<span class="tabular">${state.crlEntries.length}</span>)</h2>
            <button type="button" class="qc-chip" id="btn-refresh-crl">Refresh /v1/mini/crl</button>
          </div>
          <div class="qc-col qc-gap-8">
            ${
              state.crlEntries.length === 0
                ? '<div class="qc-txt-12 qc-muted">No active CRL revocations.</div>'
                : state.crlEntries
                    .map(
                      (entry) => `
                <div class="qc-crl-row">
                  <div>
                    <div class="qc-bold qc-txt-13">
                      <span class="mono">${escapeHtml(entry.targetId)}</span> · <span>${escapeHtml(entry.level)}</span>
                    </div>
                    <div class="qc-txt-12 qc-secondary">${escapeHtml(entry.reason)}</div>
                  </div>
                  <span class="mono qc-txt-11 qc-danger-txt">${escapeHtml(entry.evidenceRef || 'CRL-ACTIVE')}</span>
                </div>`,
                    )
                    .join('')
            }
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderMeStage() {
  const grantedList = Object.entries(state.grantedPermissions).flatMap(([appId, set]) =>
    [...set].map((cap) => ({ appId, cap })),
  );

  return `
    <div class="qc-stage-scroll">
      <div class="qc-stage-container">
        <div class="qc-card">
          <div class="qc-card-header">
            <div>
              <h2 class="qc-card-title">QuantPay Services (Stage 3 Merchant)</h2>
              <div class="qc-txt-12 qc-muted">Partner-hosted checkout &amp; merchant QR only · zero in-app PAN/PIN</div>
            </div>
            <span class="qc-badge qc-badge-verified">Stage 3 Active</span>
          </div>
          <div class="qc-pay-grid">
            <button type="button" class="qc-pay-tile" id="btn-me-scan-pay">
              ${ICONS.qr}
              <span>Scan to Pay</span>
            </button>
            <button type="button" class="qc-pay-tile" id="btn-me-orders">
              ${ICONS.creditCard}
              <span>Orders &amp; Receipts</span>
              <span class="tabular qc-txt-12 qc-accent-txt">${escapeHtml(formatInrPaise(145000))}</span>
            </button>
            <button type="button" class="qc-pay-tile" id="btn-me-credits">
              ${ICONS.sparkles}
              <span>Quant Credits</span>
              <span class="tabular qc-txt-12 qc-secondary">2,400 Cr</span>
            </button>
          </div>
        </div>

        <div class="qc-card">
          <div class="qc-card-header">
            <h2 class="qc-card-title">Active Mini-App Permissions</h2>
            <span class="tabular qc-txt-12 qc-muted">${grantedList.length} active</span>
          </div>
          ${
            grantedList.length === 0
              ? '<p class="qc-m0 qc-txt-13 qc-muted">No sensitive capabilities currently active. Launch a QuantMini app to grant and inspect live tokens.</p>'
              : `<div class="qc-col qc-gap-8">
                  ${grantedList
                    .map(
                      ({ appId, cap }) => `
                    <div class="qc-perm-row">
                      <div>
                        <strong class="qc-txt-13">${escapeHtml(appId)}</strong>
                        <span class="mono qc-ml-8 qc-txt-12 qc-accent-txt">${escapeHtml(cap)}</span>
                      </div>
                      <button type="button" class="qc-chip" data-revoke-perm="${escapeHtml(appId)}:${escapeHtml(cap)}">Revoke</button>
                    </div>`,
                    )
                    .join('')}
                </div>`
          }
        </div>

        <div class="qc-card">
          <div class="qc-card-header">
            <h2 class="qc-card-title">Appearance &amp; Device Security</h2>
            <span class="qc-badge qc-badge-verified">${ICONS.lock}<span>E2EE Keys Synced</span></span>
          </div>
          <div class="qc-flex qc-gap-8 qc-wrap">
            ${['light', 'dark', 'amoled']
              .map(
                (t) => `
              <button type="button" class="qc-chip ${state.theme === t ? 'is-active' : ''}" data-set-theme="${t}">
                ${t === 'amoled' ? 'AMOLED Black' : t.charAt(0).toUpperCase() + t.slice(1)}
              </button>`,
              )
              .join('')}
          </div>
        </div>
      </div>
    </div>
  `;
}

/* -------------------- Quanti AI Drawer -------------------- */

function renderQuantiDrawer() {
  if (!state.quantiDrawerOpen) {
    el.quantiDrawer.classList.add('qc-hidden');
    return;
  }
  el.quantiDrawer.classList.remove('qc-hidden');
  el.quantiDrawer.innerHTML = `
    <div class="qc-stage-header">
      <div class="qc-row qc-gap-8">
        ${ICONS.sparkles}
        <strong>Quanti AI</strong>
      </div>
      <div class="qc-tier-bar">
        ${['Crust', 'Mantle', 'Core']
          .map(
            (tier) => `
          <button type="button" class="qc-tier-btn ${state.quantiTier === tier ? 'is-active' : ''}" data-quanti-tier="${tier}">${tier}</button>`,
          )
          .join('')}
      </div>
      <button type="button" class="qc-icon-btn" id="btn-close-quanti" aria-label="Close Quanti AI">${ICONS.close}</button>
    </div>
    <div class="qc-subbar">
      <span>Context: ${escapeHtml(getActiveThread().name)}</span>
      <span class="mono">ai.quantrinity.in/v1</span>
    </div>
    <div class="qc-messages-scroll qc-p12">
      ${state.quantiMessages
        .map(
          (m) => `
        <div class="qc-msg-row ${m.role === 'user' ? 'is-out' : 'is-in'}">
          <div class="qc-bubble">${escapeHtml(m.text)}</div>
          ${m.trace ? `<span class="qc-msg-meta mono tabular">${escapeHtml(m.trace)}</span>` : ''}
        </div>`,
        )
        .join('')}
    </div>
    <form class="qc-composer" id="quanti-form">
      <input type="text" id="quanti-input" class="qc-composer-input" placeholder="Ask Quanti (${escapeHtml(state.quantiTier)})..." />
      <button type="submit" class="qc-btn-primary">Ask</button>
    </form>
  `;
}

/* -------------------- LiveKit Call & Floating PiP -------------------- */

function startLiveCall(mode = 'video') {
  const peer = getActiveThread();
  if (state.call.timerId) clearInterval(state.call.timerId);
  state.call = {
    active: true,
    minimized: false,
    peerName: peer.name,
    mode,
    seconds: 0,
    muted: false,
    cameraOff: mode === 'voice',
    speaker: true,
    arLens: false,
    screenShare: false,
    timerId: setInterval(() => {
      state.call.seconds += 1;
      const timerEl = document.getElementById('live-call-timer');
      if (timerEl) timerEl.textContent = formatTimer(state.call.seconds);
      const pipTimerEl = document.getElementById('pip-call-timer');
      if (pipTimerEl) pipTimerEl.textContent = formatTimer(state.call.seconds);
    }, 1000),
  };
  state.modal = { type: 'call' };
  renderOverlays();
}

function endLiveCall() {
  if (state.call.timerId) clearInterval(state.call.timerId);
  state.call.active = false;
  state.call.minimized = false;
  state.call.timerId = null;
  if (state.modal?.type === 'call') state.modal = null;
  renderOverlays();
  showToast('Call ended cleanly');
}

function minimizeCallToPip() {
  state.call.minimized = true;
  if (state.modal?.type === 'call') state.modal = null;
  renderOverlays();
}

function restoreCallFromPip() {
  state.call.minimized = false;
  state.modal = { type: 'call' };
  renderOverlays();
}

function renderPipCapsule() {
  if (!state.call.active || !state.call.minimized) {
    el.pipCapsule.classList.add('qc-hidden');
    return;
  }
  el.pipCapsule.classList.remove('qc-hidden');
  el.pipCapsule.innerHTML = `
    <span class="qc-pip-avatar">${escapeHtml(state.call.peerName.slice(0, 2).toUpperCase())}</span>
    <div class="qc-text-center">
      <div class="qc-txt-11 qc-bold qc-max-80 qc-truncate">${escapeHtml(state.call.peerName)}</div>
      <div id="pip-call-timer" class="mono tabular qc-txt-11 qc-pip-timer">${formatTimer(state.call.seconds)}</div>
    </div>
    <div class="qc-pip-actions">
      <button type="button" class="qc-pip-mini-btn" id="btn-pip-restore" aria-label="Restore call">${ICONS.maximize}</button>
      <button type="button" class="qc-pip-mini-btn is-end" id="btn-pip-end" aria-label="End call">${ICONS.close}</button>
    </div>
  `;
}

/* -------------------- QuantMini & Fail-Closed Consent Sheet -------------------- */

async function launchQuantMini(appId, { tamperTest = false } = {}) {
  try {
    const res = await fetch('/v1/mini/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        appId,
        sub: state.user.sub,
        deviceId: 'web-shell-01',
        tamperTest,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.verified) {
      state.modal = {
        type: 'error',
        title: 'QuantMini Verification Failed (Fail-Closed)',
        code: data?.error?.code ?? 'VERIFICATION_FAILED',
        message: data?.error?.message ?? 'Bundle rejected by 6-step verifier.',
      };
      renderOverlays();
      return;
    }

    if (!state.grantedPermissions[data.appId]) {
      state.grantedPermissions[data.appId] = new Set();
    }

    state.miniSession = {
      ...data,
      lastConsentResult: null,
      lastError: null,
    };
    state.modal = { type: 'mini' };
    renderOverlays();
  } catch (err) {
    state.modal = {
      type: 'error',
      title: 'QuantMini Broker Unreachable',
      code: 'BROKER_UNREACHABLE',
      message: err.message,
    };
    renderOverlays();
  }
}

function openConsentSheet({ capability, reason, riskLevel = 'write', amountPaise = null, targetUrl = null }) {
  if (!state.miniSession) return;
  if (state.consentTimerId) clearInterval(state.consentTimerId);

  const ttlSeconds = 300;
  state.consentSheet = {
    sessionId: state.miniSession.sessionId,
    appId: state.miniSession.appId,
    displayName: state.miniSession.displayName,
    trustBadge: state.miniSession.trustBadge,
    capability,
    reason,
    riskLevel,
    amountPaise,
    targetUrl,
    remainingSeconds: ttlSeconds,
    remember: false,
    busy: false,
  };

  state.consentTimerId = setInterval(() => {
    if (!state.consentSheet) return;
    state.consentSheet.remainingSeconds = Math.max(0, state.consentSheet.remainingSeconds - 1);
    const timerNode = document.getElementById('consent-ttl-timer');
    if (timerNode) timerNode.textContent = formatTimer(state.consentSheet.remainingSeconds);
    if (state.consentSheet.remainingSeconds === 0) {
      closeConsentSheet();
      showToast('Consent request expired (fail-closed)');
    }
  }, 1000);

  renderConsentSheet();
}

function closeConsentSheet() {
  if (state.consentTimerId) {
    clearInterval(state.consentTimerId);
    state.consentTimerId = null;
  }
  state.consentSheet = null;
  renderConsentSheet();
}

async function submitConsentDecision(decision) {
  if (!state.consentSheet || state.consentSheet.busy) return;
  state.consentSheet.busy = true;
  renderConsentSheet();

  const sheet = state.consentSheet;
  try {
    const res = await fetch('/v1/mini/consent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: sheet.sessionId,
        capabilities: [sheet.capability],
        decision,
        sub: state.user.sub,
        deviceId: 'web-shell-01',
        reason: sheet.reason,
        remember: sheet.capability === 'payment.inapp' ? false : sheet.remember,
        targetUrl: sheet.targetUrl,
      }),
    });
    const data = await res.json();

    if (res.ok && data.ok) {
      if (!state.grantedPermissions[sheet.appId]) {
        state.grantedPermissions[sheet.appId] = new Set();
      }
      state.grantedPermissions[sheet.appId].add(sheet.capability);
      if (state.miniSession) {
        state.miniSession.lastConsentResult = data;
        state.miniSession.lastError = null;
      }
      showToast(`Granted ${sheet.capability} (TTL ${data.claims.ttl_seconds}s)`);
    } else {
      if (state.miniSession) {
        state.miniSession.lastError = data.error ?? {
          code: 'CONSENT_DENIED',
          message: 'Capability request denied fail-closed',
        };
      }
      showToast(`Denied: ${data?.error?.code ?? 'CONSENT_DENIED'}`);
    }
  } catch (err) {
    if (state.miniSession) {
      state.miniSession.lastError = { code: 'NETWORK_ERROR', message: err.message };
    }
  } finally {
    closeConsentSheet();
    renderOverlays();
  }
}

async function testBlockedCapability(cap) {
  if (!state.miniSession) return;
  const res = await fetch('/v1/mini/consent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sessionId: state.miniSession.sessionId,
      capabilities: [cap],
      decision: 'approve',
      sub: state.user.sub,
      deviceId: 'web-shell-01',
    }),
  });
  const data = await res.json();
  state.miniSession.lastError = data.error ?? {
    code: 'CAPABILITY_BLOCKED_IN_V1',
    message: `${cap} blocked`,
  };
  renderOverlays();
  showToast(`Fail-closed: ${state.miniSession.lastError.code}`);
}

function renderConsentSheet() {
  if (!state.consentSheet) {
    el.consentRoot.classList.add('qc-hidden');
    el.consentRoot.innerHTML = '';
    return;
  }

  const s = state.consentSheet;
  const isPayment = s.capability === 'payment.inapp';
  const riskClass = s.riskLevel === 'financial' ? 'is-financial' : s.riskLevel === 'read' ? 'is-read' : 'is-write';
  const riskTitle =
    s.riskLevel === 'financial'
      ? 'DESTRUCTIVE / FINANCIAL'
      : s.riskLevel === 'read'
        ? 'READ / CONTEXT'
        : 'WRITE / SENSOR';

  el.consentRoot.classList.remove('qc-hidden');
  el.consentRoot.innerHTML = `
    <div class="qc-sheet" role="dialog" aria-modal="true" aria-label="Explicit Consent Sheet">
      <div class="qc-consent-risk ${riskClass}">
        <div class="qc-row qc-gap-8 qc-extrabold qc-txt-12">
          ${ICONS.shieldAlert}
          <span>${riskTitle}</span>
        </div>
        <div class="mono tabular qc-txt-12 qc-bold">
          Expires in <span id="consent-ttl-timer">${formatTimer(s.remainingSeconds)}</span>
        </div>
      </div>

      <div class="qc-consent-body">
        <div>
          <div class="qc-txt-16 qc-bold">Allow ${escapeHtml(s.displayName)} access?</div>
          <div class="qc-txt-13 qc-secondary qc-mt-4">${escapeHtml(s.reason)}</div>
        </div>

        <div class="qc-consent-kv">
          <span class="qc-muted">Acting Mini-App</span>
          <strong>${escapeHtml(s.displayName)} (${escapeHtml(s.trustBadge.label)})</strong>
          <span class="qc-muted">On Behalf Of</span>
          <span class="mono">${escapeHtml(state.user.handle)} · ${escapeHtml(state.user.org)}</span>
          <span class="qc-muted">Exact Scope</span>
          <span class="mono qc-accent-txt qc-bold">${escapeHtml(s.capability)}</span>
          ${
            s.amountPaise !== null
              ? `<span class="qc-muted">Order Amount</span><strong class="tabular qc-txt-14">${escapeHtml(formatInrPaise(s.amountPaise))}</strong>`
              : ''
          }
        </div>

        ${
          isPayment
            ? `<div class="qc-txt-12 qc-muted">Financial scopes never support "Always Allow" and mint a single-use &lt;=5m token.</div>`
            : `<label class="qc-check-row">
                <input type="checkbox" id="consent-remember-chk" ${s.remember ? 'checked' : ''} />
                <span>Allow for this session (max 15m TTL)</span>
              </label>`
        }
      </div>

      <div class="qc-consent-actions">
        <button type="button" class="qc-btn-secondary" id="btn-consent-deny" ${s.busy ? 'disabled' : ''}>Deny</button>
        <button type="button" class="qc-btn-primary" id="btn-consent-approve" ${s.busy ? 'disabled' : ''}>Approve Once</button>
      </div>
    </div>
  `;
}

/* -------------------- Modal / Sheet Renderers -------------------- */

function renderQrModal() {
  const preset = state.qrState.selectedPreset;
  let resultCard = '';
  if (preset === 'merchant') {
    resultCard = `
      <div class="qc-card qc-card-subtle">
        <div class="qc-card-header">
          <div>
            <strong>BrewCraft Roasters</strong>
            <div class="mono qc-txt-11 qc-muted">https://pay.quantrinity.in/qr/bc-482</div>
          </div>
          <span class="qc-badge qc-badge-verified">${ICONS.shieldCheck}<span>Verified Merchant</span></span>
        </div>
        <div class="qc-baseline-between">
          <span class="qc-txt-12 qc-secondary">Stage-3 Merchant Checkout</span>
          <strong class="tabular qc-txt-22">${escapeHtml(formatInrPaise(48000))}</strong>
        </div>
        <button type="button" class="qc-btn-primary qc-w-full" id="btn-qr-pay-checkout">
          ${ICONS.creditCard}<span>Open Partner Checkout (Zero Card Entry Here)</span>
        </button>
      </div>
    `;
  } else if (preset === 'miniapp') {
    resultCard = `
      <div class="qc-card qc-card-subtle">
        <div class="qc-card-header">
          <strong>CityBite v2.4.1</strong>
          <span class="qc-badge qc-badge-verified">${ICONS.shieldCheck}<span>QuantStudio Signed</span></span>
        </div>
        <p class="qc-m0 qc-mb-10 qc-txt-12 qc-secondary">quantchat://miniapp/launch?appId=city-bite&amp;v=2.4.1</p>
        <button type="button" class="qc-btn-primary qc-w-full" data-launch-mini="city-bite">Verify &amp; Launch CityBite</button>
      </div>
    `;
  } else if (preset === 'contact') {
    resultCard = `
      <div class="qc-card qc-card-subtle">
        <div class="qc-card-header">
          <strong>Aarav Mehta (@aarav.quant)</strong>
          <span class="qc-badge qc-badge-verified">QuantID Verified</span>
        </div>
        <button type="button" class="qc-btn-primary qc-w-full" id="btn-qr-open-aarav">Open Encrypted Chat</button>
      </div>
    `;
  } else {
    resultCard = `
      <div class="qc-card qc-card-danger">
        <div class="qc-card-header">
          <strong class="qc-danger-txt">Untrusted External Domain</strong>
          <span class="qc-badge qc-badge-danger">Blocked Guard</span>
        </div>
        <p class="qc-m0 qc-txt-12">External link (<span class="mono">https://unknown-promo.example/claim</span>) is not a verified Quantrinity service.</p>
      </div>
    `;
  }

  return `
    <div class="qc-sheet" role="dialog" aria-modal="true" aria-label="QR Scan to Pay">
      <div class="qc-stage-header">
        <div class="qc-row qc-gap-8">
          ${ICONS.qr}
          <strong>Scan QR / Stage-3 Pay</strong>
          <span class="qc-badge qc-badge-verified tabular">&lt;200ms Ready</span>
        </div>
        <button type="button" class="qc-icon-btn" id="btn-close-modal" aria-label="Close modal">${ICONS.close}</button>
      </div>
      <div class="qc-pane-scroll qc-col qc-gap-12">
        <div class="qc-qr-viewfinder">
          <div class="qc-qr-frame">
            <div class="qc-qr-scanline"></div>
            ${ICONS.qr}
          </div>
          <div class="qc-mt-12 qc-flex qc-gap-8">
            <button type="button" class="qc-chip" id="btn-qr-torch">${state.qrState.torch ? 'Torch On' : 'Torch Off'}</button>
            <span class="qc-chip">Album QR</span>
          </div>
        </div>

        <div class="qc-flex qc-gap-6 qc-wrap">
          <button type="button" class="qc-chip ${preset === 'merchant' ? 'is-active' : ''}" data-qr-preset="merchant">Merchant QR</button>
          <button type="button" class="qc-chip ${preset === 'miniapp' ? 'is-active' : ''}" data-qr-preset="miniapp">QuantMini QR</button>
          <button type="button" class="qc-chip ${preset === 'contact' ? 'is-active' : ''}" data-qr-preset="contact">Contact QR</button>
          <button type="button" class="qc-chip ${preset === 'external' ? 'is-active' : ''}" data-qr-preset="external">External Guard</button>
        </div>

        ${resultCard}
      </div>
    </div>
  `;
}

function renderCallModal() {
  const c = state.call;
  return `
    <div class="qc-sheet" role="dialog" aria-modal="true" aria-label="LiveKit Voice and Video Call">
      <div class="qc-call-stage">
        <div class="qc-between qc-gap-8">
          <span class="qc-badge qc-badge-verified">${ICONS.lock}<span>LiveKit E2EE · 18 ms RTT</span></span>
          <span id="live-call-timer" class="mono tabular qc-txt-14 qc-bold">${formatTimer(c.seconds)}</span>
          <button type="button" class="qc-pip-mini-btn" id="btn-call-minimize" aria-label="Minimize to PiP" title="Minimize to PiP">
            ${ICONS.minimize}
          </button>
        </div>

        <div class="qc-call-hero">
          <span class="qc-avatar qc-avatar-lg qc-tone-emerald">${escapeHtml(c.peerName.slice(0, 2).toUpperCase())}</span>
          <div class="qc-bold qc-txt-17">${escapeHtml(c.peerName)}</div>
          <div class="qc-call-sub">${c.arLens ? 'On-Device AR Lens Active' : c.cameraOff ? 'HD Voice Encrypted' : '1080p Simulcast Video'}</div>
          <div class="qc-call-self">
            ${c.cameraOff ? 'Cam Off' : 'You'}
          </div>
        </div>

        <div class="qc-call-controls">
          <button type="button" class="qc-call-ctrl-btn ${c.muted ? 'is-active' : ''}" data-call-toggle="muted">
            ${ICONS.mic}<span>${c.muted ? 'Unmute' : 'Mute'}</span>
          </button>
          <button type="button" class="qc-call-ctrl-btn ${!c.cameraOff ? 'is-active' : ''}" data-call-toggle="cameraOff">
            ${ICONS.video}<span>${c.cameraOff ? 'Cam Off' : 'Camera'}</span>
          </button>
          <button type="button" class="qc-call-ctrl-btn ${c.arLens ? 'is-active' : ''}" data-call-toggle="arLens">
            ${ICONS.sparkles}<span>AR Lens</span>
          </button>
          <button type="button" class="qc-call-ctrl-btn ${c.screenShare ? 'is-active' : ''}" data-call-toggle="screenShare">
            ${ICONS.screenShare}<span>Share</span>
          </button>
          <button type="button" class="qc-call-ctrl-btn ${c.speaker ? 'is-active' : ''}" data-call-toggle="speaker">
            ${ICONS.volume}<span>Speaker</span>
          </button>
          <button type="button" class="qc-call-ctrl-btn" id="btn-call-pip-alt">
            ${ICONS.minimize}<span>PiP</span>
          </button>
          <button type="button" class="qc-call-ctrl-btn is-danger qc-call-end-span" id="btn-call-end">
            ${ICONS.close}<span>End Call</span>
          </button>
        </div>
      </div>
    </div>
  `;
}

function renderMiniModal() {
  const m = state.miniSession;
  if (!m) return '';
  const grantedSet = state.grantedPermissions[m.appId] ?? new Set();
  const activePerms = [...grantedSet];
  const badgeClass = m.trustBadge?.tier === 'verified_creator' ? 'qc-badge-creator' : 'qc-badge-verified';

  return `
    <div class="qc-mini-container" role="dialog" aria-modal="true" aria-label="QuantMini Sandboxed Container">
      <!-- Persistent Unspoofable Host Chrome Bar -->
      <div class="qc-host-chrome">
        <div class="qc-host-chrome-top">
          <div class="qc-host-identity">
            <span class="qc-mini-icon qc-mini-icon-sm qc-tone-emerald">${escapeHtml(m.displayName.slice(0, 2).toUpperCase())}</span>
            <div class="qc-min-w0">
              <div class="qc-row qc-gap-6 qc-wrap">
                <strong class="qc-txt-14">${escapeHtml(m.displayName)}</strong>
                <span class="qc-badge ${badgeClass}" data-testid="mini-verified-badge">
                  ${ICONS.shieldCheck}<span>${escapeHtml(m.trustBadge?.label ?? 'Verified')}</span>
                </span>
              </div>
              <div class="mono qc-txt-10 qc-muted">
                v${escapeHtml(m.version)} · Host Verified Chrome
              </div>
            </div>
          </div>

          <div class="qc-capsule-pill" aria-label="Host Controls">
            <button type="button" class="qc-capsule-btn" id="btn-mini-restart" aria-label="Restart Mini-App" title="Re-verify bundle">${ICONS.more}</button>
            <span class="qc-capsule-sep"></span>
            <button type="button" class="qc-capsule-btn" id="btn-mini-close" aria-label="Close Mini-App" title="Terminate Sandbox">${ICONS.close}</button>
          </div>
        </div>

        <!-- Active Permission Capsule -->
        <div class="qc-perm-capsule" data-testid="active-permission-capsule">
          <span class="qc-badge qc-pill-neutral">
            ${ICONS.lock}<span>Session Active</span>
          </span>
          ${
            activePerms.length === 0
              ? '<span class="qc-txt-11 qc-muted">No sensitive scopes granted yet</span>'
              : activePerms
                  .map(
                    (cap) => `
                <button type="button" class="qc-perm-dot-pill" data-revoke-perm="${escapeHtml(m.appId)}:${escapeHtml(cap)}" title="Tap to revoke immediately">
                  <span class="qc-pulse-dot"></span>
                  <span class="mono">${escapeHtml(cap)}</span>
                  <span>×</span>
                </button>`,
                  )
                  .join('')
          }
        </div>
      </div>

      <!-- Isolated Mini-App Sandbox Viewport -->
      <div class="qc-mini-viewport">
        <div class="qc-card">
          <div class="qc-card-header">
            <strong class="qc-txt-13">6-Step Cryptographic Attestation</strong>
            <span class="qc-badge qc-badge-verified">Passed</span>
          </div>
          <div class="qc-consent-kv">
            <span class="qc-muted">Session ID</span>
            <span class="mono">${escapeHtml(m.sessionId.slice(0, 18))}...</span>
            <span class="qc-muted">Signing Key</span>
            <span class="mono">${escapeHtml(m.kid)}</span>
            <span class="qc-muted">Bundle SHA</span>
            <span class="mono">${escapeHtml(m.bundleSha256.slice(0, 20))}...</span>
            <span class="qc-muted">Allowed Egress</span>
            <span class="mono">${escapeHtml(m.allowedOrigins.join(', '))}</span>
          </div>
        </div>

        <div class="qc-card">
          <div class="qc-card-header">
            <strong class="qc-txt-13">Live Capability Broker Actions</strong>
            <span class="qc-txt-11 qc-muted">Fail-Closed Consent</span>
          </div>
          <div class="qc-col qc-gap-8">
            <button type="button" class="qc-btn-secondary" data-request-cap="location.city">
              ${ICONS.mapPin}<span>Request City Location (location.city)</span>
            </button>
            <button type="button" class="qc-btn-secondary" data-request-cap="camera.capture">
              ${ICONS.camera}<span>Request Camera Capture (camera.capture)</span>
            </button>
            <button type="button" class="qc-btn-primary" data-request-cap="payment.inapp">
              ${ICONS.creditCard}<span>Checkout Order ${escapeHtml(formatInrPaise(48000))} (payment.inapp)</span>
            </button>
            <button type="button" class="qc-btn-secondary" data-blocked-cap="contact.read">
              ${ICONS.shieldAlert}<span>Test Blocked Scope (contact.read)</span>
            </button>
          </div>
        </div>

        ${
          m.lastConsentResult
            ? `
          <div class="qc-card qc-card-accent">
            <div class="qc-card-header">
              <strong class="qc-txt-13 qc-accent-txt">Minted Scoped Capability JWT</strong>
              <span class="mono tabular qc-txt-11">TTL ${m.lastConsentResult.claims.ttl_seconds}s</span>
            </div>
            <div class="mono qc-txt-11 qc-break-all qc-secondary">
              jti=${escapeHtml(m.lastConsentResult.claims.jti)} · caps=${escapeHtml(m.lastConsentResult.claims.caps.join(','))}
            </div>
          </div>`
            : ''
        }

        ${
          m.lastError
            ? `
          <div class="qc-card qc-card-danger">
            <div class="qc-card-header">
              <strong class="qc-txt-13 qc-danger-txt">Blocked: ${escapeHtml(m.lastError.code)}</strong>
            </div>
            <div class="qc-txt-12">${escapeHtml(m.lastError.message)}</div>
          </div>`
            : ''
        }
      </div>
    </div>
  `;
}

function renderPaletteModal() {
  const q = state.paletteQuery.trim().toLowerCase();
  const items = [
    ...state.threads.map((t) => ({ label: `Chat: ${t.name}`, action: `thread:${t.id}` })),
    ...state.catalog.map((a) => ({ label: `QuantMini: ${a.displayName}`, action: `mini:${a.appId}` })),
    { label: 'Scan QR to Pay', action: 'qr' },
    { label: 'Start LiveKit Video Call', action: 'call' },
    { label: 'Cycle Theme (Light / Dark / AMOLED)', action: 'theme' },
    { label: `Ask Quanti about "${state.paletteQuery || 'unread summary'}"`, action: 'quanti' },
  ].filter((i) => !q || i.label.toLowerCase().includes(q));

  return `
    <div class="qc-sheet" role="dialog" aria-modal="true" aria-label="Command Palette">
      <div class="qc-subbar qc-p12">
        <input type="text" id="palette-input" class="qc-composer-input" placeholder="Search chats, QuantMini, actions..." value="${escapeHtml(state.paletteQuery)}" />
        <button type="button" class="qc-icon-btn" id="btn-close-modal" aria-label="Close palette">${ICONS.close}</button>
      </div>
      <div class="qc-pane-scroll">
        <div class="qc-action-list">
          ${items
            .map(
              (item) => `
            <button type="button" class="qc-action-row" data-palette-action="${escapeHtml(item.action)}">
              <span>${escapeHtml(item.label)}</span>
              ${ICONS.chevronRight}
            </button>`,
            )
            .join('')}
        </div>
      </div>
    </div>
  `;
}

function renderSwitcherModal() {
  const apps = ['QuantMail', 'QuantZing', 'Quanty', 'QuantGit', 'QuantDrive', 'QuantPay', 'QuantGram', 'QuanTube', 'QuantStore'];
  return `
    <div class="qc-sheet" role="dialog" aria-modal="true" aria-label="QuantID Account and Org Switcher">
      <div class="qc-stage-header">
        <strong>QuantID Account &amp; Org Switcher</strong>
        <button type="button" class="qc-icon-btn" id="btn-close-modal" aria-label="Close">${ICONS.close}</button>
      </div>
      <div class="qc-pane-scroll qc-col qc-gap-12">
        <div class="qc-card">
          <div class="qc-between qc-gap-10">
            <div>
              <strong>${escapeHtml(state.user.name)}</strong>
              <div class="mono qc-txt-12 qc-muted">${escapeHtml(state.user.handle)}</div>
            </div>
            <span class="qc-badge qc-badge-verified">${ICONS.shieldCheck}<span>Passkey</span></span>
          </div>
          <div class="qc-flex qc-gap-8 qc-mt-12">
            ${state.user.orgs
              .map(
                (org) => `
              <button type="button" class="qc-chip ${state.user.org === org ? 'is-active' : ''}" data-switch-org="${escapeHtml(org)}">${escapeHtml(org)}</button>`,
              )
              .join('')}
          </div>
        </div>
        <div class="qc-card">
          <div class="qc-card-header"><strong class="qc-txt-13">Quantrinity Ecosystem Launcher</strong></div>
          <div class="qc-launcher-grid">
            ${apps
              .map(
                (name) => `
              <button type="button" class="qc-pay-tile qc-launcher-tile" data-app-launch="${escapeHtml(name)}">
                <span class="qc-txt-12">${escapeHtml(name)}</span>
              </button>`,
              )
              .join('')}
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderOverlays() {
  renderPipCapsule();
  renderConsentSheet();

  if (!state.modal) {
    el.modalRoot.classList.add('qc-hidden');
    el.modalRoot.innerHTML = '';
    return;
  }

  el.modalRoot.classList.remove('qc-hidden');
  if (state.modal.type === 'qr') {
    el.modalRoot.innerHTML = renderQrModal();
  } else if (state.modal.type === 'call') {
    el.modalRoot.innerHTML = renderCallModal();
  } else if (state.modal.type === 'mini') {
    el.modalRoot.innerHTML = renderMiniModal();
  } else if (state.modal.type === 'palette') {
    el.modalRoot.innerHTML = renderPaletteModal();
    const inp = document.getElementById('palette-input');
    if (inp) {
      inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
    }
  } else if (state.modal.type === 'switcher') {
    el.modalRoot.innerHTML = renderSwitcherModal();
  } else if (state.modal.type === 'myqr') {
    el.modalRoot.innerHTML = `
      <div class="qc-sheet" role="dialog" aria-modal="true" aria-label="My QuantID QR">
        <div class="qc-stage-header">
          <strong>My QuantID QR</strong>
          <button type="button" class="qc-icon-btn" id="btn-close-modal" aria-label="Close">${ICONS.close}</button>
        </div>
        <div class="qc-pane-scroll qc-col qc-gap-12 qc-text-center qc-row">
          <div class="qc-qr-frame qc-myqr-box">${ICONS.qr}</div>
          <strong>${escapeHtml(state.user.name)}</strong>
          <span class="mono qc-muted">${escapeHtml(state.user.handle)}</span>
        </div>
      </div>
    `;
  } else if (state.modal.type === 'error') {
    el.modalRoot.innerHTML = `
      <div class="qc-sheet" role="dialog" aria-modal="true" aria-label="Security Verification Error">
        <div class="qc-consent-risk is-financial">
          <div class="qc-row qc-gap-8 qc-extrabold">
            ${ICONS.shieldAlert}
            <span>${escapeHtml(state.modal.title)}</span>
          </div>
          <button type="button" class="qc-icon-btn" id="btn-close-modal" aria-label="Close">${ICONS.close}</button>
        </div>
        <div class="qc-consent-body">
          <div class="mono qc-txt-12 qc-danger-txt qc-bold">${escapeHtml(state.modal.code)}</div>
          <p class="qc-m0 qc-txt-14">${escapeHtml(state.modal.message)}</p>
        </div>
        <div class="qc-consent-footer-end">
          <button type="button" class="qc-btn-primary" id="btn-close-modal">Dismiss</button>
        </div>
      </div>
    `;
  }
}

function render() {
  updateNavIndicators();
  syncUnreadBadges();

  if (state.activeTab === 'chats') {
    el.listPane.innerHTML = renderChatsListPane();
    el.stagePane.innerHTML = renderChatStage();
  } else if (state.activeTab === 'moments') {
    el.listPane.innerHTML = renderMomentsListPane();
    el.stagePane.innerHTML = renderMomentsStage();
  } else if (state.activeTab === 'discover') {
    el.listPane.innerHTML = renderDiscoverListPane();
    el.stagePane.innerHTML = renderDiscoverStage();
  } else if (state.activeTab === 'me') {
    el.listPane.innerHTML = renderMeListPane();
    el.stagePane.innerHTML = renderMeStage();
  }

  renderQuantiDrawer();
  renderOverlays();
}

/* -------------------- Data Hydration from Live Broker -------------------- */

async function hydrateFromBroker() {
  try {
    const [catRes, crlRes] = await Promise.all([fetch('/v1/mini/catalog'), fetch('/v1/mini/crl')]);
    if (catRes.ok) {
      const catJson = await catRes.json();
      if (Array.isArray(catJson.items) && catJson.items.length > 0) {
        state.catalog = catJson.items;
      }
    }
    if (crlRes.ok) {
      const crlJson = await crlRes.json();
      if (Array.isArray(crlJson.entries)) {
        state.crlEntries = crlJson.entries;
      }
    }
    if (state.activeTab === 'discover') render();
  } catch {
    // Keep offline-safe default catalog
  }
}

/* -------------------- Global Event Wiring -------------------- */

document.addEventListener('click', (e) => {
  const target = e.target.closest('button');
  if (!target) {
    if (e.target === el.modalRoot && state.modal?.type !== 'mini') {
      state.modal = null;
      renderOverlays();
    }
    return;
  }

  if (target.dataset.tab) {
    setTab(target.dataset.tab);
    return;
  }
  if (target.dataset.jumpTab) {
    setTab(target.dataset.jumpTab);
    return;
  }
  if (target.dataset.chatFilter) {
    state.chatFilter = target.dataset.chatFilter;
    render();
    return;
  }
  if (target.dataset.openThread) {
    state.activeThreadId = target.dataset.openThread;
    const thread = getActiveThread();
    thread.unread = 0;
    state.mobileStageOpen = true;
    render();
    return;
  }
  if (target.dataset.launchMini) {
    launchQuantMini(target.dataset.launchMini);
    return;
  }
  if (target.dataset.openSnap) {
    const thread = getActiveThread();
    const msg = thread.messages.find((m) => m.id === target.dataset.openSnap);
    if (msg && !msg.opened) {
      msg.opened = true;
      showToast(`Viewing ephemeral Snap (${msg.ttlSeconds}s TTL)`);
      render();
    }
    return;
  }
  if (target.dataset.momentAud) {
    state.momentAudience = target.dataset.momentAud;
    render();
    return;
  }
  if (target.dataset.likeMoment) {
    const m = state.moments.find((item) => item.id === target.dataset.likeMoment);
    if (m) {
      m.liked = !m.liked;
      m.likes += m.liked ? 1 : -1;
      render();
    }
    return;
  }
  if (target.dataset.setTheme) {
    setTheme(target.dataset.setTheme);
    return;
  }
  if (target.dataset.qrPreset) {
    state.qrState.selectedPreset = target.dataset.qrPreset;
    renderOverlays();
    return;
  }
  if (target.dataset.callToggle) {
    const k = target.dataset.callToggle;
    state.call[k] = !state.call[k];
    renderOverlays();
    return;
  }
  if (target.dataset.quantiTier) {
    state.quantiTier = target.dataset.quantiTier;
    renderQuantiDrawer();
    return;
  }
  if (target.dataset.requestCap) {
    const cap = target.dataset.requestCap;
    const isPay = cap === 'payment.inapp';
    openConsentSheet({
      capability: cap,
      riskLevel: isPay ? 'financial' : 'write',
      reason: isPay
        ? 'Authorize single-use Stage-3 merchant order settlement via QuantPay Core.'
        : `Allow ${state.miniSession?.displayName ?? 'QuantMini'} scoped ${cap} access for this session.`,
      amountPaise: isPay ? 48000 : null,
      targetUrl: state.miniSession?.allowedOrigins?.[0]
        ? `${state.miniSession.allowedOrigins[0]}/v1/session`
        : null,
    });
    return;
  }
  if (target.dataset.blockedCap) {
    testBlockedCapability(target.dataset.blockedCap);
    return;
  }
  if (target.dataset.revokePerm) {
    const [appId, cap] = target.dataset.revokePerm.split(':');
    state.grantedPermissions[appId]?.delete(cap);
    showToast(`Revoked ${cap} on ${appId} (<50ms)`);
    render();
    return;
  }
  if (target.dataset.switchOrg) {
    state.user.org = target.dataset.switchOrg;
    showToast(`Switched QuantID context: ${state.user.org}`);
    renderOverlays();
    return;
  }
  if (target.dataset.paletteAction) {
    const act = target.dataset.paletteAction;
    state.modal = null;
    if (act.startsWith('thread:')) {
      state.activeTab = 'chats';
      state.activeThreadId = act.slice(7);
      state.mobileStageOpen = true;
    } else if (act.startsWith('mini:')) {
      launchQuantMini(act.slice(5));
      return;
    } else if (act === 'qr') {
      state.modal = { type: 'qr' };
    } else if (act === 'call') {
      startLiveCall('video');
      return;
    } else if (act === 'theme') {
      cycleTheme();
    } else if (act === 'quanti') {
      state.quantiDrawerOpen = true;
    }
    render();
    return;
  }
  if (target.dataset.officialToast) {
    showToast(`Official Account: ${target.dataset.officialToast}`);
    return;
  }
  if (target.dataset.storyToast) {
    showToast(`24h Ephemeral Story: ${target.dataset.storyToast}`);
    return;
  }
  if (target.dataset.momentSource) {
    showToast(`Deep link ready: ${target.dataset.momentSource}`);
    return;
  }
  if (target.dataset.appLaunch) {
    showToast(`SSO Handoff to ${target.dataset.appLaunch} (${state.user.org})`);
    return;
  }

  switch (target.id) {
    case 'mobile-back-btn':
      state.mobileStageOpen = false;
      render();
      break;
    case 'btn-open-qr':
    case 'discover-scan-qr':
    case 'btn-me-scan-pay':
      state.modal = { type: 'qr' };
      renderOverlays();
      break;
    case 'cmd-palette-trigger':
    case 'btn-mobile-search':
      state.paletteQuery = '';
      state.modal = { type: 'palette' };
      renderOverlays();
      break;
    case 'btn-quick-call':
    case 'btn-stage-video-call':
      startLiveCall('video');
      break;
    case 'btn-stage-voice-call':
      startLiveCall('voice');
      break;
    case 'btn-stage-launch-mini':
      launchQuantMini('city-bite');
      break;
    case 'btn-quanti-toggle':
    case 'btn-close-quanti':
      state.quantiDrawerOpen = !state.quantiDrawerOpen;
      render();
      break;
    case 'btn-theme-cycle':
      cycleTheme();
      break;
    case 'btn-quick-plus':
      state.modal = { type: 'switcher' };
      renderOverlays();
      break;
    case 'btn-quantid-rail':
    case 'btn-me-switcher':
      state.modal = { type: 'switcher' };
      renderOverlays();
      break;
    case 'btn-me-myqr':
      state.modal = { type: 'myqr' };
      renderOverlays();
      break;
    case 'btn-toggle-official':
      state.officialOpen = !state.officialOpen;
      render();
      break;
    case 'btn-snap-camera-strip':
    case 'btn-moment-new-snap':
      showToast('On-device AR Lens viewfinder initialized (<200ms)');
      break;
    case 'btn-send-snap-msg': {
      const thread = getActiveThread();
      thread.messages.push({
        id: `m-${Date.now()}`,
        sender: 'You',
        outgoing: true,
        time: 'Now',
        kind: 'snap',
        ttlSeconds: 10,
        opened: false,
      });
      thread.preview = 'Sent Ephemeral Snap (10s TTL)';
      render();
      break;
    }
    case 'discover-toggle-map':
    case 'btn-stage-toggle-map':
      state.snapMapSharing = !state.snapMapSharing;
      showToast(state.snapMapSharing ? 'Snap Map sharing active (15m TTL)' : 'Snap Map Ghost Mode enabled');
      render();
      break;
    case 'btn-test-tamper':
      launchQuantMini('city-bite', { tamperTest: true });
      break;
    case 'btn-refresh-crl':
      hydrateFromBroker().then(() => showToast('CRL feed synced'));
      break;
    case 'btn-qr-torch':
      state.qrState.torch = !state.qrState.torch;
      renderOverlays();
      break;
    case 'btn-qr-pay-checkout':
      state.modal = null;
      renderOverlays();
      showToast(`Redirecting to QuantPay Stage-3 Partner Checkout (${formatInrPaise(48000)})`);
      break;
    case 'btn-qr-open-aarav':
      state.modal = null;
      state.activeTab = 'chats';
      state.activeThreadId = 't-aarav';
      state.mobileStageOpen = true;
      render();
      break;
    case 'btn-call-minimize':
    case 'btn-call-pip-alt':
      minimizeCallToPip();
      break;
    case 'btn-pip-restore':
      restoreCallFromPip();
      break;
    case 'btn-pip-end':
    case 'btn-call-end':
      endLiveCall();
      break;
    case 'btn-mini-close':
      state.miniSession = null;
      state.modal = null;
      renderOverlays();
      showToast('QuantMini sandbox terminated cleanly');
      break;
    case 'btn-mini-restart':
      if (state.miniSession) launchQuantMini(state.miniSession.appId);
      break;
    case 'btn-consent-deny':
      submitConsentDecision('deny');
      break;
    case 'btn-consent-approve':
      submitConsentDecision('approve');
      break;
    case 'btn-close-modal':
      state.modal = null;
      renderOverlays();
      break;
    default:
      break;
  }
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'palette-input') {
    state.paletteQuery = e.target.value;
    renderOverlays();
  }
  if (e.target.id === 'consent-remember-chk' && state.consentSheet) {
    state.consentSheet.remember = e.target.checked;
  }
});

document.addEventListener('submit', (e) => {
  if (e.target.id === 'chat-composer-form') {
    e.preventDefault();
    const inp = document.getElementById('chat-input');
    const text = inp?.value?.trim();
    if (!text) return;
    const thread = getActiveThread();
    thread.messages.push({
      id: `m-${Date.now()}`,
      sender: 'You',
      outgoing: true,
      time: 'Now',
      kind: 'text',
      text,
    });
    thread.preview = text;
    thread.time = 'Now';
    render();
    const scroller = document.getElementById('chat-messages-scroll');
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  } else if (e.target.id === 'moment-compose-form') {
    e.preventDefault();
    const inp = document.getElementById('moment-input');
    const text = inp?.value?.trim();
    if (!text) return;
    state.moments.unshift({
      id: `mom-${Date.now()}`,
      author: state.user.name,
      initials: state.user.name.slice(0, 2).toUpperCase(),
      tone: 'emerald',
      source: 'QuantChat · Native',
      sourceLink: 'Audience Verified',
      audience: state.momentAudience,
      time: 'Just now',
      visualClass: 'qc-moment-visual-a',
      visualTitle: 'Native Moment',
      visualSubtitle: `Visible strictly to ${state.momentAudience}`,
      text,
      likes: 1,
      liked: false,
    });
    render();
  } else if (e.target.id === 'quanti-form') {
    e.preventDefault();
    const inp = document.getElementById('quanti-input');
    const q = inp?.value?.trim();
    if (!q) return;
    state.quantiMessages.push({ role: 'user', text: q });
    state.quantiMessages.push({
      role: 'assistant',
      text: `[${state.quantiTier}] Scoped summary for "${getActiveThread().name}": ${getActiveThread().preview}`,
      trace: 'mcp:chat.read (11 ms · Read)',
    });
    renderQuantiDrawer();
  }
});

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    state.paletteQuery = '';
    state.modal = state.modal?.type === 'palette' ? null : { type: 'palette' };
    renderOverlays();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') {
    e.preventDefault();
    state.quantiDrawerOpen = !state.quantiDrawerOpen;
    render();
  } else if (e.key === 'Escape') {
    if (state.consentSheet) {
      submitConsentDecision('deny');
    } else if (state.modal) {
      state.modal = null;
      renderOverlays();
    }
  }
});

// Initial synchronous render (<16ms) + background broker hydration
render();
hydrateFromBroker();
