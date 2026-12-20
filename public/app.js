/* ==========================================================================
   MemoryBox — Reference Editorial UI + Full-Stack MongoDB Logic
   ========================================================================== */

const VIEW_TITLES = {
  dashboard: 'A place for your moments',
  memories: 'My Memories',
  albums: 'Albums',
  diary: 'My Journal',
  timeline: 'Life Timeline',
  onthisday: 'On This Day',
  reminders: 'Special Dates',
  capsules: 'Time Capsule',
  documents: 'Document Vault',
  settings: 'Settings'
};

let currentUser = null;
let state = {
  memories: [],
  albums: [],
  diary: [],
  hasJournalPin: false,
  journalLocked: false,
  diaryCount: 0,
  reminders: [],
  documents: []
};

let activeView = 'dashboard';
let activeAlbumId = null;
let homeFavoritesOnly = false;
let memoriesFavoritesOnly = false;
let pendingNotePhotos = [];
let pendingDiaryPhotos = [];

// ---------- Helpers ----------

function pad2(num) {
  return String(num).padStart(2, '0');
}

function getTodayParts() {
  const now = new Date();
  return {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
    iso: `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`
  };
}

function formatReadableDate(isoDate) {
  if (!isoDate) return 'No date';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}

function getDayMonthParts(isoDate) {
  if (!isoDate) return { day: '--', month: '---' };
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return {
    day: pad2(d),
    month: dt.toLocaleDateString('en-US', { month: 'short' }).toUpperCase()
  };
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message) {
  const toast = document.getElementById('toast');
  toast.textContent = `♡ ${message}`;
  toast.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    toast.classList.add('hidden');
  }, 2600);
}

// ---------- API Client ----------

async function apiRequest(url, options = {}) {
  const config = {
    method: options.method || 'GET',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  };
  if (options.body !== undefined) {
    config.body = JSON.stringify(options.body);
  }

  const res = await fetch(url, config);
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    if (res.status === 401 && !url.startsWith('/api/auth/login') && !url.startsWith('/api/auth/signup')) {
      showAuthGate();
    }
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

// ---------- Auth UI Flow ----------

function showAuthError(msg) {
  const box = document.getElementById('authError');
  if (!msg) {
    box.textContent = '';
    box.classList.add('hidden');
    return;
  }
  box.textContent = msg;
  box.classList.remove('hidden');
}

function showAuthGate() {
  currentUser = null;
  document.getElementById('appShell').classList.add('hidden');
  document.getElementById('authGate').classList.remove('hidden');
}

function showAppForUser(user) {
  currentUser = user;
  const fullName = user.name || 'memory keeper';
  const firstName = fullName.split(' ')[0];
  const initial = firstName.charAt(0).toUpperCase() || 'M';

  document.getElementById('personalGreeting').innerHTML =
    `Hello, ${escapeHtml(firstName)}<span class="accent-dot">.</span>`;
  document.getElementById('currentUserName').textContent = fullName;
  document.getElementById('currentUserEmail').textContent = user.email || 'Personal archive';
  document.getElementById('sidebarAvatarInitial').textContent = initial;
  document.getElementById('topbarAvatarBtn').textContent = initial;

  document.getElementById('authGate').classList.add('hidden');
  document.getElementById('appShell').classList.remove('hidden');
  showAuthError('');

  const hashView = window.location.hash.replace(/^#/, '');
  const initialView = VIEW_TITLES[hashView] ? hashView : 'dashboard';
  if (!history.state || !history.state.view) {
    history.replaceState({ view: initialView }, '', `#${initialView}`);
  }
  switchView(initialView, { pushHistory: false });
}

async function loadArchiveFromServer() {
  const data = await apiRequest('/api/archive');
  state = {
    memories: data.memories || [],
    albums: data.albums || [],
    diary: data.diary || [],
    hasJournalPin: Boolean(data.hasJournalPin),
    journalLocked: Boolean(data.journalLocked),
    diaryCount: Number(data.diaryCount || 0),
    reminders: data.reminders || [],
    documents: data.documents || []
  };
  renderAll();
}

async function checkSessionAndStart() {
  try {
    const { user } = await apiRequest('/api/auth/me');
    showAppForUser(user);
    await loadArchiveFromServer();
  } catch {
    showAuthGate();
  }
}

// ---------- Core "On This Day" & Reminder Engines ----------

function getOnThisDayMemories() {
  const today = getTodayParts();
  const targetMmDd = `-${pad2(today.month)}-${pad2(today.day)}`;
  return state.memories
    .filter((mem) => {
      if (mem.isLocked) return false;
      if (!mem.date || !mem.date.endsWith(targetMmDd)) return false;
      const memYear = Number(mem.date.slice(0, 4));
      return memYear < today.year;
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}

function getDaysUntilNextOccurrence(isoDate) {
  if (!isoDate) return 999;
  const [, month, day] = isoDate.split('-').map(Number);
  const now = new Date();
  const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let next = new Date(now.getFullYear(), month - 1, day);
  if (next < todayMid) {
    next = new Date(now.getFullYear() + 1, month - 1, day);
  }
  return Math.round((next.getTime() - todayMid.getTime()) / (1000 * 60 * 60 * 24));
}

function formatCountdown(days) {
  if (days === 0) return 'Today!';
  if (days === 1) return 'Tomorrow';
  return `In ${days} days`;
}

// ---------- Navigation & Modals ----------

function switchView(viewName, { pushHistory = true } = {}) {
  const targetView = VIEW_TITLES[viewName] ? viewName : 'dashboard';
  const changed = targetView !== activeView;
  activeView = targetView;

  if (pushHistory && (changed || window.location.hash !== `#${targetView}`)) {
    history.pushState({ view: targetView }, '', `#${targetView}`);
  }

  document.querySelectorAll('.nav-link[data-view]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === targetView);
  });
  document.querySelectorAll('.view').forEach((sec) => {
    sec.classList.toggle('active', sec.id === `view-${targetView}`);
  });
  document.getElementById('pageTitle').textContent = VIEW_TITLES[targetView] || 'MemoryBox';
  closeMobileSidebar();
  renderAll();
  if (changed) {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
}

function openModal(modalId) {
  const el = document.getElementById(modalId);
  if (!el) return;
  el.classList.remove('hidden');
  if (currentUser && history.state?.modal !== modalId) {
    history.pushState({ view: activeView, modal: modalId }, '', `#${activeView}`);
  }
}

function closeModal(modalId) {
  const el = document.getElementById(modalId);
  if (el) el.classList.add('hidden');
  if (currentUser && history.state?.modal === modalId) {
    history.back();
  }
}

function closeMobileSidebar() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebarBackdrop').classList.add('hidden');
}

// ---------- Render Functions ----------

function renderAll() {
  renderHeaderDate();
  renderBadges();
  renderHome();
  renderMemoryFilterOptions();
  renderMemories();
  renderOnThisDayView();
  renderAlbums();
  renderTimeline();
  renderCapsules();
  renderDiary();
  renderReminders();
  renderDocuments();
}

function renderHeaderDate() {
  const now = new Date();
  const formatted = now.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric'
  }).toUpperCase().replace(',', ' ·');
  document.getElementById('todayDateLabel').textContent = formatted;
  document.getElementById('otdDateBadge').textContent = now.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric'
  });
}

function renderBadges() {
  const soonCount = state.reminders.filter((r) => getDaysUntilNextOccurrence(r.date) <= 30).length;
  const remBadge = document.getElementById('upcomingReminderBadge');
  remBadge.textContent = String(soonCount);
  remBadge.classList.toggle('hidden', soonCount === 0);
  document.getElementById('topbarBellDot').classList.toggle('hidden', soonCount === 0);

  const lockedCount = state.memories.filter((m) => m.isLocked).length;
  const capBadge = document.getElementById('lockedCapsuleBadge');
  capBadge.textContent = String(lockedCount);
  capBadge.classList.toggle('hidden', lockedCount === 0);

  const otdCount = getOnThisDayMemories().length;
  document.getElementById('otdNavDot').classList.toggle('hidden', otdCount === 0);

  document.getElementById('journalNavLockBadge').classList.toggle('hidden', !state.journalLocked);
  const pinStatus = document.getElementById('settingsJournalPinStatus');
  const pinBtn = document.getElementById('settingsJournalPinBtn');
  if (state.hasJournalPin) {
    pinStatus.textContent = state.journalLocked
      ? 'PIN lock is active (Journal is currently locked).'
      : 'PIN lock is active (Journal is currently unlocked).';
    pinBtn.textContent = 'Manage PIN';
  } else {
    pinStatus.textContent = 'Protect your private journal entries with a 4–6 digit PIN.';
    pinBtn.textContent = 'Set PIN';
  }

  const recStatus = document.getElementById('settingsRecoveryStatus');
  const recBtn = document.getElementById('manageRecoveryBtn');
  if (currentUser && currentUser.hasRecoveryQuestion) {
    recStatus.textContent = `Active question: "${currentUser.recoveryQuestion}"`;
    recBtn.textContent = 'Update Question';
  } else {
    recStatus.textContent = 'Set a security question so you can use Forgot Password anytime.';
    recBtn.textContent = 'Set Question';
  }
}

function renderMemoryCardHtml(mem, extraTag = '') {
  if (mem.isLocked) {
    const daysText = mem.daysUntilUnlock === 1 ? 'Unlocks tomorrow' : `Unlocks in ${mem.daysUntilUnlock} days`;
    const sealedCount = Number(mem.totalPhotosCount || 0);
    const sealedPhotoText = sealedCount > 0 ? ` · ${sealedCount} sealed ${sealedCount === 1 ? 'photo' : 'photos'}` : '';
    return `
      <article class="memory-card-ref capsule-sealed">
        <button type="button" class="memory-thumb-btn" data-view-memory="${mem.id}">
          <div class="capsule-seal-cover">
            <span style="font-size:24px;">🔒</span>
            <strong style="font-size:13px;">Time Capsule Sealed</strong>
            <span class="capsule-countdown-pill">${escapeHtml(daysText)} · ${formatReadableDate(mem.unlockDate)}</span>
          </div>
          <span class="memory-cat-pill">${escapeHtml(mem.category || 'Milestone')}</span>
        </button>
        <div class="memory-card-body">
          <div class="memory-card-top">
            <button type="button" class="memory-title-btn" data-view-memory="${mem.id}">
              <h4>${escapeHtml(mem.title)}</h4>
              <p class="memory-date-sub">Opens ${formatReadableDate(mem.unlockDate)}${escapeHtml(sealedPhotoText)}</p>
            </button>
          </div>
          <p class="memory-note-snippet">Locked on the server until ${formatReadableDate(mem.unlockDate)}.</p>
          <div class="memory-card-footer">
            <button type="button" class="mini-link" data-view-memory="${mem.id}">Check status</button>
            <button type="button" class="mini-link danger" data-delete-memory="${mem.id}">Delete</button>
          </div>
        </div>
      </article>
    `;
  }

  const coverSrc = mem.photo || (Array.isArray(mem.photos) && mem.photos[0]) || '';
  const thumbHtml = coverSrc
    ? `<img src="${escapeHtml(coverSrc)}" alt="${escapeHtml(mem.title)}" loading="lazy" />`
    : `<div class="memory-thumb-placeholder">✦ ${escapeHtml(mem.category || 'Memory')}</div>`;

  const favClass = mem.favorite ? 'active' : '';
  const favIcon = mem.favorite ? '♥' : '♡';
  const unlockedBadge = mem.unlockDate
    ? `<span class="capsule-unlocked-pill">🔓 Unlocked ${formatReadableDate(mem.unlockDate)}</span>`
    : '';

  return `
    <article class="memory-card-ref">
      <button type="button" class="memory-thumb-btn" data-view-memory="${mem.id}">
        ${thumbHtml}
        <span class="memory-cat-pill">${escapeHtml(extraTag || mem.category || 'Little moments')}</span>
      </button>
      <div class="memory-card-body">
        ${unlockedBadge}
        <div class="memory-card-top">
          <button type="button" class="memory-title-btn" data-view-memory="${mem.id}">
            <h4>${escapeHtml(mem.title)}</h4>
            <p class="memory-date-sub">${formatReadableDate(mem.date)}</p>
          </button>
          <button type="button" class="fav-heart-btn ${favClass}" data-fav-memory="${mem.id}" aria-label="Toggle favourite">${favIcon}</button>
        </div>
        <p class="memory-note-snippet">${escapeHtml(mem.story)}</p>
        <div class="memory-card-footer">
          <button type="button" class="mini-link" data-edit-memory="${mem.id}">Edit</button>
          <button type="button" class="mini-link danger" data-delete-memory="${mem.id}">Delete</button>
        </div>
      </div>
    </article>
  `;
}

function renderHome() {
  // 1. 3-Card Stat Strip
  document.getElementById('statsGrid').innerHTML = `
    <div class="stat-card-ref">
      <span class="stat-icon-box tint-rose">◫</span>
      <div>
        <p class="stat-label">Memories saved</p>
        <div class="stat-number-row">
          <span class="stat-num">${pad2(state.memories.length)}</span>
          <span class="stat-detail">Little moments, kept safe</span>
        </div>
      </div>
    </div>
    <div class="stat-card-ref">
      <span class="stat-icon-box tint-sage">▤</span>
      <div>
        <p class="stat-label">Your albums</p>
        <div class="stat-number-row">
          <span class="stat-num">${pad2(state.albums.length)}</span>
          <span class="stat-detail">Stories in their own places</span>
        </div>
      </div>
    </div>
    <div class="stat-card-ref">
      <span class="stat-icon-box tint-gold">📅</span>
      <div>
        <p class="stat-label">Special dates</p>
        <div class="stat-number-row">
          <span class="stat-num">${pad2(state.reminders.length)}</span>
          <span class="stat-detail">Lovely days ahead</span>
        </div>
      </div>
    </div>
  `;

  // 2. Featured Spotlight Card (prefers On This Day flashback, else latest unlocked memory)
  const otd = getOnThisDayMemories();
  const unlockedMemories = state.memories.filter((m) => !m.isLocked);
  const spotlight = otd[0] || unlockedMemories[0];
  const spotlightBox = document.getElementById('featuredSpotlightCard');

  if (!spotlight) {
    spotlightBox.innerHTML = `
      <div class="featured-ring"></div>
      <div class="featured-head">
        <div>
          <p class="eyebrow-warm">YOUR PERSONAL ARCHIVE</p>
          <h3 class="featured-title">Start your MemoryBox</h3>
        </div>
        <span class="featured-pill">EMPTY &amp; PRIVATE</span>
      </div>
      <p class="featured-copy-text" style="max-width:520px;">
        Your space starts completely clean. Save your first photo memory, write a private journal entry, or seal a Time Capsule for the future.
      </p>
      <div style="display:flex; flex-wrap:wrap; gap:10px; margin-top:18px; position:relative; z-index:2;">
        <button type="button" class="btn-plum btn-pill" data-open-create-memory>+ Save your first memory</button>
        <button type="button" class="pill-outline-btn" data-load-sample-demo>Load sample demo data</button>
      </div>
      <span class="featured-flower" aria-hidden="true">✿</span>
    `;
  } else {
    const isOtd = otd.length > 0 && otd[0].id === spotlight.id;
    const yearsAgo = getTodayParts().year - Number(spotlight.date.slice(0, 4));
    const pillLabel = isOtd ? `ON THIS DAY · ${yearsAgo} ${yearsAgo === 1 ? 'YR' : 'YRS'} AGO` : 'JUST FOR YOU';
    const spotlightImg = spotlight.photo || (Array.isArray(spotlight.photos) && spotlight.photos[0]) || '';
    const imgHtml = spotlightImg
      ? `<img src="${escapeHtml(spotlightImg)}" alt="${escapeHtml(spotlight.title)}" />`
      : `<div style="height:228px; display:grid; place-items:center; background:var(--sand-quote); font-family:var(--font-display);">✦ ${escapeHtml(spotlight.category)}</div>`;

    spotlightBox.innerHTML = `
      <div class="featured-ring"></div>
      <div class="featured-head">
        <div>
          <p class="eyebrow-warm">${isOtd ? 'AUTOMATIC FLASHBACK' : 'A LITTLE LOOK BACK'}</p>
          <h3 class="featured-title">${isOtd ? 'On This Day' : 'Featured memory'}</h3>
        </div>
        <span class="featured-pill">${escapeHtml(pillLabel)}</span>
      </div>
      <div class="featured-grid">
        <div class="polaroid-frame">
          ${imgHtml}
          <div class="polaroid-caption">
            <span>A moment to keep</span>
            <span style="color:var(--rose-deep);">♡</span>
          </div>
        </div>
        <div>
          <span class="featured-copy-badge">★ ${escapeHtml((spotlight.category || 'YOUR HAPPY PLACE').toUpperCase())}</span>
          <h4 class="featured-copy-title">${escapeHtml(spotlight.title)}</h4>
          <p class="featured-copy-text">${escapeHtml(spotlight.story)}</p>
          <button type="button" class="featured-revisit-btn" data-view-memory="${spotlight.id}">
            Revisit this memory ↗
          </button>
        </div>
      </div>
      <span class="featured-flower" aria-hidden="true">✿</span>
    `;
  }

  // 3. Coming Up Special Dates (max 3)
  const sortedReminders = [...state.reminders]
    .sort((a, b) => getDaysUntilNextOccurrence(a.date) - getDaysUntilNextOccurrence(b.date))
    .slice(0, 3);

  const remContainer = document.getElementById('dashboardRemindersList');
  if (sortedReminders.length === 0) {
    remContainer.innerHTML = `<p class="memory-date-sub">No special dates saved yet.</p>`;
  } else {
    const tints = ['tint-rose', 'tint-sage', 'tint-gold'];
    const icons = { Birthday: '🎂', Anniversary: '♡', 'Special Event': '✦' };
    remContainer.innerHTML = sortedReminders
      .map((r, idx) => {
        const dm = getDayMonthParts(r.date);
        const days = getDaysUntilNextOccurrence(r.date);
        return `
          <div class="date-row">
            <div class="date-badge-sq ${tints[idx % tints.length]}">
              <span class="date-badge-day">${dm.day}</span>
              <span class="date-badge-mon">${dm.month}</span>
            </div>
            <div class="date-row-info">
              <strong>${escapeHtml(r.title)}</strong>
              <span>${formatCountdown(days)}</span>
            </div>
            <span style="color:#B69B8A; font-size:15px;">${icons[r.type] || '✦'}</span>
          </div>
        `;
      })
      .join('');
  }

  // 4. Recently Added (top 4, with optional favorites filter)
  const globalQuery = document.getElementById('globalSearchInput').value.trim().toLowerCase();
  const homeList = state.memories
    .filter((m) => {
      if (homeFavoritesOnly && !m.favorite) return false;
      if (globalQuery) {
        return `${m.title} ${m.category} ${m.story} ${(m.people || []).join(' ')}`.toLowerCase().includes(globalQuery);
      }
      return true;
    })
    .slice(0, 4);

  const homeGrid = document.getElementById('homeRecentGrid');
  if (homeList.length === 0) {
    homeGrid.innerHTML = `<div class="empty-state">No memories match right now. Try adding a new memory!</div>`;
  } else {
    homeGrid.innerHTML = homeList.map((m) => renderMemoryCardHtml(m)).join('');
  }

  // 5. Horizontal Albums Preview (top 3)
  const homeAlbumsGrid = document.getElementById('homeAlbumsGrid');
  const previewAlbums = state.albums.slice(0, 3);
  if (previewAlbums.length === 0) {
    homeAlbumsGrid.innerHTML = `<div class="empty-state">Create your first album to group memories.</div>`;
  } else {
    homeAlbumsGrid.innerHTML = previewAlbums
      .map((alb) => {
        const albMemories = state.memories.filter((m) => m.albumId === alb.id && !m.isLocked);
        const totalCount = state.memories.filter((m) => m.albumId === alb.id).length;
        const coverPhoto = albMemories.find((m) => m.photo)?.photo || '';
        const thumbContent = coverPhoto
          ? `<img src="${escapeHtml(coverPhoto)}" alt="${escapeHtml(alb.name)}" />`
          : `<span>▤</span>`;
        return `
          <button type="button" class="album-mini-card" data-open-album="${alb.id}">
            <div class="album-mini-thumb" style="background:${escapeHtml(alb.color || '#806068')};">
              ${thumbContent}
            </div>
            <div class="album-mini-info">
              <h4>${escapeHtml(alb.name)}</h4>
              <p>${totalCount} ${totalCount === 1 ? 'memory' : 'memories'}</p>
            </div>
            <span style="color:#B4A79A;">›</span>
          </button>
        `;
      })
      .join('');
  }
}

function renderMemoryFilterOptions() {
  const personSelect = document.getElementById('memoryPersonFilter');
  const currentPerson = personSelect.value;
  const peopleSet = new Set();
  state.memories.forEach((m) => (m.people || []).forEach((p) => peopleSet.add(p)));

  personSelect.innerHTML =
    `<option value="all">Everyone</option>` +
    Array.from(peopleSet)
      .sort()
      .map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`)
      .join('');

  if (Array.from(peopleSet).includes(currentPerson)) {
    personSelect.value = currentPerson;
  }

  const albumSelect = document.getElementById('memoryAlbum');
  const prevAlbum = albumSelect.value;
  albumSelect.innerHTML =
    `<option value="">No Album</option>` +
    state.albums.map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.name)}</option>`).join('');
  if (prevAlbum) albumSelect.value = prevAlbum;
}

function renderMemories() {
  const query = (
    document.getElementById('memorySearchInput').value.trim() ||
    document.getElementById('globalSearchInput').value.trim()
  ).toLowerCase();
  const cat = document.getElementById('memoryCategoryFilter').value;
  const person = document.getElementById('memoryPersonFilter').value;
  const exactDate = document.getElementById('memoryDateFilter').value;

  const albumBanner = document.getElementById('activeAlbumBanner');
  if (activeAlbumId) {
    const alb = state.albums.find((a) => a.id === activeAlbumId);
    albumBanner.classList.remove('hidden');
    document.getElementById('activeAlbumName').textContent = alb ? alb.name : 'Album';
  } else {
    albumBanner.classList.add('hidden');
  }

  const filtered = state.memories
    .filter((m) => {
      if (activeAlbumId && m.albumId !== activeAlbumId) return false;
      if (memoriesFavoritesOnly && !m.favorite) return false;
      if (cat !== 'all' && m.category !== cat) return false;
      if (person !== 'all' && !(m.people || []).includes(person)) return false;
      if (exactDate && m.date !== exactDate) return false;
      if (query) {
        const haystack = [m.title, m.story, m.category, m.date, ...(m.people || [])]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const grid = document.getElementById('memoriesGrid');
  if (filtered.length === 0) {
    grid.innerHTML = `<div class="empty-state">No memories match your search or filters.</div>`;
    return;
  }
  grid.innerHTML = filtered.map((m) => renderMemoryCardHtml(m)).join('');
}

function renderOnThisDayView() {
  const today = getTodayParts();
  const otd = getOnThisDayMemories();
  const grid = document.getElementById('onThisDayGrid');
  if (otd.length === 0) {
    grid.innerHTML = `
      <div class="empty-state">
        No memories saved from ${pad2(today.day)}/${pad2(today.month)} in previous years yet.
        Save a memory with today's month &amp; day in a past year to see it appear here automatically!
      </div>
    `;
    return;
  }
  grid.innerHTML = otd
    .map((m) => {
      const yrs = today.year - Number(m.date.slice(0, 4));
      return renderMemoryCardHtml(m, `${yrs} ${yrs === 1 ? 'Year' : 'Years'} Ago`);
    })
    .join('');
}

function renderAlbums() {
  const grid = document.getElementById('albumsGrid');
  if (state.albums.length === 0) {
    grid.innerHTML = `<div class="empty-state">No albums yet. Create one to organize your memories!</div>`;
    return;
  }

  grid.innerHTML = state.albums
    .map((alb) => {
      const count = state.memories.filter((m) => m.albumId === alb.id).length;
      return `
        <article class="album-card">
          <div class="album-cover" style="background: ${escapeHtml(alb.color || '#806068')};">
            <span class="album-count">${count} ${count === 1 ? 'memory' : 'memories'}</span>
            <h3>${escapeHtml(alb.name)}</h3>
          </div>
          <div class="album-info">
            <p class="album-desc">${escapeHtml(alb.description || 'Curated memory collection.')}</p>
            <div style="display:flex; gap:8px;">
              <button type="button" class="pill-outline-btn" style="flex:1; justify-content:center;" data-open-album="${alb.id}">Open album</button>
              <button type="button" class="pill-outline-btn" data-delete-album="${alb.id}">Delete</button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');
}

function renderTimeline() {
  const container = document.getElementById('timelineContainer');
  const pills = document.getElementById('yearJumpPills');

  if (state.memories.length === 0) {
    pills.innerHTML = '';
    container.innerHTML = `<div class="empty-state">Save memories to build your yearly life timeline.</div>`;
    return;
  }

  const byYear = new Map();
  [...state.memories]
    .sort((a, b) => b.date.localeCompare(a.date))
    .forEach((m) => {
      const year = (m.date || 'Unknown').slice(0, 4);
      if (!byYear.has(year)) byYear.set(year, []);
      byYear.get(year).push(m);
    });

  const years = Array.from(byYear.keys()).sort((a, b) => b.localeCompare(a));
  pills.innerHTML = years
    .map((y) => `<button type="button" class="year-pill" data-jump-year="year-${escapeHtml(y)}">${escapeHtml(y)}</button>`)
    .join('');

  container.innerHTML = years
    .map((year) => {
      const itemsHtml = byYear
        .get(year)
        .map((m) => {
          const thumb = m.isLocked
            ? `<div class="timeline-thumb" style="display:grid;place-items:center;">🔒</div>`
            : m.photo
              ? `<img class="timeline-thumb" src="${escapeHtml(m.photo)}" alt="${escapeHtml(m.title)}" />`
              : `<div class="timeline-thumb" style="display:grid;place-items:center;">✦</div>`;
          const excerptText = m.isLocked
            ? `Sealed Time Capsule — opens ${formatReadableDate(m.unlockDate)}`
            : m.story;
          return `
            <div class="timeline-entry" data-view-memory="${m.id}">
              ${thumb}
              <div style="min-width:0; flex:1;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                  <strong style="font-size:12px; color:var(--muted);">${formatReadableDate(m.date)}</strong>
                  <span class="tag-chip">${escapeHtml(m.category)}</span>
                </div>
                <h4 style="font-family:var(--font-display); font-size:18px; margin-top:4px;">${escapeHtml(m.title)}</h4>
                <p class="memory-note-snippet">${escapeHtml(excerptText)}</p>
              </div>
            </div>
          `;
        })
        .join('');

      return `
        <div class="timeline-year-block" id="year-${escapeHtml(year)}">
          <h3 class="timeline-year-heading">${escapeHtml(year)}</h3>
          <div class="timeline-items">${itemsHtml}</div>
        </div>
      `;
    })
    .join('');
}

function renderCapsules() {
  const grid = document.getElementById('capsulesGrid');
  const capsules = state.memories
    .filter((m) => Boolean(m.unlockDate))
    .sort((a, b) => {
      if (a.isLocked !== b.isLocked) return a.isLocked ? -1 : 1;
      return (a.unlockDate || '').localeCompare(b.unlockDate || '');
    });

  if (capsules.length === 0) {
    grid.innerHTML = `
      <div class="empty-state">
        No Time Capsules yet. Click <strong>+ Seal time capsule</strong> to lock a letter until a future date!
      </div>
    `;
    return;
  }
  grid.innerHTML = capsules.map((m) => renderMemoryCardHtml(m)).join('');
}

function renderDiary() {
  const lockScreen = document.getElementById('journalLockScreen');
  const list = document.getElementById('diaryList');
  const searchInput = document.getElementById('diarySearchInput');
  const writeBtn = document.getElementById('newDiaryBtn');
  const setupPinBtn = document.getElementById('setupJournalPinBtn');
  const managePinBtn = document.getElementById('manageJournalPinBtn');
  const lockNowBtn = document.getElementById('lockJournalNowBtn');

  setupPinBtn.classList.toggle('hidden', state.hasJournalPin);
  managePinBtn.classList.toggle('hidden', !state.hasJournalPin || state.journalLocked);
  lockNowBtn.classList.toggle('hidden', !state.hasJournalPin || state.journalLocked);

  if (state.journalLocked) {
    searchInput.classList.add('hidden');
    writeBtn.classList.add('hidden');
    lockScreen.classList.remove('hidden');
    list.classList.add('hidden');
    const countText = state.diaryCount > 0
      ? ` (${state.diaryCount} ${state.diaryCount === 1 ? 'entry' : 'entries'} protected)`
      : '';
    document.getElementById('journalLockedCountNote').textContent =
      `Enter your 4–6 digit PIN to read or write journal entries${countText}.`;
    return;
  }

  searchInput.classList.remove('hidden');
  writeBtn.classList.remove('hidden');
  lockScreen.classList.add('hidden');
  list.classList.remove('hidden');

  const query = searchInput.value.trim().toLowerCase();
  const entries = [...state.diary]
    .filter((d) => {
      if (!query) return true;
      return `${d.title} ${d.content} ${d.mood} ${d.date}`.toLowerCase().includes(query);
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  if (entries.length === 0) {
    list.innerHTML = `<div class="empty-state">No journal entries found.</div>`;
    return;
  }

  list.innerHTML = entries
    .map((d) => {
      const photos = Array.isArray(d.photos) ? d.photos : [];
      const photosHtml = photos.length > 0
        ? `<div class="diary-photos-grid">${photos.map((src, i) => `<img src="${escapeHtml(src)}" alt="Journal photo ${i + 1}" loading="lazy" />`).join('')}</div>`
        : '';
      return `
      <article class="diary-card private-sensitive">
        <div class="diary-head">
          <div style="display:flex; gap:8px; align-items:center;">
            <strong style="font-size:12px; color:var(--muted);">${formatReadableDate(d.date)}</strong>
            <span class="tag-chip">${escapeHtml(d.mood)}</span>
          </div>
          <button type="button" class="mini-link danger" data-delete-diary="${d.id}">Delete</button>
        </div>
        <h3 class="diary-title">${escapeHtml(d.title)}</h3>
        <p class="diary-text">${escapeHtml(d.content)}</p>
        ${photosHtml}
      </article>
    `;
    })
    .join('');
}

function renderReminders() {
  const sorted = [...state.reminders].sort(
    (a, b) => getDaysUntilNextOccurrence(a.date) - getDaysUntilNextOccurrence(b.date)
  );
  const grid = document.getElementById('remindersGrid');
  if (sorted.length === 0) {
    grid.innerHTML = `<div class="empty-state">No special dates added yet.</div>`;
    return;
  }

  grid.innerHTML = sorted
    .map((r) => {
      const days = getDaysUntilNextOccurrence(r.date);
      return `
        <article class="reminder-card" style="display:flex; flex-direction:column;">
          <span class="countdown-badge ${days <= 7 ? 'soon' : ''}">${formatCountdown(days)}</span>
          <h3 style="font-family:var(--font-display); font-size:20px;">${escapeHtml(r.title)}</h3>
          <p class="memory-date-sub" style="margin-bottom:8px;">${escapeHtml(r.type)} · ${formatReadableDate(r.date)}</p>
          <p class="diary-text" style="margin-bottom:12px;">${escapeHtml(r.note || 'No gift notes added.')}</p>
          <div style="margin-top:auto;">
            <button type="button" class="mini-link danger" data-delete-reminder="${r.id}">Remove</button>
          </div>
        </article>
      `;
    })
    .join('');
}

function renderDocuments() {
  const filterType = document.getElementById('docTypeFilter').value;
  const docs = state.documents.filter((d) => filterType === 'all' || d.type === filterType);
  const grid = document.getElementById('documentsGrid');

  if (docs.length === 0) {
    grid.innerHTML = `<div class="empty-state">No stored documents in this category.</div>`;
    return;
  }

  grid.innerHTML = docs
    .map((d) => {
      const downloadBtn = d.fileData
        ? `<a class="pill-outline-btn" href="${d.fileData}" download="${escapeHtml(d.fileName || 'document')}">Download</a>`
        : '';
      return `
        <article class="doc-card private-sensitive" style="display:flex; flex-direction:column; gap:8px;">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span class="tag-chip">${escapeHtml(d.type)}</span>
            <span class="memory-date-sub">${d.date ? formatReadableDate(d.date) : 'No expiry'}</span>
          </div>
          <h3 style="font-family:var(--font-display); font-size:19px;">${escapeHtml(d.title)}</h3>
          ${d.ref ? `<p style="font-size:12px;"><strong>Ref:</strong> ${escapeHtml(d.ref)}</p>` : ''}
          <p class="diary-text">${escapeHtml(d.note || 'No extra notes.')}</p>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-top:auto; padding-top:8px;">
            ${downloadBtn}
            <button type="button" class="mini-link danger" data-delete-doc="${d.id}">Delete</button>
          </div>
        </article>
      `;
    })
    .join('');
}

// ---------- Form & Upload Helpers ----------

function readFileAsDataUrl(file, maxBytes = 1500000) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve('');
    if (file.size > maxBytes) {
      return reject(new Error('File is larger than 1.5 MB. Please choose a smaller file.'));
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

function setModalPhotoPreview(src, fileName = '') {
  const preview = document.getElementById('memoryPhotoPreview');
  const placeholder = document.getElementById('memoryPhotoPlaceholder');
  const nameEl = document.getElementById('memoryFileName');
  if (src) {
    preview.src = src;
    preview.classList.remove('hidden');
    placeholder.classList.add('hidden');
  } else {
    preview.src = '';
    preview.classList.add('hidden');
    placeholder.classList.remove('hidden');
  }
  if (fileName) {
    nameEl.textContent = fileName;
    nameEl.classList.remove('hidden');
  } else {
    nameEl.textContent = '';
    nameEl.classList.add('hidden');
  }
}

function compressImageAsDataUrl(file, maxDim = 1200) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve('');
    if (!file.type.startsWith('image/')) {
      return reject(new Error('Please select an image file (JPG, PNG, or WEBP).'));
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => resolve(String(reader.result || ''));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function renderAttachmentGrid({ photos, gridId, hintId, removeAttr, maxCount, defaultHint }) {
  const grid = document.getElementById(gridId);
  const hint = document.getElementById(hintId);
  if (photos.length === 0) {
    grid.innerHTML = '';
    grid.classList.add('hidden');
    hint.textContent = defaultHint;
    return;
  }
  hint.textContent = `${photos.length} / ${maxCount} photo(s) attached`;
  grid.classList.remove('hidden');
  grid.innerHTML = photos
    .map(
      (src, idx) => `
      <div class="note-photo-item">
        <img src="${escapeHtml(src)}" alt="Attached photo ${idx + 1}" />
        <button type="button" class="note-photo-remove" ${removeAttr}="${idx}" aria-label="Remove photo">×</button>
      </div>
    `
    )
    .join('');
}

function renderNotePhotosPreview() {
  renderAttachmentGrid({
    photos: pendingNotePhotos,
    gridId: 'notePhotosPreviewGrid',
    hintId: 'notePhotosCountHint',
    removeAttr: 'data-remove-note-photo',
    maxCount: 8,
    defaultHint: 'Up to 8 photos (sealed with Time Capsule if locked)'
  });
}

function renderDiaryPhotosPreview() {
  renderAttachmentGrid({
    photos: pendingDiaryPhotos,
    gridId: 'diaryPhotosPreviewGrid',
    hintId: 'diaryPhotosCountHint',
    removeAttr: 'data-remove-diary-photo',
    maxCount: 6,
    defaultHint: 'Up to 6 photos'
  });
}

async function appendCompressedImages(files, targetArray, maxCount, renderFn) {
  if (!files || files.length === 0) return;
  const remaining = maxCount - targetArray.length;
  if (remaining <= 0) {
    return showToast(`Maximum ${maxCount} photos allowed.`);
  }
  for (const file of files.slice(0, remaining)) {
    try {
      const compressed = await compressImageAsDataUrl(file);
      if (compressed) targetArray.push(compressed);
    } catch (err) {
      showToast(err.message);
    }
  }
  renderFn();
}

function openJournalPinModal() {
  document.getElementById('journalPinForm').reset();
  const errBox = document.getElementById('journalPinError');
  errBox.textContent = '';
  errBox.classList.add('hidden');

  const currentWrap = document.getElementById('currentJournalPinWrap');
  const currentInput = document.getElementById('currentJournalPinInput');
  const removeBtn = document.getElementById('removeJournalPinBtn');

  if (state.hasJournalPin) {
    document.getElementById('journalPinModalTitle').textContent = 'Manage Journal PIN';
    document.getElementById('journalPinModalSub').textContent = 'Change your 4–6 digit PIN or remove the journal lock.';
    currentWrap.classList.remove('hidden');
    currentInput.required = true;
    removeBtn.classList.remove('hidden');
  } else {
    document.getElementById('journalPinModalTitle').textContent = 'Set Journal PIN';
    document.getElementById('journalPinModalSub').textContent = 'Choose a 4–6 digit PIN to lock My Journal.';
    currentWrap.classList.add('hidden');
    currentInput.required = false;
    removeBtn.classList.add('hidden');
  }
  openModal('journalPinModal');
}

function openCreateMemoryModal(defaultCapsuleMode = false) {
  document.getElementById('memoryForm').reset();
  document.getElementById('memoryEditId').value = '';
  document.getElementById('memoryDate').value = getTodayParts().iso;
  setModalPhotoPreview('');
  pendingNotePhotos = [];
  renderNotePhotosPreview();
  if (defaultCapsuleMode) {
    const nextMonth = new Date();
    nextMonth.setDate(nextMonth.getDate() + 30);
    document.getElementById('memoryUnlockDate').value =
      `${nextMonth.getFullYear()}-${pad2(nextMonth.getMonth() + 1)}-${pad2(nextMonth.getDate())}`;
    document.getElementById('memoryModalTitle').textContent = 'Seal a time capsule';
  } else {
    document.getElementById('memoryUnlockDate').value = '';
    document.getElementById('memoryModalTitle').textContent = 'Add a memory';
  }
  renderMemoryFilterOptions();
  openModal('memoryModal');
}

function openEditMemoryModal(memoryId) {
  const mem = state.memories.find((m) => m.id === memoryId);
  if (!mem) return;
  if (mem.isLocked) {
    return showToast(`Sealed until ${formatReadableDate(mem.unlockDate)}.`);
  }
  renderMemoryFilterOptions();
  document.getElementById('memoryEditId').value = mem.id;
  document.getElementById('memoryTitle').value = mem.title;
  document.getElementById('memoryDate').value = mem.date;
  document.getElementById('memoryCategory').value = mem.category || 'Little moments';
  document.getElementById('memoryAlbum').value = mem.albumId || '';
  document.getElementById('memoryPeople').value = (mem.people || []).join(', ');
  document.getElementById('memoryUnlockDate').value = mem.unlockDate || '';
  document.getElementById('memoryPhotoUrl').value = mem.photo && mem.photo.startsWith('http') ? mem.photo : '';
  document.getElementById('memoryPhotoFile').value = '';
  setModalPhotoPreview(mem.photo || '');
  pendingNotePhotos = Array.isArray(mem.photos) ? [...mem.photos] : [];
  renderNotePhotosPreview();
  document.getElementById('memoryStory').value = mem.story;
  document.getElementById('memoryModalTitle').textContent = 'Edit memory';
  openModal('memoryModal');
}

function openMemoryDetail(memoryId) {
  const mem = state.memories.find((m) => m.id === memoryId);
  if (!mem) return;
  const album = state.albums.find((a) => a.id === mem.albumId);
  document.getElementById('detailCategoryLabel').textContent = (mem.category || 'MEMORY').toUpperCase();
  document.getElementById('detailTitle').textContent = mem.title;

  if (mem.isLocked) {
    const sealedCount = Number(mem.totalPhotosCount || 0);
    const sealedLabel = sealedCount > 0 ? `and ${sealedCount} attached photo(s) ` : '';
    document.getElementById('memoryDetailBody').innerHTML = `
      <div class="capsule-seal-cover" style="border-radius:18px; margin-bottom:16px;">
        <span style="font-size:28px;">🔒</span>
        <strong>This Time Capsule is Sealed</strong>
        <span class="capsule-countdown-pill">Unlocks in ${mem.daysUntilUnlock} days (${formatReadableDate(mem.unlockDate)})</span>
      </div>
      <p style="font-size:13px; color:var(--muted);">
        Your letter ${sealedLabel}is safely locked in MongoDB until <strong>${formatReadableDate(mem.unlockDate)}</strong>.
      </p>
    `;
    return openModal('memoryDetailModal');
  }

  const notePhotos = Array.isArray(mem.photos) ? mem.photos : [];
  const noteGalleryHtml = notePhotos.length > 0
    ? `
      <div class="detail-photos-section">
        <p class="detail-photos-label">Photos attached to this moment (${notePhotos.length})</p>
        <div class="detail-photos-grid">
          ${notePhotos.map((src, i) => `<img src="${escapeHtml(src)}" alt="${escapeHtml(mem.title)} photo ${i + 1}" />`).join('')}
        </div>
      </div>
    `
    : '';

  document.getElementById('memoryDetailBody').innerHTML = `
    ${mem.photo ? `<img src="${escapeHtml(mem.photo)}" alt="${escapeHtml(mem.title)}" />` : ''}
    <p class="memory-date-sub" style="font-size:12px; margin-bottom:10px;">${formatReadableDate(mem.date)}</p>
    <p style="white-space:pre-line; font-size:14px; line-height:1.65; margin-bottom:16px;">${escapeHtml(mem.story)}</p>
    ${noteGalleryHtml}
    <div style="display:flex; flex-wrap:wrap; gap:8px;">
      ${album ? `<span class="tag-chip">Album: ${escapeHtml(album.name)}</span>` : ''}
      ${(mem.people || []).map((p) => `<span class="tag-chip">👤 ${escapeHtml(p)}</span>`).join('')}
    </div>
  `;
  openModal('memoryDetailModal');
}

// ---------- Event Listeners ----------

function setupAuthEvents() {
  const loginTab = document.getElementById('showLoginTab');
  const signupTab = document.getElementById('showSignupTab');
  const loginForm = document.getElementById('loginForm');
  const signupForm = document.getElementById('signupForm');
  const forgotForm = document.getElementById('forgotPasswordForm');
  const forgotStep2 = document.getElementById('forgotStep2');
  const forgotSubmitBtn = document.getElementById('forgotSubmitBtn');
  let forgotQuestionLoaded = false;

  function showLoginMode() {
    loginTab.classList.add('active');
    signupTab.classList.remove('active');
    loginForm.classList.remove('hidden');
    signupForm.classList.add('hidden');
    forgotForm.classList.add('hidden');
    showAuthError('');
  }

  loginTab.addEventListener('click', showLoginMode);

  signupTab.addEventListener('click', () => {
    signupTab.classList.add('active');
    loginTab.classList.remove('active');
    signupForm.classList.remove('hidden');
    loginForm.classList.add('hidden');
    forgotForm.classList.add('hidden');
    showAuthError('');
  });

  document.getElementById('openForgotPasswordBtn').addEventListener('click', () => {
    forgotForm.reset();
    forgotQuestionLoaded = false;
    forgotStep2.classList.add('hidden');
    document.getElementById('forgotAnswerInput').required = false;
    document.getElementById('forgotNewPasswordInput').required = false;
    forgotSubmitBtn.textContent = 'Find My Security Question';
    document.getElementById('forgotEmailInput').value = document.getElementById('loginEmail').value.trim();
    loginForm.classList.add('hidden');
    signupForm.classList.add('hidden');
    forgotForm.classList.remove('hidden');
    showAuthError('');
  });

  document.getElementById('backToLoginBtn').addEventListener('click', showLoginMode);

  forgotForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showAuthError('');
    const email = document.getElementById('forgotEmailInput').value.trim();

    if (!forgotQuestionLoaded) {
      try {
        const { question } = await apiRequest('/api/auth/forgot-password/question', {
          method: 'POST',
          body: { email }
        });
        forgotQuestionLoaded = true;
        document.getElementById('forgotQuestionText').textContent = question;
        forgotStep2.classList.remove('hidden');
        document.getElementById('forgotAnswerInput').required = true;
        document.getElementById('forgotNewPasswordInput').required = true;
        forgotSubmitBtn.textContent = 'Reset Password & Sign In';
      } catch (err) {
        showAuthError(err.message);
      }
      return;
    }

    const answer = document.getElementById('forgotAnswerInput').value.trim();
    const newPassword = document.getElementById('forgotNewPasswordInput').value;
    try {
      const { user } = await apiRequest('/api/auth/forgot-password/reset', {
        method: 'POST',
        body: { email, answer, newPassword }
      });
      showAppForUser(user);
      await loadArchiveFromServer();
      showToast('Password updated! Welcome back.');
    } catch (err) {
      showAuthError(err.message);
    }
  });

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showAuthError('');
    const email = document.getElementById('loginEmail').value.trim();
    const password = document.getElementById('loginPassword').value;
    try {
      const { user } = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: { email, password }
      });
      const me = await apiRequest('/api/auth/me');
      showAppForUser(me.user || user);
      await loadArchiveFromServer();
      showToast(`Welcome back, ${user.name}!`);
    } catch (err) {
      showAuthError(err.message);
    }
  });

  signupForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showAuthError('');
    const name = document.getElementById('signupName').value.trim();
    const email = document.getElementById('signupEmail').value.trim();
    const password = document.getElementById('signupPassword').value;
    const recoveryQuestion = document.getElementById('signupRecoveryQuestion').value;
    const recoveryAnswer = document.getElementById('signupRecoveryAnswer').value.trim();
    try {
      const { user } = await apiRequest('/api/auth/signup', {
        method: 'POST',
        body: { name, email, password, recoveryQuestion, recoveryAnswer }
      });
      showAppForUser(user);
      await loadArchiveFromServer();
      showToast('Account created! Your private MemoryBox is ready.');
    } catch (err) {
      showAuthError(err.message);
    }
  });

  document.getElementById('logoutBtn').addEventListener('click', async () => {
    await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
    activeAlbumId = null;
    showAuthGate();
  });
}

function setupEvents() {
  setupAuthEvents();

  // Navigation
  document.querySelectorAll('.nav-link[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });
  document.querySelectorAll('[data-jump-view]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.jumpView));
  });

  // Mobile menu
  document.getElementById('mobileMenuBtn').addEventListener('click', () => {
    document.getElementById('sidebar').classList.add('open');
    document.getElementById('sidebarBackdrop').classList.remove('hidden');
  });
  document.getElementById('mobileCloseBtn').addEventListener('click', closeMobileSidebar);
  document.getElementById('sidebarBackdrop').addEventListener('click', closeMobileSidebar);

  // Topbar actions
  document.getElementById('topbarBellBtn').addEventListener('click', () => {
    const soon = state.reminders.filter((r) => getDaysUntilNextOccurrence(r.date) <= 30).length;
    if (soon > 0) {
      switchView('reminders');
    } else {
      showToast("You're all caught up!");
    }
  });
  document.getElementById('topbarAvatarBtn').addEventListener('click', () => switchView('settings'));

  document.getElementById('globalSearchInput').addEventListener('input', () => {
    if (activeView === 'dashboard') {
      renderHome();
    } else {
      renderMemories();
    }
  });

  // Home & My Memories favorite toggles
  document.getElementById('homeFavFilterBtn').addEventListener('click', (e) => {
    homeFavoritesOnly = !homeFavoritesOnly;
    e.currentTarget.classList.toggle('active', homeFavoritesOnly);
    e.currentTarget.textContent = homeFavoritesOnly ? '♥ Favourites' : '♡ Favourites';
    renderHome();
  });

  document.getElementById('toggleFavOnlyBtn').addEventListener('click', (e) => {
    memoriesFavoritesOnly = !memoriesFavoritesOnly;
    e.currentTarget.classList.toggle('active', memoriesFavoritesOnly);
    e.currentTarget.textContent = memoriesFavoritesOnly ? '♥ Favourites' : '♡ Favourites';
    renderMemories();
  });

  // Close modal buttons & backdrop click
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });
  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('mousedown', (e) => {
      if (e.target === backdrop) closeModal(backdrop.id);
    });
  });

  // Support browser / phone Back & Forward buttons cleanly
  window.addEventListener('popstate', (e) => {
    document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach((el) => {
      el.classList.add('hidden');
    });
    if (!currentUser) return;
    const nextView = (e.state && e.state.view) || window.location.hash.replace(/^#/, '') || 'dashboard';
    if (nextView !== activeView) {
      switchView(nextView, { pushHistory: false });
    }
  });

  // Settings toggles
  const darkToggle = document.getElementById('darkModeToggle');
  if (localStorage.getItem('memorybox_theme') === 'dark') {
    document.body.classList.add('dark-theme');
    darkToggle.checked = true;
  }
  darkToggle.addEventListener('change', (e) => {
    const isDark = e.target.checked;
    document.body.classList.toggle('dark-theme', isDark);
    localStorage.setItem('memorybox_theme', isDark ? 'dark' : 'light');
  });

  document.getElementById('privacyBlurToggle').addEventListener('change', (e) => {
    document.body.classList.toggle('privacy-blur', e.target.checked);
  });

  document.getElementById('resetDemoBtn').addEventListener('click', async () => {
    try {
      await apiRequest('/api/archive/seed', { method: 'POST' });
      activeAlbumId = null;
      await loadArchiveFromServer();
      showToast('Sample archive restored in MongoDB!');
    } catch (err) {
      showToast(err.message);
    }
  });

  // Open creation modals
  document.getElementById('quickMemoryBtn').addEventListener('click', () => openCreateMemoryModal(false));
  document.getElementById('memoriesAddBtn').addEventListener('click', () => openCreateMemoryModal(false));
  document.getElementById('newCapsuleBtn').addEventListener('click', () => openCreateMemoryModal(true));

  document.getElementById('newDiaryBtn').addEventListener('click', () => {
    document.getElementById('diaryForm').reset();
    document.getElementById('diaryDate').value = getTodayParts().iso;
    pendingDiaryPhotos = [];
    renderDiaryPhotosPreview();
    openModal('diaryModal');
  });

  // Journal Lock & PIN Controls
  document.getElementById('setupJournalPinBtn').addEventListener('click', openJournalPinModal);
  document.getElementById('manageJournalPinBtn').addEventListener('click', openJournalPinModal);
  document.getElementById('settingsJournalPinBtn').addEventListener('click', openJournalPinModal);

  document.getElementById('lockJournalNowBtn').addEventListener('click', async () => {
    try {
      await apiRequest('/api/auth/journal-lock', { method: 'POST' });
      await loadArchiveFromServer();
      showToast('Journal locked.');
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('journalUnlockForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('journalUnlockError');
    errBox.textContent = '';
    errBox.classList.add('hidden');
    const pin = document.getElementById('journalUnlockPinInput').value.trim();
    try {
      await apiRequest('/api/auth/journal-unlock', { method: 'POST', body: { pin } });
      document.getElementById('journalUnlockPinInput').value = '';
      await loadArchiveFromServer();
      showToast('Journal unlocked.');
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    }
  });

  document.getElementById('journalPinForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('journalPinError');
    errBox.textContent = '';
    errBox.classList.add('hidden');

    const currentPin = document.getElementById('currentJournalPinInput').value.trim();
    const pin = document.getElementById('newJournalPinInput').value.trim();
    const confirmPin = document.getElementById('confirmJournalPinInput').value.trim();
    if (pin !== confirmPin) {
      errBox.textContent = 'New PIN and confirmation PIN do not match.';
      return errBox.classList.remove('hidden');
    }
    try {
      await apiRequest('/api/auth/journal-pin', {
        method: 'POST',
        body: { pin, currentPin }
      });
      closeModal('journalPinModal');
      await loadArchiveFromServer();
      showToast('Journal PIN saved.');
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    }
  });

  document.getElementById('removeJournalPinBtn').addEventListener('click', async () => {
    const errBox = document.getElementById('journalPinError');
    errBox.textContent = '';
    errBox.classList.add('hidden');
    const currentPin = document.getElementById('currentJournalPinInput').value.trim();
    if (!currentPin) {
      errBox.textContent = 'Enter your current PIN to remove the lock.';
      return errBox.classList.remove('hidden');
    }
    try {
      await apiRequest('/api/auth/journal-pin', {
        method: 'DELETE',
        body: { currentPin }
      });
      closeModal('journalPinModal');
      await loadArchiveFromServer();
      showToast('Journal PIN lock removed.');
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    }
  });

  // Account Recovery Question in Settings
  document.getElementById('manageRecoveryBtn').addEventListener('click', () => {
    document.getElementById('recoveryForm').reset();
    const errBox = document.getElementById('recoveryFormError');
    errBox.textContent = '';
    errBox.classList.add('hidden');
    if (currentUser?.recoveryQuestion) {
      document.getElementById('recoveryQuestionSelect').value = currentUser.recoveryQuestion;
    }
    openModal('recoveryModal');
  });

  document.getElementById('recoveryForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('recoveryFormError');
    errBox.textContent = '';
    errBox.classList.add('hidden');
    try {
      const data = await apiRequest('/api/auth/recovery-question', {
        method: 'POST',
        body: {
          question: document.getElementById('recoveryQuestionSelect').value,
          answer: document.getElementById('recoveryAnswerInput').value.trim(),
          currentPassword: document.getElementById('recoveryPasswordInput').value
        }
      });
      if (currentUser) {
        currentUser.hasRecoveryQuestion = data.hasRecoveryQuestion;
        currentUser.recoveryQuestion = data.recoveryQuestion;
      }
      closeModal('recoveryModal');
      renderAll();
      showToast('Security question saved!');
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    }
  });

  // Forgot Journal PIN reset via account password
  document.getElementById('openResetJournalPinBtn').addEventListener('click', () => {
    document.getElementById('resetJournalPinForm').reset();
    const errBox = document.getElementById('resetJournalPinError');
    errBox.textContent = '';
    errBox.classList.add('hidden');
    openModal('resetJournalPinModal');
  });

  document.getElementById('resetJournalPinForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('resetJournalPinError');
    errBox.textContent = '';
    errBox.classList.add('hidden');
    try {
      await apiRequest('/api/auth/journal-pin/reset', {
        method: 'POST',
        body: {
          accountPassword: document.getElementById('resetPinAccountPassword').value,
          newPin: document.getElementById('resetPinNewInput').value.trim()
        }
      });
      closeModal('resetJournalPinModal');
      await loadArchiveFromServer();
      showToast('Journal PIN reset successfully!');
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    }
  });
  document.getElementById('newAlbumBtn').addEventListener('click', () => {
    document.getElementById('albumForm').reset();
    openModal('albumModal');
  });
  document.getElementById('newReminderBtn').addEventListener('click', () => {
    document.getElementById('reminderForm').reset();
    openModal('reminderModal');
  });
  document.getElementById('newDocBtn').addEventListener('click', () => {
    document.getElementById('docForm').reset();
    openModal('docModal');
  });

  // Reference Photo Dropzone
  document.getElementById('memoryPhotoTrigger').addEventListener('click', () => {
    document.getElementById('memoryPhotoFile').click();
  });
  document.getElementById('memoryPhotoFile').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setModalPhotoPreview(dataUrl, file.name);
    } catch (err) {
      showToast(err.message);
      e.target.value = '';
    }
  });
  document.getElementById('memoryPhotoUrl').addEventListener('input', (e) => {
    const val = e.target.value.trim();
    if (val) setModalPhotoPreview(val);
  });

  // Multiple photos inside "A note about this moment *"
  document.getElementById('notePhotosTrigger').addEventListener('click', () => {
    document.getElementById('notePhotosFiles').click();
  });
  document.getElementById('notePhotosFiles').addEventListener('change', async (e) => {
    await appendCompressedImages(Array.from(e.target.files || []), pendingNotePhotos, 8, renderNotePhotosPreview);
    e.target.value = '';
  });

  // Multiple photos inside Journal Entry modal
  document.getElementById('diaryPhotosTrigger').addEventListener('click', () => {
    document.getElementById('diaryPhotosFiles').click();
  });
  document.getElementById('diaryPhotosFiles').addEventListener('change', async (e) => {
    await appendCompressedImages(Array.from(e.target.files || []), pendingDiaryPhotos, 6, renderDiaryPhotosPreview);
    e.target.value = '';
  });

  // Memory submit
  document.getElementById('memoryForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const editId = document.getElementById('memoryEditId').value;
    const existing = state.memories.find((m) => m.id === editId);
    const fileInput = document.getElementById('memoryPhotoFile');
    const urlInput = document.getElementById('memoryPhotoUrl').value.trim();

    let photo = existing ? existing.photo : '';
    if (fileInput.files && fileInput.files[0]) {
      try {
        photo = await compressImageAsDataUrl(fileInput.files[0]);
      } catch (err) {
        return showToast(err.message);
      }
    } else if (urlInput) {
      photo = urlInput;
    }

    const people = document
      .getElementById('memoryPeople')
      .value.split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const payload = {
      title: document.getElementById('memoryTitle').value.trim(),
      date: document.getElementById('memoryDate').value,
      category: document.getElementById('memoryCategory').value,
      albumId: document.getElementById('memoryAlbum').value,
      people,
      unlockDate: document.getElementById('memoryUnlockDate').value,
      photo,
      photos: pendingNotePhotos,
      story: document.getElementById('memoryStory').value.trim(),
      favorite: existing ? Boolean(existing.favorite) : false
    };

    try {
      if (editId && existing) {
        const { memory } = await apiRequest(`/api/memories/${editId}`, {
          method: 'PUT',
          body: payload
        });
        state.memories = state.memories.map((m) => (m.id === editId ? memory : m));
        showToast('Your memory has been updated.');
      } else {
        const { memory } = await apiRequest('/api/memories', {
          method: 'POST',
          body: payload
        });
        state.memories.unshift(memory);
        showToast('Your memory has been saved.');
      }
      closeModal('memoryModal');
      renderAll();
    } catch (err) {
      showToast(err.message);
    }
  });

  // Album submit
  document.getElementById('albumForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const { album } = await apiRequest('/api/albums', {
        method: 'POST',
        body: {
          name: document.getElementById('albumName').value.trim(),
          description: document.getElementById('albumDescription').value.trim(),
          color: document.getElementById('albumColor').value
        }
      });
      state.albums.push(album);
      closeModal('albumModal');
      renderAll();
      showToast('Album created.');
    } catch (err) {
      showToast(err.message);
    }
  });

  // Diary submit
  document.getElementById('diaryForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const { entry } = await apiRequest('/api/diary', {
        method: 'POST',
        body: {
          date: document.getElementById('diaryDate').value,
          mood: document.getElementById('diaryMood').value,
          title: document.getElementById('diaryTitle').value.trim(),
          content: document.getElementById('diaryContent').value.trim(),
          photos: pendingDiaryPhotos
        }
      });
      state.diary.unshift(entry);
      pendingDiaryPhotos = [];
      closeModal('diaryModal');
      renderAll();
      showToast('Journal entry saved.');
    } catch (err) {
      showToast(err.message);
    }
  });

  // Reminder submit
  document.getElementById('reminderForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const { reminder } = await apiRequest('/api/reminders', {
        method: 'POST',
        body: {
          title: document.getElementById('reminderTitle').value.trim(),
          type: document.getElementById('reminderType').value,
          date: document.getElementById('reminderDate').value,
          note: document.getElementById('reminderNote').value.trim()
        }
      });
      state.reminders.push(reminder);
      closeModal('reminderModal');
      renderAll();
      showToast('Special date saved.');
    } catch (err) {
      showToast(err.message);
    }
  });

  // Document submit
  document.getElementById('docForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fileInput = document.getElementById('docFile');
    let fileData = '';
    let fileName = '';
    if (fileInput.files && fileInput.files[0]) {
      try {
        fileData = await readFileAsDataUrl(fileInput.files[0]);
        fileName = fileInput.files[0].name;
      } catch (err) {
        return showToast(err.message);
      }
    }

    try {
      const { document: docItem } = await apiRequest('/api/documents', {
        method: 'POST',
        body: {
          title: document.getElementById('docTitle').value.trim(),
          type: document.getElementById('docType').value,
          date: document.getElementById('docDate').value,
          ref: document.getElementById('docRef').value.trim(),
          note: document.getElementById('docNote').value.trim(),
          fileData,
          fileName
        }
      });
      state.documents.unshift(docItem);
      closeModal('docModal');
      renderAll();
      showToast('Document stored safely.');
    } catch (err) {
      showToast(err.message);
    }
  });

  // Filters
  ['memorySearchInput', 'memoryCategoryFilter', 'memoryPersonFilter', 'memoryDateFilter'].forEach((id) => {
    document.getElementById(id).addEventListener('input', renderMemories);
    document.getElementById(id).addEventListener('change', renderMemories);
  });

  document.getElementById('clearMemoryFiltersBtn').addEventListener('click', () => {
    document.getElementById('memorySearchInput').value = '';
    document.getElementById('memoryCategoryFilter').value = 'all';
    document.getElementById('memoryPersonFilter').value = 'all';
    document.getElementById('memoryDateFilter').value = '';
    document.getElementById('globalSearchInput').value = '';
    memoriesFavoritesOnly = false;
    const favBtn = document.getElementById('toggleFavOnlyBtn');
    favBtn.classList.remove('active');
    favBtn.textContent = '♡ Favourites';
    activeAlbumId = null;
    renderMemories();
  });

  document.getElementById('clearAlbumFilterBtn').addEventListener('click', () => {
    activeAlbumId = null;
    renderMemories();
  });

  document.getElementById('diarySearchInput').addEventListener('input', renderDiary);
  document.getElementById('docTypeFilter').addEventListener('change', renderDocuments);

  // Delegated card actions
  document.addEventListener('click', async (e) => {
    if (e.target.closest('[data-open-create-memory]')) {
      return openCreateMemoryModal(false);
    }

    if (e.target.closest('[data-load-sample-demo]')) {
      try {
        await apiRequest('/api/archive/seed', { method: 'POST' });
        activeAlbumId = null;
        await loadArchiveFromServer();
        showToast('Sample demo archive loaded!');
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    const removeNotePhotoBtn = e.target.closest('[data-remove-note-photo]');
    if (removeNotePhotoBtn) {
      const idx = Number(removeNotePhotoBtn.dataset.removeNotePhoto);
      pendingNotePhotos = pendingNotePhotos.filter((_, i) => i !== idx);
      renderNotePhotosPreview();
      return;
    }

    const removeDiaryPhotoBtn = e.target.closest('[data-remove-diary-photo]');
    if (removeDiaryPhotoBtn) {
      const idx = Number(removeDiaryPhotoBtn.dataset.removeDiaryPhoto);
      pendingDiaryPhotos = pendingDiaryPhotos.filter((_, i) => i !== idx);
      renderDiaryPhotosPreview();
      return;
    }

    const viewBtn = e.target.closest('[data-view-memory]');
    if (viewBtn) return openMemoryDetail(viewBtn.dataset.viewMemory);

    const editBtn = e.target.closest('[data-edit-memory]');
    if (editBtn) return openEditMemoryModal(editBtn.dataset.editMemory);

    const favBtn = e.target.closest('[data-fav-memory]');
    if (favBtn) {
      const memId = favBtn.dataset.favMemory;
      try {
        const { memory } = await apiRequest(`/api/memories/${memId}/favorite`, { method: 'PATCH' });
        state.memories = state.memories.map((m) => (m.id === memId ? memory : m));
        renderAll();
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    const delMemBtn = e.target.closest('[data-delete-memory]');
    if (delMemBtn) {
      try {
        await apiRequest(`/api/memories/${delMemBtn.dataset.deleteMemory}`, { method: 'DELETE' });
        state.memories = state.memories.filter((m) => m.id !== delMemBtn.dataset.deleteMemory);
        renderAll();
        showToast('Memory removed.');
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    const openAlbBtn = e.target.closest('[data-open-album]');
    if (openAlbBtn) {
      activeAlbumId = openAlbBtn.dataset.openAlbum;
      switchView('memories');
      return;
    }

    const delAlbBtn = e.target.closest('[data-delete-album]');
    if (delAlbBtn) {
      const albId = delAlbBtn.dataset.deleteAlbum;
      try {
        await apiRequest(`/api/albums/${albId}`, { method: 'DELETE' });
        state.albums = state.albums.filter((a) => a.id !== albId);
        state.memories = state.memories.map((m) => (m.albumId === albId ? { ...m, albumId: '' } : m));
        if (activeAlbumId === albId) activeAlbumId = null;
        renderAll();
        showToast('Album deleted.');
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    const jumpYearBtn = e.target.closest('[data-jump-year]');
    if (jumpYearBtn) {
      const target = document.getElementById(jumpYearBtn.dataset.jumpYear);
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    const delDiaBtn = e.target.closest('[data-delete-diary]');
    if (delDiaBtn) {
      try {
        await apiRequest(`/api/diary/${delDiaBtn.dataset.deleteDiary}`, { method: 'DELETE' });
        state.diary = state.diary.filter((d) => d.id !== delDiaBtn.dataset.deleteDiary);
        renderAll();
        showToast('Journal entry deleted.');
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    const delRemBtn = e.target.closest('[data-delete-reminder]');
    if (delRemBtn) {
      try {
        await apiRequest(`/api/reminders/${delRemBtn.dataset.deleteReminder}`, { method: 'DELETE' });
        state.reminders = state.reminders.filter((r) => r.id !== delRemBtn.dataset.deleteReminder);
        renderAll();
        showToast('Special date removed.');
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    const delDocBtn = e.target.closest('[data-delete-doc]');
    if (delDocBtn) {
      try {
        await apiRequest(`/api/documents/${delDocBtn.dataset.deleteDoc}`, { method: 'DELETE' });
        state.documents = state.documents.filter((d) => d.id !== delDocBtn.dataset.deleteDoc);
        renderAll();
        showToast('Document removed.');
      } catch (err) {
        showToast(err.message);
      }
    }
  });
}

// ---------- Init ----------

setupEvents();
checkSessionAndStart();
