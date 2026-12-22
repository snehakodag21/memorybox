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
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

// ---------- Auth UI Flow ----------

function hideBootSplash() {
  const splash = document.getElementById('bootSplash');
  if (splash) splash.classList.add('hidden');
}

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
  hideBootSplash();
  closeMobileSidebar();
  document.getElementById('appShell').classList.add('hidden');
  document.getElementById('authGate').classList.remove('hidden');
}

function getGreetingMeta() {
  const hr = new Date().getHours();
  if (hr < 12) return { phrase: 'Good Morning', icon: '☀️' };
  if (hr < 17) return { phrase: 'Good Afternoon', icon: '🌤️' };
  return { phrase: 'Good Evening', icon: '🌙' };
}

function showAppForUser(user) {
  currentUser = user;
  const fullName = user.name || 'memory keeper';
  const firstName = fullName.split(' ')[0];
  const initial = firstName.charAt(0).toUpperCase() || 'M';
  const greet = getGreetingMeta();

  document.getElementById('personalGreeting').innerHTML =
    `${greet.phrase}, ${escapeHtml(firstName)}<span class="accent-dot">!</span> <span aria-hidden="true">${greet.icon}</span>`;
  document.getElementById('currentUserName').textContent = fullName;
  document.getElementById('currentUserEmail').textContent = user.email || 'Personal archive';
  document.getElementById('sidebarAvatarInitial').textContent = initial;
  document.getElementById('topbarAvatarBtn').textContent = initial;

  hideBootSplash();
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

function applyArchivePayload(data) {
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
}

async function loadArchiveFromServer() {
  const data = await apiRequest('/api/archive');
  applyArchivePayload(data);
  renderAll();
}

async function checkSessionAndStart(attempt = 1) {
  const splash = document.getElementById('bootSplash');
  const splashText = document.getElementById('bootSplashText');
  const retryBtn = document.getElementById('bootRetryBtn');
  if (splash) splash.classList.remove('hidden');
  if (retryBtn) retryBtn.classList.add('hidden');
  if (splashText) {
    splashText.textContent = attempt > 1 ? 'Waking up MemoryBox server…' : 'Opening your MemoryBox…';
  }

  try {
    const [{ user }, archiveData] = await Promise.all([
      apiRequest('/api/auth/me'),
      apiRequest('/api/archive')
    ]);
    applyArchivePayload(archiveData);
    showAppForUser(user);
  } catch (err) {
    if (err && err.status === 401) {
      return showAuthGate();
    }
    if (attempt < 2) {
      setTimeout(() => checkSessionAndStart(attempt + 1), 1500);
      return;
    }
    if (splashText) splashText.textContent = 'Could not connect right now. Check your connection or tap Retry.';
    if (retryBtn) retryBtn.classList.remove('hidden');
  }
}

// ---------- Core "On This Day" & Reminder Engines ----------

function getOnThisDayMemories() {
  const today = getTodayParts();
  const targetMmDd = `-${pad2(today.month)}-${pad2(today.day)}`;
  return state.memories
    .filter((mem) => {
      if (mem.unlockDate || mem.isLocked) return false;
      if (!mem.date || !mem.date.endsWith(targetMmDd)) return false;
      const memYear = Number(mem.date.slice(0, 4));
      return memYear < today.year;
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}

function getNextOccurrenceInfo(isoDate) {
  if (!isoDate) return { days: 999, nextYear: new Date().getFullYear(), originYear: 0 };
  const [originYear, month, day] = isoDate.split('-').map(Number);
  const now = new Date();
  const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let nextYear = now.getFullYear();
  let next = new Date(nextYear, month - 1, day);
  if (next < todayMid) {
    nextYear += 1;
    next = new Date(nextYear, month - 1, day);
  }
  const days = Math.round((next.getTime() - todayMid.getTime()) / (1000 * 60 * 60 * 24));
  return { days, nextYear, originYear };
}

function getDaysUntilNextOccurrence(isoDate) {
  return getNextOccurrenceInfo(isoDate).days;
}

function formatOrdinal(num) {
  const mod100 = num % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${num}th`;
  const last = num % 10;
  if (last === 1) return `${num}st`;
  if (last === 2) return `${num}nd`;
  if (last === 3) return `${num}rd`;
  return `${num}th`;
}

function getReminderMilestone(isoDate, type = 'Birthday', birthDate = '') {
  const effectiveDate = isoDate || birthDate;
  if (!effectiveDate) return { turning: 0, label: '' };
  const { days, nextYear, originYear: dateYear } = getNextOccurrenceInfo(effectiveDate);
  const birthYear = birthDate ? Number(birthDate.split('-')[0]) : dateYear;
  const turning = nextYear - birthYear;
  if (!birthYear || turning < 1 || turning > 130) {
    return { turning: 0, label: '' };
  }
  if (type === 'Birthday') {
    return {
      turning,
      label: days === 0 ? `Turning ${turning} today!` : `Turning ${turning}`
    };
  }
  if (type === 'Anniversary') {
    return {
      turning,
      label: days === 0 ? `${formatOrdinal(turning)} Anniversary today!` : `${formatOrdinal(turning)} Anniversary`
    };
  }
  return {
    turning,
    label: `${turning} ${turning === 1 ? 'year' : 'years'}`
  };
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
  document.querySelectorAll('.mbn-item[data-view]').forEach((btn) => {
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

function stopMemoryMediaPlayback() {
  const detailBody = document.getElementById('memoryDetailBody');
  if (!detailBody) return;
  detailBody.querySelectorAll('audio, video').forEach((mediaEl) => {
    mediaEl.pause();
    mediaEl.removeAttribute('src');
    mediaEl.load();
  });
  detailBody.querySelectorAll('iframe').forEach((frame) => {
    frame.src = 'about:blank';
    frame.remove();
  });
}

function closeModal(modalId) {
  if (modalId === 'memoryDetailModal') {
    stopMemoryMediaPlayback();
  }
  if (modalId === 'photoBoothModal') {
    stopPhotoBoothCamera();
  }
  const el = document.getElementById(modalId);
  if (el) el.classList.add('hidden');
  if (currentUser && history.state?.modal === modalId) {
    history.back();
  }
}

function closeMobileSidebar() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebarBackdrop').classList.add('hidden');
  document.body.classList.remove('sidebar-open');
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
  const pillFormatted = now.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
  document.getElementById('todayDateLabel').textContent = `📅 ${pillFormatted}`;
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
    const sealedVideoText = mem.hasVideo ? ' · 1 sealed video' : '';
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
              <p class="memory-date-sub">Opens ${formatReadableDate(mem.unlockDate)}${escapeHtml(sealedPhotoText)}${escapeHtml(sealedVideoText)}</p>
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
    : `<div class="memory-thumb-placeholder">${mem.video ? '🎬 Video Memory' : `✦ ${escapeHtml(mem.category || 'Memory')}`}</div>`;

  const favClass = mem.favorite ? 'active' : '';
  const favIcon = mem.favorite ? '♥' : '♡';
  const unlockedBadge = mem.unlockDate
    ? `<span class="capsule-unlocked-pill">🔓 Unlocked ${formatReadableDate(mem.unlockDate)}</span>`
    : '';
  const videoPill = mem.video ? `<span class="memory-video-pill">🎬 Video</span>` : '';

  return `
    <article class="memory-card-ref">
      <button type="button" class="memory-thumb-btn" data-view-memory="${mem.id}">
        ${thumbHtml}
        <span class="memory-cat-pill">${escapeHtml(extraTag || mem.category || 'Little moments')}</span>
        ${videoPill}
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

const MOOD_COLORS = {
  Happy: '#C98C69',
  Calm: '#8FA89B',
  Grateful: '#7B5443',
  Reflective: '#CBB4D4',
  Excited: '#E2B76E'
};

function computeMoodStats(period = 'month', { fallbackToAll = false } = {}) {
  const entries = Array.isArray(state.diary) ? state.diary : [];
  if (state.journalLocked || entries.length === 0) {
    return { total: 0, items: [], isFallbackAll: false };
  }

  const now = new Date();
  const currentYm = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
  let pool = period === 'month'
    ? entries.filter((d) => String(d.date || '').startsWith(currentYm))
    : entries;

  let isFallbackAll = false;
  if (period === 'month' && pool.length === 0 && fallbackToAll && entries.length > 0) {
    pool = entries;
    isFallbackAll = true;
  }

  if (pool.length === 0) {
    return { total: 0, items: [], isFallbackAll: false };
  }

  const counts = {};
  pool.forEach((d) => {
    const mood = d.mood || 'Grateful';
    counts[mood] = (counts[mood] || 0) + 1;
  });

  const total = pool.length;
  const items = Object.entries(counts)
    .map(([mood, count]) => ({
      mood,
      count,
      pct: Math.round((count / total) * 100),
      color: MOOD_COLORS[mood] || '#9A8050'
    }))
    .sort((a, b) => b.count - a.count);

  return { total, items, isFallbackAll };
}

function renderMoodBreakdownHtml(stats, inlineLegend = false) {
  const barSegments = stats.items
    .map((item) => `<span class="mood-seg" style="width:${item.pct}%; background:${item.color};" title="${escapeHtml(item.mood)} ${item.pct}%"></span>`)
    .join('');

  if (inlineLegend) {
    const legendItems = stats.items
      .map((item) => `
        <span class="mood-legend-left" style="font-size:12px;">
          <span class="mood-dot" style="background:${item.color};"></span>
          <span>${escapeHtml(item.mood)} ${item.pct}%</span>
        </span>
      `)
      .join('');
    return `
      <div class="mood-bar-track">${barSegments}</div>
      <div class="mood-inline-legend">${legendItems}</div>
    `;
  }

  const legendRows = stats.items
    .slice(0, 4)
    .map((item) => `
      <div class="mood-legend-row">
        <span class="mood-legend-left">
          <span class="mood-dot" style="background:${item.color};"></span>
          <span>${escapeHtml(item.mood)}</span>
        </span>
        <strong>${item.pct}%</strong>
      </div>
    `)
    .join('');

  return `
    <div class="mood-bar-track">${barSegments}</div>
    <div class="mood-legend">${legendRows}</div>
  `;
}

function getAlbumPhotos(albumId, maxPhotos = 4) {
  const photos = [];
  state.memories
    .filter((m) => m.albumId === albumId && !m.isLocked)
    .forEach((m) => {
      if (m.photo && !photos.includes(m.photo)) photos.push(m.photo);
      if (Array.isArray(m.photos)) {
        m.photos.forEach((p) => {
          if (p && !photos.includes(p)) photos.push(p);
        });
      }
    });
  return photos.slice(0, maxPhotos);
}

function renderAlbumCollageHtml(album, extraClass = '') {
  const photos = getAlbumPhotos(album.id, 4);
  const tint = escapeHtml(album.color || '#806068');
  const cells = [0, 1, 2, 3].map((idx) => {
    const src = photos[idx];
    if (src) {
      return `<div class="collage-cell"><img src="${escapeHtml(src)}" alt="${escapeHtml(album.name)} photo ${idx + 1}" loading="lazy" /></div>`;
    }
    const opacity = 0.85 - idx * 0.14;
    return `<div class="collage-cell" style="background:${tint}; opacity:${opacity};">${idx === 0 ? '♡' : '✦'}</div>`;
  }).join('');

  return `<div class="collage-2x2 ${extraClass}">${cells}</div>`;
}

function renderHome() {
  // 1. Memory of the Day / Featured Spotlight Card
  const otd = getOnThisDayMemories();
  const unlockedMemories = state.memories.filter((m) => !m.unlockDate && !m.isLocked);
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
    const pillLabel = isOtd ? `ON THIS DAY · ${yearsAgo} ${yearsAgo === 1 ? 'YR' : 'YRS'} AGO` : 'MEMORY OF THE DAY';
    const spotlightImg = spotlight.photo || (Array.isArray(spotlight.photos) && spotlight.photos[0]) || '';
    const imgHtml = spotlightImg
      ? `<img src="${escapeHtml(spotlightImg)}" alt="${escapeHtml(spotlight.title)}" />`
      : `<div style="height:195px; display:grid; place-items:center; background:var(--sand-quote); border-radius:6px; font-family:var(--font-display);">✦ ${escapeHtml(spotlight.category)}</div>`;

    spotlightBox.innerHTML = `
      <div class="featured-ring"></div>
      <div class="featured-head">
        <div>
          <p class="eyebrow-warm">${isOtd ? 'AUTOMATIC FLASHBACK' : 'A LITTLE LOOK BACK'}</p>
          <h3 class="featured-title">${isOtd ? 'On This Day' : 'Memory of the Day'}</h3>
        </div>
        <span class="featured-pill">${escapeHtml(pillLabel)}</span>
      </div>
      <div class="featured-grid">
        <div class="polaroid-taped">
          ${imgHtml}
        </div>
        <div>
          <h4 class="featured-copy-title">${escapeHtml(spotlight.title)}</h4>
          <p class="featured-copy-text">“${escapeHtml(spotlight.story)}”</p>
          <p class="memory-date-sub" style="margin-top:8px;">📅 ${formatReadableDate(spotlight.date)}</p>
          <button type="button" class="featured-action-btn" data-view-memory="${spotlight.id}">
            View Memory →
          </button>
        </div>
      </div>
      <span class="featured-flower" aria-hidden="true">✿</span>
    `;
  }

  // 2. My Mood This Month Card
  const moodCard = document.getElementById('homeMoodCard');
  if (state.journalLocked) {
    moodCard.innerHTML = `
      <div class="mood-card-head">
        <h3><span aria-hidden="true">😊</span> My Mood This Month</h3>
        <button type="button" class="text-action-link" data-jump-view="diary">Unlock →</button>
      </div>
      <p class="memory-date-sub" style="margin-bottom:14px;">Your journal is PIN-protected. Unlock it in My Journal to see your mood insights.</p>
      <button type="button" class="pill-outline-btn" style="align-self:flex-start;" data-jump-view="diary">🔒 Open Journal</button>
    `;
  } else {
    const moodStats = computeMoodStats('month', { fallbackToAll: true });
    const moodSub = moodStats.isFallbackAll ? 'All Entries' : 'This Month';
    moodCard.innerHTML = `
      <div class="mood-card-head">
        <h3><span aria-hidden="true">😊</span> My Mood</h3>
        <button type="button" class="text-action-link" data-jump-view="diary">${moodSub} →</button>
      </div>
      ${moodStats.total === 0
        ? `<p class="memory-date-sub" style="margin-bottom:14px;">No journal reflections yet. Write your first reflection to track your mood.</p>
           <button type="button" class="pill-outline-btn" style="align-self:flex-start;" data-jump-view="diary">+ Write entry</button>`
        : renderMoodBreakdownHtml(moodStats, false)}
    `;
  }

  // 3. My Collections Card (top album 2x2 collage)
  const collectionsCard = document.getElementById('homeCollectionsCard');
  if (state.albums.length === 0) {
    collectionsCard.innerHTML = `
      <div class="collections-card-head">
        <h3>My Collections</h3>
        <button type="button" class="text-action-link" data-jump-view="albums">View All →</button>
      </div>
      <p class="memory-date-sub" style="margin-bottom:14px;">Group your favorite memories into curated photo albums.</p>
      <button type="button" class="pill-outline-btn" style="align-self:flex-start;" data-open-create-album>+ New Album</button>
    `;
  } else {
    const sortedAlbums = [...state.albums].sort(
      (a, b) => getAlbumPhotos(b.id, 4).length - getAlbumPhotos(a.id, 4).length
    );
    const topAlbum = sortedAlbums[0];
    const count = state.memories.filter((m) => m.albumId === topAlbum.id).length;
    collectionsCard.innerHTML = `
      <div class="collections-card-head">
        <h3>My Collections</h3>
        <button type="button" class="text-action-link" data-jump-view="albums">View All →</button>
      </div>
      <div style="cursor:pointer;" data-open-album="${topAlbum.id}">
        ${renderAlbumCollageHtml(topAlbum)}
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-top:12px;">
          <div>
            <strong style="font-size:14px;">${escapeHtml(topAlbum.name)} <span style="color:var(--rose-deep);">♡</span></strong>
            <p class="memory-date-sub">${count} ${count === 1 ? 'Memory' : 'Memories'}</p>
          </div>
          <span class="text-action-link">Open →</span>
        </div>
      </div>
    `;
  }

  // 4. Coming Up Special Dates (max 3)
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
        const milestone = getReminderMilestone(r.date, r.type, r.birthDate);
        const subText = milestone.label ? `${formatCountdown(days)} · ${milestone.label}` : formatCountdown(days);
        const rightVisual = r.photo
          ? `<img class="date-row-avatar" src="${escapeHtml(r.photo)}" alt="${escapeHtml(r.title)}" loading="lazy" />`
          : `<span style="color:#B69B8A; font-size:15px;">${icons[r.type] || '✦'}</span>`;
        return `
          <div class="date-row">
            <div class="date-badge-sq ${tints[idx % tints.length]}">
              <span class="date-badge-day">${dm.day}</span>
              <span class="date-badge-mon">${dm.month}</span>
            </div>
            <div class="date-row-info">
              <strong>${escapeHtml(r.title)}</strong>
              <span>${escapeHtml(subText)}</span>
            </div>
            ${rightVisual}
          </div>
        `;
      })
      .join('');
  }

  // 5. Recent Memories (top 4 regular memories, excluding Time Capsules)
  const globalQuery = document.getElementById('globalSearchInput').value.trim().toLowerCase();
  const homeList = state.memories
    .filter((m) => {
      if (m.unlockDate) return false;
      if (homeFavoritesOnly && !m.favorite) return false;
      if (globalQuery) {
        return `${m.title} ${m.category} ${m.story} ${m.songTitle || ''} ${(m.people || []).join(' ')}`.toLowerCase().includes(globalQuery);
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
}

function renderMemoryFilterOptions() {
  const personSelect = document.getElementById('memoryPersonFilter');
  const currentPerson = personSelect.value;
  const peopleSet = new Set();
  state.memories
    .filter((m) => !m.unlockDate)
    .forEach((m) => (m.people || []).forEach((p) => peopleSet.add(p)));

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

function getFilteredMemories() {
  const query = (
    document.getElementById('memorySearchInput').value.trim() ||
    document.getElementById('globalSearchInput').value.trim()
  ).toLowerCase();
  const cat = document.getElementById('memoryCategoryFilter').value;
  const person = document.getElementById('memoryPersonFilter').value;
  const exactDate = document.getElementById('memoryDateFilter').value;

  return state.memories
    .filter((m) => {
      if (m.unlockDate) return false;
      if (activeAlbumId && m.albumId !== activeAlbumId) return false;
      if (memoriesFavoritesOnly && !m.favorite) return false;
      if (cat !== 'all' && m.category !== cat) return false;
      if (person !== 'all' && !(m.people || []).includes(person)) return false;
      if (exactDate && m.date !== exactDate) return false;
      if (query) {
        const haystack = [m.title, m.story, m.category, m.date, m.songTitle || '', ...(m.people || [])]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}

function renderMemories() {
  const albumBanner = document.getElementById('activeAlbumBanner');
  if (activeAlbumId) {
    const alb = state.albums.find((a) => a.id === activeAlbumId);
    albumBanner.classList.remove('hidden');
    document.getElementById('activeAlbumName').textContent = alb ? alb.name : 'Album';
  } else {
    albumBanner.classList.add('hidden');
  }

  const filtered = getFilteredMemories();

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
  const albumCardsHtml = state.albums
    .map((alb) => {
      const count = state.memories.filter((m) => m.albumId === alb.id).length;
      return `
        <article class="album-card">
          <div style="cursor:pointer;" data-open-album="${alb.id}">
            ${renderAlbumCollageHtml(alb, 'album-card-collage')}
          </div>
          <div class="album-info">
            <h3 style="font-family:var(--font-display); font-size:20px; margin-bottom:4px;">
              ${escapeHtml(alb.name)} <span style="color:var(--rose-deep);">♡</span>
            </h3>
            <p class="memory-date-sub" style="margin-bottom:8px;">${count} ${count === 1 ? 'Memory' : 'Memories'}</p>
            <p class="album-desc">${escapeHtml(alb.description || 'Curated memory collection.')}</p>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button type="button" class="pill-outline-btn" style="flex:1; justify-content:center;" data-open-album="${alb.id}">Open</button>
              <button type="button" class="pill-outline-btn" data-play-album-movie="${alb.id}" title="Play Album Movie">🎞 Movie</button>
              <button type="button" class="pill-outline-btn" data-delete-album="${alb.id}">Delete</button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  const createCardHtml = `
    <button type="button" class="album-create-card" data-open-create-album>
      <span class="album-create-plus">+</span>
      <span>Create New Album</span>
    </button>
  `;

  grid.innerHTML = `${albumCardsHtml}${createCardHtml}`;
}

function renderTimeline() {
  const container = document.getElementById('timelineContainer');
  const pills = document.getElementById('yearJumpPills');
  const regularMemories = state.memories.filter((m) => !m.unlockDate);

  if (regularMemories.length === 0) {
    pills.innerHTML = '';
    container.innerHTML = `<div class="empty-state">Save memories to build your yearly life timeline.</div>`;
    return;
  }

  const byYear = new Map();
  [...regularMemories]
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
  const insightsWrap = document.getElementById('journalInsightsWrap');
  const moodBody = document.getElementById('diaryMoodSummaryBody');
  const moodPeriodEl = document.getElementById('diaryMoodPeriod');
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
    insightsWrap.classList.add('hidden');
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
  insightsWrap.classList.remove('hidden');
  lockScreen.classList.add('hidden');
  list.classList.remove('hidden');

  const period = moodPeriodEl ? moodPeriodEl.value : 'month';
  const moodStats = computeMoodStats(period, { fallbackToAll: false });
  if (moodStats.total === 0) {
    moodBody.innerHTML = `<p class="memory-date-sub">No entries ${period === 'month' ? 'this month' : 'yet'}. Pick a prompt or write a new entry!</p>`;
  } else {
    moodBody.innerHTML = renderMoodBreakdownHtml(moodStats, true);
  }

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
        ? `<div class="diary-photos-grid">${photos.map((src, i) => `<img src="${escapeHtml(src)}" alt="Journal photo ${i + 1}" loading="lazy" data-diary-photo-entry="${d.id}" data-photo-index="${i}" />`).join('')}</div>`
        : '';
      const videoHtml = d.video
        ? `<video class="diary-video-player" src="${escapeHtml(d.video)}" controls playsinline preload="metadata"></video>`
        : '';
      return `
      <article class="diary-card private-sensitive">
        <div class="diary-head">
          <div style="display:flex; gap:8px; align-items:center;">
            <strong style="font-size:12px; color:var(--muted);">${formatReadableDate(d.date)}</strong>
            <span class="tag-chip">${escapeHtml(d.mood)}</span>
          </div>
          <div style="display:flex; gap:12px;">
            <button type="button" class="mini-link" data-edit-diary="${d.id}">Edit</button>
            <button type="button" class="mini-link danger" data-delete-diary="${d.id}">Delete</button>
          </div>
        </div>
        <h3 class="diary-title">${escapeHtml(d.title)}</h3>
        <p class="diary-text">${escapeHtml(d.content)}</p>
        ${videoHtml}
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
      const milestone = getReminderMilestone(r.date, r.type, r.birthDate);
      const typeIcon = r.type === 'Birthday' ? '🎂' : r.type === 'Anniversary' ? '♡' : '✦';
      const dobNote = r.birthDate ? ` · Born ${formatReadableDate(r.birthDate)}` : '';
      const photoAvatarHtml = r.photo
        ? `<img class="reminder-avatar" src="${escapeHtml(r.photo)}" alt="${escapeHtml(r.title)}" loading="lazy" data-reminder-photo-id="${r.id}" />`
        : '';
      return `
        <article class="reminder-card" style="display:flex; flex-direction:column;">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; margin-bottom:10px;">
            <span class="countdown-badge ${days <= 7 ? 'soon' : ''}" style="margin-bottom:0;">${formatCountdown(days)}</span>
            ${milestone.label ? `<span class="tag-chip">${typeIcon} ${escapeHtml(milestone.label)}</span>` : ''}
          </div>
          <div class="reminder-card-profile">
            ${photoAvatarHtml}
            <div style="min-width:0; flex:1;">
              <h3 style="font-family:var(--font-display); font-size:20px;">${escapeHtml(r.title)}</h3>
              <p class="memory-date-sub" style="margin-bottom:0;">${escapeHtml(r.type)} · ${formatReadableDate(r.date)}${escapeHtml(dobNote)}</p>
            </div>
          </div>
          <p class="diary-text" style="margin-bottom:12px;">${escapeHtml(r.note || 'No gift notes added.')}</p>
          <div style="margin-top:auto; display:flex; gap:14px;">
            <button type="button" class="mini-link" data-edit-reminder="${r.id}">Edit</button>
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

function readFileAsDataUrl(file, maxBytes = 4000000) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve('');
    if (file.size > maxBytes) {
      const mb = (maxBytes / 1000000).toFixed(1).replace(/\.0$/, '');
      return reject(new Error(`File is larger than ${mb} MB. Please choose a smaller file.`));
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

let pendingCoverPhotoDataUrl = '';
let pendingMemoryVideoUrl = '';
let pendingDiaryVideoUrl = '';
let activeVideoUploads = 0;

function setVideoPreview(prefix, videoUrl, statusText = '') {
  const box = document.getElementById(`${prefix}VideoPreviewBox`);
  const videoEl = document.getElementById(`${prefix}VideoPreview`);
  const statusEl = document.getElementById(`${prefix}VideoStatus`);
  const defaultHint = 'Optional short clip (MP4 / WebM / MOV, max 60 MB)';

  if (videoUrl) {
    videoEl.src = videoUrl;
    box.classList.remove('hidden');
    statusEl.textContent = statusText || 'Video clip ready to save';
  } else {
    videoEl.pause();
    videoEl.removeAttribute('src');
    videoEl.load();
    box.classList.add('hidden');
    statusEl.textContent = statusText || defaultHint;
  }
}

async function uploadMediaToCloudinary(file, statusEl, { kind = 'video', maxMb = 60 } = {}) {
  if (!file) return '';
  const isAudio = kind === 'audio';
  const expectedPrefix = isAudio ? 'audio/' : 'video/';
  if (!file.type.startsWith(expectedPrefix)) {
    throw new Error(
      isAudio
        ? 'Please choose an audio file (MP3, M4A, WAV, or OGG).'
        : 'Please choose a video file (MP4, WebM, or MOV).'
    );
  }
  const maxBytes = maxMb * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error(`${isAudio ? 'Audio' : 'Video'} file is larger than ${maxMb} MB. Please choose a smaller file.`);
  }

  statusEl.textContent = `Preparing ${isAudio ? 'song' : 'video'} upload...`;
  const sig = await apiRequest('/api/media/signature', { method: 'POST' });

  const formData = new FormData();
  formData.append('file', file);
  formData.append('api_key', sig.apiKey);
  formData.append('timestamp', String(sig.timestamp));
  formData.append('folder', sig.folder);
  formData.append('signature', sig.signature);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `https://api.cloudinary.com/v1_1/${encodeURIComponent(sig.cloudName)}/auto/upload`);

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        const pct = Math.min(99, Math.round((ev.loaded / ev.total) * 100));
        statusEl.textContent = `Uploading ${isAudio ? 'song' : 'video'}... ${pct}%`;
      }
    };

    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300 && data.secure_url) {
          resolve(data.secure_url);
        } else {
          reject(new Error((data.error && data.error.message) || 'Upload failed on Cloudinary.'));
        }
      } catch {
        reject(new Error('Unexpected response from Cloudinary.'));
      }
    };

    xhr.onerror = () => reject(new Error('Network error while uploading file.'));
    xhr.send(formData);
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

function compressImageAsDataUrl(file, maxDim = 1400) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve('');
    if (!file.type.startsWith('image/')) {
      return reject(new Error('Please select an image file (JPG, PNG, or WEBP).'));
    }
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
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
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      readFileAsDataUrl(file, 2500000)
        .then(resolve)
        .catch(() => reject(new Error('Could not process this image format. Try JPG, PNG, or WEBP.')));
    };
    img.src = objectUrl;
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

function updateReminderAgePreview() {
  const preview = document.getElementById('reminderAgePreview');
  const dateEl = document.getElementById('reminderDate');
  const birthEl = document.getElementById('reminderBirthDate');
  const typeVal = document.getElementById('reminderType').value;

  if (!dateEl.value && birthEl.value) {
    dateEl.value = birthEl.value;
  }

  const dateVal = dateEl.value;
  const birthVal = birthEl.value;
  if (!dateVal && !birthVal) {
    preview.textContent = typeVal === 'Birthday'
      ? 'Enter their Actual Date of Birth to calculate the age they are turning.'
      : '';
    return;
  }
  const milestone = getReminderMilestone(dateVal, typeVal, birthVal);
  const days = getDaysUntilNextOccurrence(dateVal || birthVal);
  if (milestone.label) {
    preview.textContent = `${typeVal === 'Birthday' ? '🎂' : '✦'} ${milestone.label} (${formatCountdown(days)})`;
  } else {
    preview.textContent = `${formatCountdown(days)}`;
  }
}

let pendingReminderPhotoDataUrl = '';

function setReminderPhotoPreview(src) {
  pendingReminderPhotoDataUrl = src || '';
  const wrap = document.getElementById('reminderPhotoPreviewWrap');
  const img = document.getElementById('reminderPhotoPreview');
  const removeBtn = document.getElementById('removeReminderPhotoBtn');
  if (src) {
    img.src = src;
    wrap.classList.remove('hidden');
    removeBtn.classList.remove('hidden');
  } else {
    img.removeAttribute('src');
    wrap.classList.add('hidden');
    removeBtn.classList.add('hidden');
  }
}

function openCreateReminderModal() {
  document.getElementById('reminderForm').reset();
  document.getElementById('reminderEditId').value = '';
  document.getElementById('reminderBirthDate').value = '';
  document.getElementById('reminderPhotoFile').value = '';
  setReminderPhotoPreview('');
  document.getElementById('reminderModalTitle').textContent = 'Add special date';
  updateReminderAgePreview();
  openModal('reminderModal');
}

function openEditReminderModal(reminderId) {
  const r = state.reminders.find((item) => item.id === reminderId);
  if (!r) return;
  document.getElementById('reminderEditId').value = r.id;
  document.getElementById('reminderTitle').value = r.title;
  document.getElementById('reminderType').value = r.type || 'Birthday';
  document.getElementById('reminderDate').value = r.date;
  document.getElementById('reminderBirthDate').value = r.birthDate || '';
  document.getElementById('reminderNote').value = r.note || '';
  document.getElementById('reminderPhotoFile').value = '';
  setReminderPhotoPreview(r.photo || '');
  document.getElementById('reminderModalTitle').textContent = 'Edit special date';
  updateReminderAgePreview();
  openModal('reminderModal');
}

function openCreateDiaryModal(prefillTitle = '') {
  document.getElementById('diaryForm').reset();
  document.getElementById('diaryEditId').value = '';
  document.getElementById('diaryDate').value = getTodayParts().iso;
  if (prefillTitle) {
    document.getElementById('diaryTitle').value = prefillTitle;
  }
  pendingDiaryPhotos = [];
  pendingDiaryVideoUrl = '';
  renderDiaryPhotosPreview();
  setVideoPreview('diary', '');
  document.getElementById('diaryModalTitle').textContent = 'New journal entry';
  openModal('diaryModal');
}

function openEditDiaryModal(entryId) {
  if (state.journalLocked) {
    return showToast('Unlock your journal first.');
  }
  const d = state.diary.find((item) => item.id === entryId);
  if (!d) return;
  document.getElementById('diaryEditId').value = d.id;
  document.getElementById('diaryDate').value = d.date;
  document.getElementById('diaryMood').value = d.mood || 'Grateful';
  document.getElementById('diaryTitle').value = d.title;
  document.getElementById('diaryContent').value = d.content;
  pendingDiaryPhotos = Array.isArray(d.photos) ? [...d.photos] : [];
  pendingDiaryVideoUrl = d.video || '';
  renderDiaryPhotosPreview();
  setVideoPreview('diary', pendingDiaryVideoUrl);
  document.getElementById('diaryModalTitle').textContent = 'Edit journal entry';
  openModal('diaryModal');
}

function openCreateMemoryModal(defaultCapsuleMode = false) {
  document.getElementById('memoryForm').reset();
  document.getElementById('memoryEditId').value = '';
  document.getElementById('memoryDate').value = getTodayParts().iso;
  pendingCoverPhotoDataUrl = '';
  pendingMemoryVideoUrl = '';
  setModalPhotoPreview('');
  setVideoPreview('memory', '');
  document.getElementById('memoryAudioStatus').textContent = 'MP3, M4A, or WAV auto-plays when you open this memory';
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
  document.getElementById('memorySongTitle').value = mem.songTitle || '';
  document.getElementById('memorySongUrl').value = mem.songUrl || '';
  document.getElementById('memoryAudioStatus').textContent = mem.songUrl
    ? 'Song attached (upload a new audio file to replace)'
    : 'MP3, M4A, or WAV auto-plays when you open this memory';
  pendingCoverPhotoDataUrl = '';
  pendingMemoryVideoUrl = mem.video || '';
  setModalPhotoPreview(mem.photo || '');
  setVideoPreview('memory', pendingMemoryVideoUrl);
  pendingNotePhotos = Array.isArray(mem.photos) ? [...mem.photos] : [];
  renderNotePhotosPreview();
  document.getElementById('memoryStory').value = mem.story;
  document.getElementById('memoryModalTitle').textContent = 'Edit memory';
  openModal('memoryModal');
}

let lightboxPhotos = [];
let lightboxIndex = 0;
let activeKeepsakeTitle = 'keepsake';

function getMemoryAllPhotos(mem) {
  if (!mem) return [];
  const list = [];
  if (mem.photo) list.push(mem.photo);
  if (Array.isArray(mem.photos)) {
    mem.photos.forEach((p) => {
      if (p) list.push(p);
    });
  }
  return list;
}

function updateLightboxView() {
  if (lightboxPhotos.length === 0) return;
  const src = lightboxPhotos[lightboxIndex];
  document.getElementById('lightboxImg').src = src;
  document.getElementById('lightboxCounter').textContent = `${lightboxIndex + 1} / ${lightboxPhotos.length}`;
  document.getElementById('lightboxDownloadBtn').href = src;
  const single = lightboxPhotos.length <= 1;
  document.getElementById('lightboxPrevBtn').classList.toggle('hidden', single);
  document.getElementById('lightboxNextBtn').classList.toggle('hidden', single);
}

function openLightbox(photos, startIndex = 0) {
  const clean = (photos || []).filter(Boolean);
  if (clean.length === 0) return;
  lightboxPhotos = clean;
  lightboxIndex = Math.max(0, Math.min(startIndex, clean.length - 1));
  updateLightboxView();
  document.getElementById('photoLightbox').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeLightbox() {
  document.getElementById('photoLightbox').classList.add('hidden');
  document.body.style.overflow = '';
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

const KEEPSAKE_THEMES = {
  classic: {
    backdrop: '#EFE4D8',
    card: '#FFFFFF',
    border: '',
    mat: '#F5ECE2',
    title: '#3D2B22',
    date: '#7C6D63',
    brand: '#A08C7E'
  },
  kraft: {
    backdrop: '#DFCDBA',
    card: '#E7D4BE',
    border: '#CBB295',
    mat: '#D8C1A6',
    title: '#3A261B',
    date: '#6E5342',
    brand: '#8A6D59'
  },
  rose: {
    backdrop: '#EFE0E1',
    card: '#FAF0F0',
    border: '#E5C6C9',
    mat: '#F2E2E3',
    title: '#4F2D33',
    date: '#8A5E66',
    brand: '#A97B83'
  },
  midnight: {
    backdrop: '#171311',
    card: '#26201D',
    border: '#3E342F',
    mat: '#1B1613',
    title: '#F6ECE2',
    date: '#C7B6A6',
    brand: '#9E8C7D'
  }
};

let activeKeepsakeMemory = null;
let activeKeepsakeTheme = 'classic';

function drawKeepsakeCanvas(mem, themeKey = activeKeepsakeTheme) {
  const theme = KEEPSAKE_THEMES[themeKey] || KEEPSAKE_THEMES.classic;
  const canvas = document.getElementById('keepsakeCanvas');
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  activeKeepsakeTitle = (mem.title || 'keepsake').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'keepsake';

  const drawFrameAndText = (imgOrNull) => {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = theme.backdrop;
    ctx.fillRect(0, 0, W, H);

    // Polaroid card drop shadow + themed frame
    ctx.save();
    ctx.shadowColor = 'rgba(28, 18, 12, 0.24)';
    ctx.shadowBlur = 32;
    ctx.shadowOffsetY = 14;
    drawRoundedRectPath(ctx, 48, 38, 664, 864, 18);
    ctx.fillStyle = theme.card;
    ctx.fill();
    ctx.restore();

    if (theme.border) {
      ctx.save();
      drawRoundedRectPath(ctx, 48, 38, 664, 864, 18);
      ctx.strokeStyle = theme.border;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    // Photo window
    const px = 86;
    const py = 78;
    const pw = 588;
    const ph = 588;
    ctx.save();
    drawRoundedRectPath(ctx, px, py, pw, ph, 10);
    ctx.clip();
    ctx.fillStyle = theme.mat;
    ctx.fillRect(px, py, pw, ph);
    if (imgOrNull) {
      const scale = Math.min(pw / imgOrNull.width, ph / imgOrNull.height);
      const dw = imgOrNull.width * scale;
      const dh = imgOrNull.height * scale;
      ctx.drawImage(imgOrNull, px + (pw - dw) / 2, py + (ph - dh) / 2, dw, dh);
    } else {
      ctx.fillStyle = theme.title;
      ctx.font = 'italic 34px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText('✦ MemoryBox Keepsake', W / 2, py + ph / 2);
    }
    ctx.restore();

    // Handwritten-style serif title + date + brand footer
    ctx.fillStyle = theme.title;
    ctx.textAlign = 'center';
    ctx.font = 'italic 34px Georgia, serif';
    const rawTitle = (mem.title || 'A cherished moment').trim();
    const titleLine = rawTitle.length > 34 ? `${rawTitle.slice(0, 32)}…` : rawTitle;
    ctx.fillText(`${titleLine} ♡`, W / 2, 745);

    ctx.fillStyle = theme.date;
    ctx.font = '500 20px "DM Sans", sans-serif';
    ctx.fillText(formatReadableDate(mem.date), W / 2, 795);

    ctx.fillStyle = theme.brand;
    ctx.font = 'italic 21px Georgia, serif';
    ctx.fillText('— MemoryBox —', W / 2, 855);
  };

  drawFrameAndText(null);
  const photoSrc = getMemoryAllPhotos(mem)[0];
  if (!photoSrc) return;

  const img = new Image();
  if (/^https?:/i.test(photoSrc)) {
    img.crossOrigin = 'anonymous';
  }
  img.onload = () => drawFrameAndText(img);
  img.onerror = () => drawFrameAndText(null);
  img.src = photoSrc;
}

function openKeepsakeModal(memoryId) {
  const mem = state.memories.find((m) => m.id === memoryId && !m.isLocked);
  if (!mem) return;
  activeKeepsakeMemory = mem;
  drawKeepsakeCanvas(mem, activeKeepsakeTheme);
  openModal('keepsakeModal');
}

function parsePlayableSong(rawUrl) {
  const safeUrl = rawUrl && /^https?:\/\//i.test(rawUrl.trim()) ? rawUrl.trim() : '';
  if (!safeUrl) return null;

  const ytMatch = safeUrl.match(
    /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{6,15})/i
  );
  if (ytMatch) {
    return {
      type: 'youtube',
      safeUrl,
      embedUrl: `https://www.youtube.com/embed/${encodeURIComponent(ytMatch[1])}?autoplay=1&rel=0`
    };
  }

  const spMatch = safeUrl.match(/open\.spotify\.com\/(track|album|playlist|episode)\/([A-Za-z0-9]+)/i);
  if (spMatch) {
    return {
      type: 'spotify',
      safeUrl,
      embedUrl: `https://open.spotify.com/embed/${spMatch[1].toLowerCase()}/${encodeURIComponent(spMatch[2])}?utm_source=generator`
    };
  }

  return { type: 'audio', safeUrl };
}

let currentJarMemoryId = null;

function pickRandomJarMemory() {
  const pool = state.memories.filter((m) => !m.unlockDate && !m.isLocked);
  if (pool.length === 0) return null;
  const candidates = pool.length > 1 && currentJarMemoryId
    ? pool.filter((m) => m.id !== currentJarMemoryId)
    : pool;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

function renderMemoryJarSlip(mem) {
  currentJarMemoryId = mem.id;
  const body = document.getElementById('memoryJarBody');
  const coverSrc = mem.photo || (Array.isArray(mem.photos) && mem.photos[0]) || '';
  const photoHtml = coverSrc
    ? `<img src="${escapeHtml(coverSrc)}" alt="${escapeHtml(mem.title)}" />`
    : '';

  body.innerHTML = `
    <div class="memory-jar-slip jar-shaking">
      ${photoHtml}
      <p class="eyebrow-warm" style="margin-bottom:2px;">${escapeHtml((mem.category || 'Memory').toUpperCase())} · ${formatReadableDate(mem.date)}</p>
      <h4>${escapeHtml(mem.title)}</h4>
      <p>${escapeHtml(mem.story)}</p>
    </div>
  `;
}

function openMemoryJar() {
  const chosen = pickRandomJarMemory();
  if (!chosen) {
    return showToast('Save your first memory to fill your Memory Jar ✨');
  }
  const jarBtn = document.getElementById('memoryJarBtn');
  if (jarBtn) {
    jarBtn.classList.remove('jar-shaking');
    void jarBtn.offsetWidth;
    jarBtn.classList.add('jar-shaking');
  }
  renderMemoryJarSlip(chosen);
  const modal = document.getElementById('memoryJarModal');
  if (modal.classList.contains('hidden')) {
    openModal('memoryJarModal');
  }
}

const movieState = {
  slides: [],
  index: 0,
  label: 'MEMORY MOVIE',
  playing: true,
  muted: false,
  durationMs: 5000,
  progTimerId: null,
  slideStartTs: 0,
  elapsedPausedMs: 0,
  customObjectUrl: '',
  audioSrc: '',
  audioCtx: null,
  masterGain: null,
  ambientTimerId: null,
  chordStep: 0
};

// Warm nostalgic progression (Cadd9 -> G/B -> Am7 -> Fmaj7)
const AMBIENT_CHORDS = [
  [261.63, 329.63, 392.0, 587.33],
  [246.94, 392.0, 493.88, 587.33],
  [220.0, 329.63, 392.0, 523.25],
  [174.61, 261.63, 329.63, 440.0]
];

function playAmbientChordStep() {
  if (!movieState.audioCtx || !movieState.masterGain || movieState.muted || !movieState.playing) return;
  const ctx = movieState.audioCtx;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  const freqs = AMBIENT_CHORDS[movieState.chordStep % AMBIENT_CHORDS.length];
  movieState.chordStep += 1;

  const now = ctx.currentTime;
  freqs.forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const noteGain = ctx.createGain();
    osc.type = idx === 0 ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(freq, now + idx * 0.14);

    const startAt = now + idx * 0.14;
    noteGain.gain.setValueAtTime(0.0001, startAt);
    noteGain.gain.exponentialRampToValueAtTime(idx === 0 ? 0.08 : 0.055, startAt + 0.25);
    noteGain.gain.exponentialRampToValueAtTime(0.0001, startAt + 3.4);

    osc.connect(noteGain);
    noteGain.connect(movieState.masterGain);
    osc.start(startAt);
    osc.stop(startAt + 3.5);
  });
}

function stopMovieMusic() {
  const audioEl = document.getElementById('movieAudioEl');
  if (audioEl) {
    audioEl.pause();
    audioEl.removeAttribute('src');
    audioEl.load();
  }
  if (movieState.ambientTimerId) {
    clearInterval(movieState.ambientTimerId);
    movieState.ambientTimerId = null;
  }
  if (movieState.audioCtx) {
    movieState.audioCtx.close().catch(() => {});
    movieState.audioCtx = null;
    movieState.masterGain = null;
  }
}

function startMovieMusic() {
  stopMovieMusic();
  if (movieState.muted || !movieState.playing) return;

  if (movieState.audioSrc) {
    const audioEl = document.getElementById('movieAudioEl');
    audioEl.src = movieState.audioSrc;
    audioEl.volume = 0.75;
    audioEl.play().catch(() => {});
    return;
  }

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 950;
    const gain = ctx.createGain();
    gain.gain.value = 0.65;
    filter.connect(gain);
    gain.connect(ctx.destination);

    movieState.audioCtx = ctx;
    movieState.masterGain = filter;
    movieState.chordStep = 0;
    playAmbientChordStep();
    movieState.ambientTimerId = setInterval(playAmbientChordStep, 3200);
  } catch {
    // Ignore if browser blocks audio context
  }
}

function updateMovieMusicToggleUi() {
  document.getElementById('movieMuteBtn').textContent = movieState.muted ? '🔇 Muted' : '🔊 Music On';
  document.getElementById('moviePlayPauseBtn').textContent = movieState.playing ? '⏸' : '▶';
}

function renderMovieProgressBars(pctCurrent = 0) {
  const wrap = document.getElementById('movieProgressBars');
  wrap.innerHTML = movieState.slides
    .map((_, i) => {
      const cls = i < movieState.index ? 'movie-prog-seg done' : 'movie-prog-seg';
      const fillWidth = i === movieState.index ? `${pctCurrent}%` : i < movieState.index ? '100%' : '0%';
      return `<div class="${cls}"><div class="movie-prog-fill" style="width:${fillWidth};"></div></div>`;
    })
    .join('');
}

function restartMovieTick() {
  if (movieState.progTimerId) {
    clearInterval(movieState.progTimerId);
    movieState.progTimerId = null;
  }
  if (!movieState.playing || movieState.slides.length === 0) return;

  movieState.slideStartTs = Date.now() - movieState.elapsedPausedMs;
  movieState.progTimerId = setInterval(() => {
    if (!movieState.playing) return;
    const elapsed = Date.now() - movieState.slideStartTs;
    const pct = Math.min(100, (elapsed / movieState.durationMs) * 100);
    const activeFill = document.querySelectorAll('#movieProgressBars .movie-prog-fill')[movieState.index];
    if (activeFill) activeFill.style.width = `${pct}%`;

    if (elapsed >= movieState.durationMs) {
      movieState.elapsedPausedMs = 0;
      movieState.index = (movieState.index + 1) % movieState.slides.length;
      renderMovieSlide();
    }
  }, 60);
}

function renderMovieSlide() {
  const mem = movieState.slides[movieState.index];
  if (!mem) return;

  document.getElementById('movieCollectionLabel').textContent = movieState.label;
  document.getElementById('movieCounter').textContent = `${movieState.index + 1} / ${movieState.slides.length}`;
  document.getElementById('movieSlideMeta').textContent = `${(mem.category || 'Memory').toUpperCase()} · ${formatReadableDate(mem.date)}`;
  document.getElementById('movieSlideTitle').textContent = mem.title;
  document.getElementById('movieSlideStory').textContent = mem.story;

  const imgEl = document.getElementById('movieSlideImg');
  const fallbackEl = document.getElementById('movieTextFallback');
  const src = getMemoryAllPhotos(mem)[0] || '';

  if (src) {
    imgEl.src = src;
    imgEl.classList.remove('hidden');
    fallbackEl.classList.add('hidden');
    imgEl.style.animation = 'none';
    void imgEl.offsetWidth;
    imgEl.style.animation = '';
  } else {
    imgEl.removeAttribute('src');
    imgEl.classList.add('hidden');
    fallbackEl.textContent = mem.title.slice(0, 1).toUpperCase() || '✦';
    fallbackEl.classList.remove('hidden');
  }

  const polaroid = document.getElementById('moviePolaroidFrame');
  polaroid.style.animation = 'none';
  void polaroid.offsetWidth;
  polaroid.style.animation = '';

  movieState.elapsedPausedMs = 0;
  renderMovieProgressBars(0);
  restartMovieTick();
}

function openMemoryMovie(memoriesList, titleLabel = 'MEMORY MOVIE') {
  const slides = (memoriesList || []).filter((m) => !m.unlockDate && !m.isLocked);
  if (slides.length === 0) {
    return showToast('Save at least one memory first to play a Memory Movie!');
  }

  movieState.slides = slides;
  movieState.index = 0;
  movieState.label = titleLabel.toUpperCase();
  movieState.playing = true;
  movieState.elapsedPausedMs = 0;
  movieState.durationMs = Number(document.getElementById('movieSpeedSelect').value) || 5000;

  // Prefer custom chosen MP3, else first direct audio song from the selected memories, else built-in chimes
  if (!movieState.customObjectUrl) {
    const songMem = slides.find((m) => parsePlayableSong(m.songUrl)?.type === 'audio');
    movieState.audioSrc = songMem ? parsePlayableSong(songMem.songUrl).safeUrl : '';
  }

  document.getElementById('memoryMovieOverlay').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  updateMovieMusicToggleUi();
  renderMovieSlide();
  startMovieMusic();
}

function closeMemoryMovie() {
  if (movieState.progTimerId) {
    clearInterval(movieState.progTimerId);
    movieState.progTimerId = null;
  }
  stopMovieMusic();
  document.getElementById('memoryMovieOverlay').classList.add('hidden');
  document.body.style.overflow = '';
}

const BOOTH_FILTERS = {
  warm: 'contrast(1.06) saturate(1.18) sepia(0.22) brightness(1.03)',
  sepia: 'sepia(0.86) contrast(1.08) brightness(0.98)',
  bw: 'grayscale(1) contrast(1.2) brightness(1.02)',
  pastel: 'contrast(0.94) saturate(0.95) brightness(1.08) sepia(0.12)',
  normal: 'none'
};

const boothState = {
  stream: null,
  facingMode: 'user',
  filter: 'warm',
  capturedDataUrl: '',
  fromMemoryModal: false
};

function getBoothDateStampText() {
  const now = new Date();
  const mon = now.toLocaleDateString('en-US', { month: 'short' }).toUpperCase();
  const day = pad2(now.getDate());
  const yr = String(now.getFullYear()).slice(-2);
  return `${mon} ${day} '${yr}`;
}

function stopPhotoBoothCamera() {
  if (boothState.stream) {
    boothState.stream.getTracks().forEach((track) => track.stop());
    boothState.stream = null;
  }
  const video = document.getElementById('boothVideo');
  if (video) video.srcObject = null;
}

function applyBoothViewfinderFilter() {
  const video = document.getElementById('boothVideo');
  const stampEl = document.getElementById('boothDatePreview');
  const showStamp = document.getElementById('boothDateStampToggle').checked;
  if (video) {
    video.style.filter = BOOTH_FILTERS[boothState.filter] || 'none';
    video.classList.toggle('mirrored', boothState.facingMode === 'user');
  }
  if (stampEl) {
    stampEl.textContent = getBoothDateStampText();
    stampEl.classList.toggle('hidden', !showStamp);
  }
}

async function startPhotoBoothCamera() {
  stopPhotoBoothCamera();
  const video = document.getElementById('boothVideo');
  const capturedImg = document.getElementById('boothCapturedImg');
  const errBox = document.getElementById('boothErrorMsg');

  boothState.capturedDataUrl = '';
  errBox.classList.add('hidden');
  capturedImg.classList.add('hidden');
  video.classList.remove('hidden');
  document.getElementById('boothLiveActions').classList.remove('hidden');
  document.getElementById('boothCapturedActions').classList.add('hidden');
  applyBoothViewfinderFilter();

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    errBox.textContent = 'Camera capture is not supported in this browser. Try Chrome, Edge, or Safari over HTTPS.';
    errBox.classList.remove('hidden');
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: boothState.facingMode, width: { ideal: 1280 }, height: { ideal: 960 } },
      audio: false
    });
    boothState.stream = stream;
    video.srcObject = stream;
    await video.play().catch(() => {});
  } catch {
    errBox.textContent = 'Camera permission denied or no camera found. Please allow camera access and try again.';
    errBox.classList.remove('hidden');
  }
}

function openPhotoBooth({ fromMemoryModal = false } = {}) {
  boothState.fromMemoryModal = fromMemoryModal;
  openModal('photoBoothModal');
  startPhotoBoothCamera();
}

function snapPhotoBoothPicture() {
  const video = document.getElementById('boothVideo');
  if (!boothState.stream || !video.videoWidth) {
    return showToast('Camera is not ready yet.');
  }

  const maxDim = 1280;
  const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
  const w = Math.max(1, Math.round(video.videoWidth * scale));
  const h = Math.max(1, Math.round(video.videoHeight * scale));

  const canvas = document.getElementById('boothCaptureCanvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.save();
  ctx.filter = BOOTH_FILTERS[boothState.filter] || 'none';
  if (boothState.facingMode === 'user') {
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(video, 0, 0, w, h);
  ctx.restore();

  // Soft vintage film vignette
  const grad = ctx.createRadialGradient(w / 2, h / 2, w * 0.25, w / 2, h / 2, w * 0.72);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(30,18,10,0.22)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Instant Polaroid retro date stamp
  if (document.getElementById('boothDateStampToggle').checked) {
    const stampText = getBoothDateStampText();
    const fontSize = Math.max(18, Math.round(w * 0.028));
    ctx.save();
    ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textAlign = 'right';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
    ctx.shadowBlur = 8;
    ctx.fillStyle = '#FFB454';
    ctx.fillText(stampText, w - Math.round(w * 0.03), h - Math.round(h * 0.035));
    ctx.restore();
  }

  const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
  boothState.capturedDataUrl = dataUrl;
  stopPhotoBoothCamera();

  const capturedImg = document.getElementById('boothCapturedImg');
  capturedImg.src = dataUrl;
  capturedImg.classList.remove('hidden');
  video.classList.add('hidden');
  document.getElementById('boothDatePreview').classList.add('hidden');
  document.getElementById('boothLiveActions').classList.add('hidden');
  document.getElementById('boothCapturedActions').classList.remove('hidden');
}

function openMemoryDetail(memoryId) {
  stopMemoryMediaPlayback();
  const mem = state.memories.find((m) => m.id === memoryId);
  if (!mem) return;
  const album = state.albums.find((a) => a.id === mem.albumId);
  document.getElementById('detailCategoryLabel').textContent = (mem.category || 'MEMORY').toUpperCase();
  document.getElementById('detailTitle').textContent = mem.title;

  if (mem.isLocked) {
    const sealedCount = Number(mem.totalPhotosCount || 0);
    const sealedParts = [];
    if (sealedCount > 0) sealedParts.push(`${sealedCount} attached photo(s)`);
    if (mem.hasVideo) sealedParts.push('1 attached video');
    if (mem.hasSong) sealedParts.push('1 song');
    const sealedLabel = sealedParts.length > 0 ? `and ${sealedParts.join(' & ')} ` : '';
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
  const offset = mem.photo ? 1 : 0;
  const noteGalleryHtml = notePhotos.length > 0
    ? `
      <div class="detail-photos-section">
        <p class="detail-photos-label">Photos attached to this moment (${notePhotos.length}) · Click any photo to enlarge</p>
        <div class="detail-photos-grid">
          ${notePhotos.map((src, i) => `<img src="${escapeHtml(src)}" alt="${escapeHtml(mem.title)} photo ${i + 1}" data-memory-photo-id="${mem.id}" data-photo-index="${offset + i}" />`).join('')}
        </div>
      </div>
    `
    : '';

  const videoPlayerHtml = mem.video
    ? `<video class="detail-video-player" src="${escapeHtml(mem.video)}" controls playsinline preload="metadata"></video>`
    : '';

  let soundtrackHtml = '';
  const playable = parsePlayableSong(mem.songUrl);
  if (playable && playable.type === 'youtube') {
    soundtrackHtml = `<iframe class="bg-song-player" src="${escapeHtml(playable.embedUrl)}" allow="autoplay; encrypted-media" title="Background song"></iframe>`;
  } else if (playable && playable.type === 'audio') {
    soundtrackHtml = `<audio id="detailAudioPlayer" class="bg-song-player" src="${escapeHtml(playable.safeUrl)}" autoplay playsinline></audio>`;
  }

  document.getElementById('memoryDetailBody').innerHTML = `
    ${mem.photo ? `<img src="${escapeHtml(mem.photo)}" alt="${escapeHtml(mem.title)}" style="cursor:zoom-in;" data-memory-photo-id="${mem.id}" data-photo-index="0" />` : ''}
    ${videoPlayerHtml}
    <p class="memory-date-sub" style="font-size:12px; margin-bottom:10px;">${formatReadableDate(mem.date)}</p>
    ${soundtrackHtml}
    <p style="white-space:pre-line; font-size:14px; line-height:1.65; margin-bottom:16px;">${escapeHtml(mem.story)}</p>
    ${noteGalleryHtml}
    <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; margin-top:8px;">
      <div style="display:flex; flex-wrap:wrap; gap:8px;">
        ${album ? `<span class="tag-chip">Album: ${escapeHtml(album.name)}</span>` : ''}
        ${(mem.people || []).map((p) => `<span class="tag-chip">👤 ${escapeHtml(p)}</span>`).join('')}
      </div>
      <button type="button" class="pill-outline-btn" data-open-keepsake="${mem.id}">🖼 Download Keepsake</button>
    </div>
  `;
  openModal('memoryDetailModal');

  const audioPlayer = document.getElementById('detailAudioPlayer');
  if (audioPlayer) {
    audioPlayer.play().catch(() => {});
  }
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
    document.body.classList.add('sidebar-open');
  });
  document.getElementById('bootRetryBtn').addEventListener('click', () => checkSessionAndStart(1));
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
    stopMemoryMediaPlayback();
    stopPhotoBoothCamera();
    if (!document.getElementById('memoryMovieOverlay').classList.contains('hidden')) {
      closeMemoryMovie();
    }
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

  // Open creation modals, Memory Jar, Movie & Photo Booth triggers
  document.getElementById('memoryJarBtn').addEventListener('click', openMemoryJar);
  document.getElementById('memoriesBoothBtn').addEventListener('click', () => openPhotoBooth({ fromMemoryModal: false }));
  document.getElementById('modalOpenBoothBtn').addEventListener('click', () => openPhotoBooth({ fromMemoryModal: true }));
  document.getElementById('homeMovieBtn').addEventListener('click', () => {
    const list = state.memories.filter((m) => !m.unlockDate && !m.isLocked);
    openMemoryMovie(list, 'MEMORYBOX HIGHLIGHTS');
  });
  document.getElementById('memoriesMovieBtn').addEventListener('click', () => {
    const list = getFilteredMemories();
    const alb = activeAlbumId ? state.albums.find((a) => a.id === activeAlbumId) : null;
    openMemoryMovie(list, alb ? `ALBUM · ${alb.name}` : 'MY MEMORIES MOVIE');
  });
  document.getElementById('memoryJarAnotherBtn').addEventListener('click', openMemoryJar);
  document.getElementById('memoryJarOpenBtn').addEventListener('click', () => {
    if (!currentJarMemoryId) return;
    document.getElementById('memoryJarModal').classList.add('hidden');
    openMemoryDetail(currentJarMemoryId);
  });
  document.getElementById('quickMemoryBtn').addEventListener('click', () => openCreateMemoryModal(false));
  document.getElementById('memoriesAddBtn').addEventListener('click', () => openCreateMemoryModal(false));
  document.getElementById('newCapsuleBtn').addEventListener('click', () => openCreateMemoryModal(true));

  document.getElementById('newDiaryBtn').addEventListener('click', () => openCreateDiaryModal());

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
  document.getElementById('newReminderBtn').addEventListener('click', openCreateReminderModal);
  document.getElementById('reminderDate').addEventListener('input', updateReminderAgePreview);
  document.getElementById('reminderDate').addEventListener('change', updateReminderAgePreview);
  document.getElementById('reminderBirthDate').addEventListener('input', updateReminderAgePreview);
  document.getElementById('reminderBirthDate').addEventListener('change', updateReminderAgePreview);
  document.getElementById('reminderType').addEventListener('change', updateReminderAgePreview);
  document.getElementById('reminderPhotoTrigger').addEventListener('click', () => {
    document.getElementById('reminderPhotoFile').click();
  });
  document.getElementById('removeReminderPhotoBtn').addEventListener('click', () => {
    document.getElementById('reminderPhotoFile').value = '';
    setReminderPhotoPreview('');
  });
  document.getElementById('reminderPhotoFile').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageAsDataUrl(file, 900);
      setReminderPhotoPreview(dataUrl);
    } catch (err) {
      showToast(err.message);
      e.target.value = '';
    }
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
      const dataUrl = await compressImageAsDataUrl(file);
      pendingCoverPhotoDataUrl = dataUrl;
      setModalPhotoPreview(dataUrl, file.name);
    } catch (err) {
      pendingCoverPhotoDataUrl = '';
      showToast(err.message);
      e.target.value = '';
    }
  });
  document.getElementById('memoryPhotoUrl').addEventListener('input', (e) => {
    const val = e.target.value.trim();
    if (val) {
      pendingCoverPhotoDataUrl = '';
      setModalPhotoPreview(val);
    }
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

  // Song / audio file upload (Cloudinary) for Memory autoplay
  document.getElementById('memoryAudioTrigger').addEventListener('click', () => {
    document.getElementById('memoryAudioFile').click();
  });
  document.getElementById('memoryAudioFile').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const statusEl = document.getElementById('memoryAudioStatus');
    activeVideoUploads += 1;
    try {
      const url = await uploadMediaToCloudinary(file, statusEl, { kind: 'audio', maxMb: 25 });
      document.getElementById('memorySongUrl').value = url;
      const titleEl = document.getElementById('memorySongTitle');
      if (!titleEl.value.trim()) {
        titleEl.value = file.name.replace(/\.[^.]+$/, '');
      }
      statusEl.textContent = `Ready to autoplay: ${file.name}`;
      showToast('Song uploaded! It will play automatically when you open this memory.');
    } catch (err) {
      statusEl.textContent = err.message;
      showToast(err.message);
    } finally {
      activeVideoUploads = Math.max(0, activeVideoUploads - 1);
      e.target.value = '';
    }
  });

  // Short video uploads (Cloudinary) for Memory & Journal modals
  document.getElementById('memoryVideoTrigger').addEventListener('click', () => {
    document.getElementById('memoryVideoFile').click();
  });
  document.getElementById('removeMemoryVideoBtn').addEventListener('click', () => {
    pendingMemoryVideoUrl = '';
    document.getElementById('memoryVideoFile').value = '';
    setVideoPreview('memory', '');
  });
  document.getElementById('memoryVideoFile').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const statusEl = document.getElementById('memoryVideoStatus');
    activeVideoUploads += 1;
    try {
      const url = await uploadMediaToCloudinary(file, statusEl, { kind: 'video', maxMb: 60 });
      pendingMemoryVideoUrl = url;
      setVideoPreview('memory', url, `Uploaded: ${file.name}`);
      showToast('Video clip uploaded!');
    } catch (err) {
      pendingMemoryVideoUrl = '';
      setVideoPreview('memory', '', err.message);
      showToast(err.message);
    } finally {
      activeVideoUploads = Math.max(0, activeVideoUploads - 1);
      e.target.value = '';
    }
  });

  document.getElementById('diaryVideoTrigger').addEventListener('click', () => {
    document.getElementById('diaryVideoFile').click();
  });
  document.getElementById('removeDiaryVideoBtn').addEventListener('click', () => {
    pendingDiaryVideoUrl = '';
    document.getElementById('diaryVideoFile').value = '';
    setVideoPreview('diary', '');
  });
  document.getElementById('diaryVideoFile').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const statusEl = document.getElementById('diaryVideoStatus');
    activeVideoUploads += 1;
    try {
      const url = await uploadMediaToCloudinary(file, statusEl, { kind: 'video', maxMb: 60 });
      pendingDiaryVideoUrl = url;
      setVideoPreview('diary', url, `Uploaded: ${file.name}`);
      showToast('Video clip uploaded!');
    } catch (err) {
      pendingDiaryVideoUrl = '';
      setVideoPreview('diary', '', err.message);
      showToast(err.message);
    } finally {
      activeVideoUploads = Math.max(0, activeVideoUploads - 1);
      e.target.value = '';
    }
  });

  // Memory submit
  document.getElementById('memoryForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (activeVideoUploads > 0) {
      return showToast('Please wait for your media file to finish uploading.');
    }
    const editId = document.getElementById('memoryEditId').value;
    const existing = state.memories.find((m) => m.id === editId);
    const fileInput = document.getElementById('memoryPhotoFile');
    const urlInput = document.getElementById('memoryPhotoUrl').value.trim();

    let photo = existing ? existing.photo : '';
    if (pendingCoverPhotoDataUrl) {
      photo = pendingCoverPhotoDataUrl;
    } else if (fileInput.files && fileInput.files[0]) {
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
      video: pendingMemoryVideoUrl,
      songTitle: document.getElementById('memorySongTitle').value.trim(),
      songUrl: document.getElementById('memorySongUrl').value.trim(),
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

  // Diary submit (Create & Edit)
  document.getElementById('diaryForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (activeVideoUploads > 0) {
      return showToast('Please wait for your video clip to finish uploading.');
    }
    const editId = document.getElementById('diaryEditId').value;
    const payload = {
      date: document.getElementById('diaryDate').value,
      mood: document.getElementById('diaryMood').value,
      title: document.getElementById('diaryTitle').value.trim(),
      content: document.getElementById('diaryContent').value.trim(),
      photos: pendingDiaryPhotos,
      video: pendingDiaryVideoUrl
    };
    try {
      if (editId) {
        const { entry } = await apiRequest(`/api/diary/${editId}`, {
          method: 'PUT',
          body: payload
        });
        state.diary = state.diary.map((d) => (d.id === editId ? entry : d));
        showToast('Journal entry updated.');
      } else {
        const { entry } = await apiRequest('/api/diary', {
          method: 'POST',
          body: payload
        });
        state.diary.unshift(entry);
        showToast('Journal entry saved.');
      }
      pendingDiaryPhotos = [];
      pendingDiaryVideoUrl = '';
      closeModal('diaryModal');
      renderAll();
    } catch (err) {
      showToast(err.message);
    }
  });

  // Reminder submit (Create & Edit)
  document.getElementById('reminderForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const editId = document.getElementById('reminderEditId').value;
    const payload = {
      title: document.getElementById('reminderTitle').value.trim(),
      type: document.getElementById('reminderType').value,
      date: document.getElementById('reminderDate').value,
      birthDate: document.getElementById('reminderBirthDate').value,
      photo: pendingReminderPhotoDataUrl,
      note: document.getElementById('reminderNote').value.trim()
    };
    try {
      if (editId) {
        const { reminder } = await apiRequest(`/api/reminders/${editId}`, {
          method: 'PUT',
          body: payload
        });
        state.reminders = state.reminders.map((r) => (r.id === editId ? reminder : r));
        showToast('Special date updated.');
      } else {
        const { reminder } = await apiRequest('/api/reminders', {
          method: 'POST',
          body: payload
        });
        state.reminders.push(reminder);
        showToast('Special date saved.');
      }
      closeModal('reminderModal');
      renderAll();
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
      const selectedFile = fileInput.files[0];
      try {
        fileData = selectedFile.type.startsWith('image/')
          ? await compressImageAsDataUrl(selectedFile)
          : await readFileAsDataUrl(selectedFile, 4000000);
        fileName = selectedFile.name;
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
  document.getElementById('diaryMoodPeriod').addEventListener('change', renderDiary);
  document.getElementById('docTypeFilter').addEventListener('change', renderDocuments);

  // Mobile bottom navigation
  document.querySelectorAll('.mbn-item[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });
  const mobileQuickAddBtn = document.getElementById('mobileQuickAddBtn');
  if (mobileQuickAddBtn) {
    mobileQuickAddBtn.addEventListener('click', () => openCreateMemoryModal(false));
  }

  // Lightbox controls & keyboard navigation
  const lightboxEl = document.getElementById('photoLightbox');
  document.getElementById('lightboxCloseBtn').addEventListener('click', closeLightbox);
  lightboxEl.addEventListener('click', (e) => {
    if (e.target === lightboxEl || e.target.classList.contains('lightbox-stage')) {
      closeLightbox();
    }
  });
  document.getElementById('lightboxPrevBtn').addEventListener('click', () => {
    if (lightboxPhotos.length <= 1) return;
    lightboxIndex = (lightboxIndex - 1 + lightboxPhotos.length) % lightboxPhotos.length;
    updateLightboxView();
  });
  document.getElementById('lightboxNextBtn').addEventListener('click', () => {
    if (lightboxPhotos.length <= 1) return;
    lightboxIndex = (lightboxIndex + 1) % lightboxPhotos.length;
    updateLightboxView();
  });
  document.addEventListener('keydown', (e) => {
    if (lightboxEl.classList.contains('hidden')) return;
    if (e.key === 'Escape') closeLightbox();
    if (e.key === 'ArrowLeft' && lightboxPhotos.length > 1) {
      lightboxIndex = (lightboxIndex - 1 + lightboxPhotos.length) % lightboxPhotos.length;
      updateLightboxView();
    }
    if (e.key === 'ArrowRight' && lightboxPhotos.length > 1) {
      lightboxIndex = (lightboxIndex + 1) % lightboxPhotos.length;
      updateLightboxView();
    }
  });

  // Memory Movie Maker controls & keyboard shortcuts
  const movieOverlay = document.getElementById('memoryMovieOverlay');
  document.getElementById('movieCloseBtn').addEventListener('click', closeMemoryMovie);
  document.getElementById('moviePrevBtn').addEventListener('click', () => {
    if (movieState.slides.length === 0) return;
    movieState.index = (movieState.index - 1 + movieState.slides.length) % movieState.slides.length;
    renderMovieSlide();
  });
  document.getElementById('movieNextBtn').addEventListener('click', () => {
    if (movieState.slides.length === 0) return;
    movieState.index = (movieState.index + 1) % movieState.slides.length;
    renderMovieSlide();
  });
  document.getElementById('moviePlayPauseBtn').addEventListener('click', () => {
    movieState.playing = !movieState.playing;
    if (movieState.playing) {
      restartMovieTick();
      startMovieMusic();
    } else {
      movieState.elapsedPausedMs = Date.now() - movieState.slideStartTs;
      if (movieState.progTimerId) clearInterval(movieState.progTimerId);
      stopMovieMusic();
    }
    updateMovieMusicToggleUi();
  });
  document.getElementById('movieMuteBtn').addEventListener('click', () => {
    movieState.muted = !movieState.muted;
    if (movieState.muted) {
      stopMovieMusic();
    } else {
      startMovieMusic();
    }
    updateMovieMusicToggleUi();
  });
  document.getElementById('movieSpeedSelect').addEventListener('change', (e) => {
    movieState.durationMs = Number(e.target.value) || 5000;
    movieState.elapsedPausedMs = 0;
    restartMovieTick();
  });
  document.getElementById('moviePickMusicBtn').addEventListener('click', () => {
    document.getElementById('movieMusicFile').click();
  });
  document.getElementById('movieMusicFile').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (movieState.customObjectUrl) URL.revokeObjectURL(movieState.customObjectUrl);
    movieState.customObjectUrl = URL.createObjectURL(file);
    movieState.audioSrc = movieState.customObjectUrl;
    movieState.muted = false;
    updateMovieMusicToggleUi();
    startMovieMusic();
    showToast(`Playing movie song: ${file.name}`);
    e.target.value = '';
  });
  document.addEventListener('keydown', (e) => {
    if (movieOverlay.classList.contains('hidden')) return;
    if (e.key === 'Escape') closeMemoryMovie();
    if (e.key === ' ') {
      e.preventDefault();
      document.getElementById('moviePlayPauseBtn').click();
    }
    if (e.key === 'ArrowLeft') document.getElementById('moviePrevBtn').click();
    if (e.key === 'ArrowRight') document.getElementById('movieNextBtn').click();
  });

  // Retro Photo Booth Camera controls
  document.getElementById('closePhotoBoothBtn').addEventListener('click', () => closeModal('photoBoothModal'));
  document.getElementById('cancelPhotoBoothBtn').addEventListener('click', () => closeModal('photoBoothModal'));
  document.querySelectorAll('[data-booth-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      boothState.filter = btn.dataset.boothFilter || 'warm';
      document.querySelectorAll('[data-booth-filter]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      applyBoothViewfinderFilter();
    });
  });
  document.getElementById('boothDateStampToggle').addEventListener('change', applyBoothViewfinderFilter);
  document.getElementById('boothFlipBtn').addEventListener('click', () => {
    boothState.facingMode = boothState.facingMode === 'user' ? 'environment' : 'user';
    startPhotoBoothCamera();
  });
  document.getElementById('boothSnapBtn').addEventListener('click', snapPhotoBoothPicture);
  document.getElementById('boothRetakeBtn').addEventListener('click', startPhotoBoothCamera);
  document.getElementById('boothDownloadBtn').addEventListener('click', () => {
    if (!boothState.capturedDataUrl) return;
    const link = document.createElement('a');
    link.download = `memorybox-booth-${Date.now()}.jpg`;
    link.href = boothState.capturedDataUrl;
    link.click();
    showToast('Vintage photo saved!');
  });
  document.getElementById('boothUseBtn').addEventListener('click', () => {
    const snapped = boothState.capturedDataUrl;
    if (!snapped) return;
    stopPhotoBoothCamera();
    document.getElementById('photoBoothModal').classList.add('hidden');
    if (!boothState.fromMemoryModal) {
      openCreateMemoryModal(false);
    }
    pendingCoverPhotoDataUrl = snapped;
    document.getElementById('memoryPhotoUrl').value = '';
    setModalPhotoPreview(snapped, 'retro-photo-booth.jpg');
    showToast('Vintage photo added to your memory!');
  });

  // Polaroid Keepsake theme switcher & PNG download
  document.querySelectorAll('[data-keepsake-theme]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeKeepsakeTheme = btn.dataset.keepsakeTheme || 'classic';
      document.querySelectorAll('[data-keepsake-theme]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      if (activeKeepsakeMemory) {
        drawKeepsakeCanvas(activeKeepsakeMemory, activeKeepsakeTheme);
      }
    });
  });

  document.getElementById('downloadKeepsakePngBtn').addEventListener('click', () => {
    const canvas = document.getElementById('keepsakeCanvas');
    try {
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `memorybox-${activeKeepsakeTitle}.png`;
      link.href = dataUrl;
      link.click();
      showToast('Keepsake downloaded!');
    } catch {
      showToast('External web image URLs restrict canvas export. Upload a photo file to download as a PNG keepsake.');
    }
  });

  // Delegated card actions
  document.addEventListener('click', async (e) => {
    if (e.target.closest('[data-open-create-memory]')) {
      return openCreateMemoryModal(false);
    }

    if (e.target.closest('[data-open-create-album]')) {
      document.getElementById('albumForm').reset();
      return openModal('albumModal');
    }

    const promptBtn = e.target.closest('[data-journal-prompt]');
    if (promptBtn) {
      openCreateDiaryModal(promptBtn.dataset.journalPrompt || '');
      setTimeout(() => document.getElementById('diaryContent').focus(), 40);
      return;
    }

    const keepsakeBtn = e.target.closest('[data-open-keepsake]');
    if (keepsakeBtn) {
      return openKeepsakeModal(keepsakeBtn.dataset.openKeepsake);
    }

    const memPhotoEl = e.target.closest('[data-memory-photo-id]');
    if (memPhotoEl) {
      const mem = state.memories.find((m) => m.id === memPhotoEl.dataset.memoryPhotoId);
      const photos = getMemoryAllPhotos(mem);
      return openLightbox(photos, Number(memPhotoEl.dataset.photoIndex || 0));
    }

    const diaryPhotoEl = e.target.closest('[data-diary-photo-entry]');
    if (diaryPhotoEl) {
      const entry = state.diary.find((d) => d.id === diaryPhotoEl.dataset.diaryPhotoEntry);
      if (entry && Array.isArray(entry.photos)) {
        return openLightbox(entry.photos, Number(diaryPhotoEl.dataset.photoIndex || 0));
      }
      return;
    }

    const remPhotoEl = e.target.closest('[data-reminder-photo-id]');
    if (remPhotoEl) {
      const rem = state.reminders.find((r) => r.id === remPhotoEl.dataset.reminderPhotoId);
      if (rem && rem.photo) {
        return openLightbox([rem.photo], 0);
      }
      return;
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

    const playAlbMovieBtn = e.target.closest('[data-play-album-movie]');
    if (playAlbMovieBtn) {
      const albId = playAlbMovieBtn.dataset.playAlbumMovie;
      const alb = state.albums.find((a) => a.id === albId);
      const albMems = state.memories
        .filter((m) => m.albumId === albId && !m.unlockDate && !m.isLocked)
        .sort((a, b) => a.date.localeCompare(b.date));
      return openMemoryMovie(albMems, alb ? `ALBUM · ${alb.name}` : 'ALBUM MOVIE');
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

    const editDiaBtn = e.target.closest('[data-edit-diary]');
    if (editDiaBtn) {
      return openEditDiaryModal(editDiaBtn.dataset.editDiary);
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

    const editRemBtn = e.target.closest('[data-edit-reminder]');
    if (editRemBtn) {
      return openEditReminderModal(editRemBtn.dataset.editReminder);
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

// ---------- PWA (Installable Phone / Desktop App) ----------

let deferredInstallPrompt = null;

function updateInstallAppUi() {
  const statusEl = document.getElementById('installAppStatus');
  const btn = document.getElementById('installAppBtn');
  if (!statusEl || !btn) return;

  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  if (isStandalone) {
    statusEl.textContent = 'MemoryBox is running in full-screen app mode!';
    btn.textContent = '✓ Installed';
    btn.disabled = true;
    return;
  }

  if (deferredInstallPrompt) {
    statusEl.textContent = 'Ready to install on your Home Screen with its own MemoryBox icon.';
    btn.textContent = '📱 Install App';
  }
}

function setupPwa() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    updateInstallAppUi();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    updateInstallAppUi();
    showToast('MemoryBox installed on your Home Screen!');
  });

  const installBtn = document.getElementById('installAppBtn');
  if (installBtn) {
    installBtn.addEventListener('click', async () => {
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice.catch(() => ({ outcome: 'dismissed' }));
        deferredInstallPrompt = null;
        updateInstallAppUi();
        if (choice.outcome === 'accepted') {
          showToast('Installing MemoryBox...');
        }
      } else {
        const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent);
        showToast(
          isIos
            ? 'On iPhone/iPad: tap Share (□↑) at the bottom of Safari, then "Add to Home Screen".'
            : 'Open browser menu (⋮) and tap "Install app" or "Add to Home screen".'
        );
      }
    });
  }

  updateInstallAppUi();
}

// ---------- Init ----------

setupEvents();
setupPwa();
checkSessionAndStart();
