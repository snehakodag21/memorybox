/* ==========================================================================
   MemoryBox — Full-Stack Frontend Application Logic (Phase 2)
   Connects to Express REST API & MongoDB Atlas with JWT Cookie Auth.
   ========================================================================== */

const VIEW_TITLES = {
  dashboard: 'On This Day',
  memories: 'All Memories',
  albums: 'Digital Albums',
  timeline: 'Yearly Memory Timeline',
  capsules: 'Time Capsules',
  diary: 'Personal Diary',
  reminders: 'Birthday & Anniversary Reminders',
  documents: 'Important Document Vault'
};

let currentUser = null;
let state = {
  memories: [],
  albums: [],
  diary: [],
  reminders: [],
  documents: []
};

let activeView = 'dashboard';
let activeAlbumId = null;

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
  return dt.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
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
  toast.textContent = message;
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

function getTimeGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function showAppForUser(user) {
  currentUser = user;
  const firstName = (user.name || 'Archive Owner').split(' ')[0];
  document.getElementById('personalGreeting').textContent = `${getTimeGreeting()}, ${firstName} • Personal Archive`;
  document.getElementById('currentUserName').textContent = user.name || 'Archive Owner';
  document.getElementById('currentUserEmail').textContent = user.email || '';
  document.getElementById('authGate').classList.add('hidden');
  document.getElementById('appShell').classList.remove('hidden');
  showAuthError('');
}

async function loadArchiveFromServer() {
  const data = await apiRequest('/api/archive');
  state = {
    memories: data.memories || [],
    albums: data.albums || [],
    diary: data.diary || [],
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
  const diffMs = next.getTime() - todayMid.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

function formatCountdown(days) {
  if (days === 0) return 'Today! 🎉';
  if (days === 1) return 'Tomorrow';
  return `In ${days} days`;
}

// ---------- Navigation & Modals ----------

function switchView(viewName) {
  activeView = viewName;
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewName);
  });
  document.querySelectorAll('.view').forEach((sec) => {
    sec.classList.toggle('active', sec.id === `view-${viewName}`);
  });
  document.getElementById('pageTitle').textContent = VIEW_TITLES[viewName] || 'MemoryBox';
  closeMobileSidebar();
  renderAll();
}

function openModal(modalId) {
  document.getElementById(modalId).classList.remove('hidden');
}

function closeModal(modalId) {
  document.getElementById(modalId).classList.add('hidden');
}

function closeMobileSidebar() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebarBackdrop').classList.add('hidden');
}

// ---------- Render Functions ----------

function renderAll() {
  renderHeaderDate();
  renderReminderBadge();
  renderCapsuleBadge();
  renderDashboard();
  renderMemoryFilterOptions();
  renderMemories();
  renderAlbums();
  renderTimeline();
  renderCapsules();
  renderDiary();
  renderReminders();
  renderDocuments();
}

function renderHeaderDate() {
  const now = new Date();
  const formatted = now.toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
  document.getElementById('todayDateLabel').textContent = formatted;
  document.getElementById('otdDateBadge').textContent = now.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long'
  });
}

function renderReminderBadge() {
  const soonCount = state.reminders.filter((r) => getDaysUntilNextOccurrence(r.date) <= 30).length;
  const badge = document.getElementById('upcomingReminderBadge');
  badge.textContent = String(soonCount);
  badge.classList.toggle('hidden', soonCount === 0);
}

function renderCapsuleBadge() {
  const lockedCount = state.memories.filter((m) => m.isLocked).length;
  const badge = document.getElementById('lockedCapsuleBadge');
  badge.textContent = String(lockedCount);
  badge.classList.toggle('hidden', lockedCount === 0);
}

function renderMemoryCardHtml(mem, extraBadgeHtml = '') {
  const album = state.albums.find((a) => a.id === mem.albumId);
  const peopleHtml = (mem.people || [])
    .map((p) => `<span class="person-chip">${escapeHtml(p)}</span>`)
    .join('');

  if (mem.isLocked) {
    const daysText = mem.daysUntilUnlock === 1 ? 'Unlocks tomorrow' : `Unlocks in ${mem.daysUntilUnlock} days`;
    return `
      <article class="memory-card capsule-sealed">
        <div class="capsule-seal-cover">
          <div class="capsule-seal-icon" aria-hidden="true">🔒</div>
          <strong>Time Capsule Sealed</strong>
          <span class="capsule-countdown">${escapeHtml(daysText)} • ${formatReadableDate(mem.unlockDate)}</span>
        </div>
        <div class="memory-body">
          <div class="memory-meta">
            <span>Created ${formatReadableDate(mem.date)}</span>
            <span class="tag-chip">${escapeHtml(mem.category || 'Milestone')}</span>
          </div>
          <h4 class="memory-title">${escapeHtml(mem.title)}</h4>
          <p class="memory-excerpt">This memory is locked on the server until ${formatReadableDate(mem.unlockDate)}.</p>
          <div class="people-row">
            ${album ? `<span class="tag-chip">▤ ${escapeHtml(album.name)}</span>` : ''}
            ${peopleHtml}
          </div>
        </div>
        <div class="card-actions">
          <button class="btn btn-secondary btn-sm" data-view-memory="${mem.id}">Check Status</button>
          <button class="btn btn-danger btn-sm" data-delete-memory="${mem.id}">Delete</button>
        </div>
      </article>
    `;
  }

  const mediaHtml = mem.photo
    ? `<img class="memory-photo" src="${escapeHtml(mem.photo)}" alt="${escapeHtml(mem.title)}" loading="lazy" />`
    : `<div class="memory-photo-placeholder">✦ ${escapeHtml(mem.category || 'Memory')}</div>`;

  const capsuleUnlockedBadge = mem.unlockDate
    ? `<span class="capsule-unlocked-badge">🔓 Time Capsule Unlocked (${formatReadableDate(mem.unlockDate)})</span>`
    : '';

  return `
    <article class="memory-card">
      ${mediaHtml}
      <div class="memory-body">
        ${extraBadgeHtml}
        ${capsuleUnlockedBadge}
        <div class="memory-meta">
          <span>${formatReadableDate(mem.date)}</span>
          <span class="tag-chip">${escapeHtml(mem.category || 'Everyday')}</span>
        </div>
        <h4 class="memory-title">${escapeHtml(mem.title)}</h4>
        <p class="memory-excerpt">${escapeHtml(mem.story)}</p>
        <div class="people-row">
          ${album ? `<span class="tag-chip">▤ ${escapeHtml(album.name)}</span>` : ''}
          ${peopleHtml}
        </div>
      </div>
      <div class="card-actions">
        <button class="btn btn-secondary btn-sm" data-view-memory="${mem.id}">Open</button>
        <button class="btn btn-ghost btn-sm" data-edit-memory="${mem.id}">Edit</button>
        <button class="btn btn-danger btn-sm" data-delete-memory="${mem.id}">Delete</button>
      </div>
    </article>
  `;
}

function renderDashboard() {
  const today = getTodayParts();
  const otd = getOnThisDayMemories();

  document.getElementById('statsGrid').innerHTML = `
    <div class="stat-card">
      <div class="stat-label">Saved Memories</div>
      <div class="stat-value">${state.memories.length}</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Digital Albums</div>
      <div class="stat-value">${state.albums.length}</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Diary Reflections</div>
      <div class="stat-value">${state.diary.length}</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Stored Documents</div>
      <div class="stat-value">${state.documents.length}</div>
    </div>
  `;

  const otdGrid = document.getElementById('onThisDayGrid');
  if (otd.length === 0) {
    otdGrid.innerHTML = `
      <div class="empty-state">
        No memories saved from ${pad2(today.day)}/${pad2(today.month)} in previous years yet.
        Save a memory with a past year using today's date to see it appear here automatically!
      </div>
    `;
  } else {
    otdGrid.innerHTML = otd
      .map((mem) => {
        const yearsAgo = today.year - Number(mem.date.slice(0, 4));
        const label = yearsAgo === 1 ? '1 Year Ago Today' : `${yearsAgo} Years Ago Today`;
        return renderMemoryCardHtml(mem, `<span class="otd-years-ago">✦ ${label}</span>`);
      })
      .join('');
  }

  const sortedReminders = [...state.reminders]
    .sort((a, b) => getDaysUntilNextOccurrence(a.date) - getDaysUntilNextOccurrence(b.date))
    .slice(0, 4);

  const remContainer = document.getElementById('dashboardRemindersList');
  if (sortedReminders.length === 0) {
    remContainer.innerHTML = `<p class="section-lead">No reminders added yet.</p>`;
  } else {
    remContainer.innerHTML = sortedReminders
      .map((r) => {
        const days = getDaysUntilNextOccurrence(r.date);
        return `
          <div class="compact-row">
            <div>
              <strong>${escapeHtml(r.title)}</strong>
              <div class="page-date">${escapeHtml(r.type)} • ${formatReadableDate(r.date)}</div>
            </div>
            <span class="countdown-badge ${days <= 7 ? 'soon' : ''}">${formatCountdown(days)}</span>
          </div>
        `;
      })
      .join('');
  }

  const latestDiary = [...state.diary].sort((a, b) => b.date.localeCompare(a.date))[0];
  const diaryBox = document.getElementById('dashboardDiaryPreview');
  if (!latestDiary) {
    diaryBox.innerHTML = `<p class="section-lead">No diary entries yet. Write your first reflection!</p>`;
  } else {
    diaryBox.innerHTML = `
      <div class="private-sensitive">
        <div class="memory-meta">
          <span>${formatReadableDate(latestDiary.date)}</span>
          <span class="tag-chip">${escapeHtml(latestDiary.mood)}</span>
        </div>
        <h4 class="diary-title" style="margin-top:8px;">${escapeHtml(latestDiary.title)}</h4>
        <p class="diary-text">${escapeHtml(latestDiary.content)}</p>
      </div>
    `;
  }
}

function renderMemoryFilterOptions() {
  const personSelect = document.getElementById('memoryPersonFilter');
  const currentPerson = personSelect.value;
  const peopleSet = new Set();
  state.memories.forEach((m) => (m.people || []).forEach((p) => peopleSet.add(p)));

  personSelect.innerHTML = `<option value="all">Everyone</option>` +
    Array.from(peopleSet)
      .sort()
      .map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`)
      .join('');

  if (Array.from(peopleSet).includes(currentPerson)) {
    personSelect.value = currentPerson;
  }

  const albumSelect = document.getElementById('memoryAlbum');
  const prevAlbum = albumSelect.value;
  albumSelect.innerHTML = `<option value="">No Album</option>` +
    state.albums
      .map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.name)}</option>`)
      .join('');
  if (prevAlbum) albumSelect.value = prevAlbum;
}

function renderMemories() {
  const query = document.getElementById('memorySearchInput').value.trim().toLowerCase();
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

function renderAlbums() {
  const grid = document.getElementById('albumsGrid');
  if (state.albums.length === 0) {
    grid.innerHTML = `<div class="empty-state">No albums yet. Create one to group your memories!</div>`;
    return;
  }

  grid.innerHTML = state.albums
    .map((alb) => {
      const count = state.memories.filter((m) => m.albumId === alb.id).length;
      return `
        <article class="album-card">
          <div class="album-cover" style="background: ${escapeHtml(alb.color || '#d97757')};">
            <span class="album-count">${count} ${count === 1 ? 'memory' : 'memories'}</span>
            <h3>${escapeHtml(alb.name)}</h3>
          </div>
          <div class="album-info">
            <p class="album-desc">${escapeHtml(alb.description || 'Curated memory collection.')}</p>
            <div style="display:flex; gap:8px;">
              <button class="btn btn-secondary btn-sm" style="flex:1;" data-open-album="${alb.id}">Open Album</button>
              <button class="btn btn-danger btn-sm" data-delete-album="${alb.id}">Delete</button>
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
    .map((y) => `<button class="year-pill" data-jump-year="year-${escapeHtml(y)}">${escapeHtml(y)}</button>`)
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
            ? `Sealed Time Capsule — unlocks on ${formatReadableDate(m.unlockDate)}`
            : m.story;
          return `
            <div class="timeline-entry" data-view-memory="${m.id}">
              ${thumb}
              <div style="min-width:0; flex:1;">
                <div class="memory-meta">
                  <strong>${formatReadableDate(m.date)}</strong>
                  <span class="tag-chip">${escapeHtml(m.category)}</span>
                </div>
                <h4 class="memory-title" style="margin-top:4px;">${escapeHtml(m.title)}</h4>
                <p class="memory-excerpt">${escapeHtml(excerptText)}</p>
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
        No Time Capsules yet. Click <strong>+ Seal Time Capsule</strong> to lock a letter or memory until a future date!
      </div>
    `;
    return;
  }

  grid.innerHTML = capsules.map((m) => renderMemoryCardHtml(m)).join('');
}

function renderDiary() {
  const query = document.getElementById('diarySearchInput').value.trim().toLowerCase();
  const entries = [...state.diary]
    .filter((d) => {
      if (!query) return true;
      return `${d.title} ${d.content} ${d.mood} ${d.date}`.toLowerCase().includes(query);
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const list = document.getElementById('diaryList');
  if (entries.length === 0) {
    list.innerHTML = `<div class="empty-state">No diary entries found.</div>`;
    return;
  }

  list.innerHTML = entries
    .map(
      (d) => `
      <article class="diary-card private-sensitive">
        <div class="diary-head">
          <div style="display:flex; gap:8px; align-items:center;">
            <strong>${formatReadableDate(d.date)}</strong>
            <span class="tag-chip">${escapeHtml(d.mood)}</span>
          </div>
          <button class="btn btn-danger btn-sm" data-delete-diary="${d.id}">Delete</button>
        </div>
        <h3 class="diary-title">${escapeHtml(d.title)}</h3>
        <p class="diary-text">${escapeHtml(d.content)}</p>
      </article>
    `
    )
    .join('');
}

function renderReminders() {
  const sorted = [...state.reminders].sort(
    (a, b) => getDaysUntilNextOccurrence(a.date) - getDaysUntilNextOccurrence(b.date)
  );
  const grid = document.getElementById('remindersGrid');
  if (sorted.length === 0) {
    grid.innerHTML = `<div class="empty-state">No birthday or anniversary reminders yet.</div>`;
    return;
  }

  grid.innerHTML = sorted
    .map((r) => {
      const days = getDaysUntilNextOccurrence(r.date);
      return `
        <article class="reminder-card">
          <span class="countdown-badge ${days <= 7 ? 'soon' : ''}">${formatCountdown(days)}</span>
          <h3 class="memory-title">${escapeHtml(r.title)}</h3>
          <div class="memory-meta">
            <span>${escapeHtml(r.type)}</span>
            <span>${formatReadableDate(r.date)}</span>
          </div>
          <p class="section-lead" style="font-size:0.86rem;">${escapeHtml(r.note || 'No gift notes added.')}</p>
          <div style="margin-top:auto; padding-top:8px;">
            <button class="btn btn-danger btn-sm" data-delete-reminder="${r.id}">Remove</button>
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
        ? `<a class="btn btn-secondary btn-sm" href="${d.fileData}" download="${escapeHtml(d.fileName || 'document')}">Download File</a>`
        : '';
      return `
        <article class="doc-card private-sensitive">
          <div class="memory-meta">
            <span class="tag-chip">${escapeHtml(d.type)}</span>
            <span>${d.date ? formatReadableDate(d.date) : 'No expiry'}</span>
          </div>
          <h3 class="memory-title">${escapeHtml(d.title)}</h3>
          ${d.ref ? `<p style="font-size:0.84rem;"><strong>Ref:</strong> ${escapeHtml(d.ref)}</p>` : ''}
          <p class="section-lead" style="font-size:0.85rem;">${escapeHtml(d.note || 'No extra notes.')}</p>
          <div style="display:flex; gap:8px; margin-top:auto; padding-top:8px;">
            ${downloadBtn}
            <button class="btn btn-danger btn-sm" data-delete-doc="${d.id}">Delete</button>
          </div>
        </article>
      `;
    })
    .join('');
}

// ---------- Form & Action Handlers ----------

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

function openCreateMemoryModal(defaultCapsuleMode = false) {
  document.getElementById('memoryForm').reset();
  document.getElementById('memoryEditId').value = '';
  document.getElementById('memoryDate').value = getTodayParts().iso;
  if (defaultCapsuleMode) {
    const nextMonth = new Date();
    nextMonth.setDate(nextMonth.getDate() + 30);
    document.getElementById('memoryUnlockDate').value =
      `${nextMonth.getFullYear()}-${pad2(nextMonth.getMonth() + 1)}-${pad2(nextMonth.getDate())}`;
    document.getElementById('memoryModalTitle').textContent = 'Seal a New Time Capsule';
  } else {
    document.getElementById('memoryUnlockDate').value = '';
    document.getElementById('memoryModalTitle').textContent = 'Save a New Memory';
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
  document.getElementById('memoryCategory').value = mem.category || 'Everyday';
  document.getElementById('memoryAlbum').value = mem.albumId || '';
  document.getElementById('memoryPeople').value = (mem.people || []).join(', ');
  document.getElementById('memoryUnlockDate').value = mem.unlockDate || '';
  document.getElementById('memoryPhotoUrl').value = mem.photo && mem.photo.startsWith('http') ? mem.photo : '';
  document.getElementById('memoryPhotoFile').value = '';
  document.getElementById('memoryStory').value = mem.story;
  document.getElementById('memoryModalTitle').textContent = 'Edit Memory';
  openModal('memoryModal');
}

function openMemoryDetail(memoryId) {
  const mem = state.memories.find((m) => m.id === memoryId);
  if (!mem) return;
  const album = state.albums.find((a) => a.id === mem.albumId);
  document.getElementById('detailTitle').textContent = mem.title;

  if (mem.isLocked) {
    document.getElementById('memoryDetailBody').innerHTML = `
      <div class="capsule-seal-cover" style="border-radius:14px; margin-bottom:14px;">
        <div class="capsule-seal-icon">🔒</div>
        <strong>This Time Capsule is Sealed</strong>
        <span class="capsule-countdown">Unlocks in ${mem.daysUntilUnlock} days (${formatReadableDate(mem.unlockDate)})</span>
      </div>
      <p style="color:var(--text-muted);">
        Your story and photo are safely stored in MongoDB and kept locked by the server until
        <strong>${formatReadableDate(mem.unlockDate)}</strong>.
      </p>
    `;
    return openModal('memoryDetailModal');
  }

  document.getElementById('memoryDetailBody').innerHTML = `
    ${mem.photo ? `<img src="${escapeHtml(mem.photo)}" alt="${escapeHtml(mem.title)}" />` : ''}
    <div class="memory-meta" style="margin-bottom:10px;">
      <strong>${formatReadableDate(mem.date)}</strong>
      <span class="tag-chip">${escapeHtml(mem.category)}</span>
    </div>
    <p style="white-space:pre-line; margin-bottom:14px;">${escapeHtml(mem.story)}</p>
    <div class="people-row">
      ${album ? `<span class="tag-chip">Album: ${escapeHtml(album.name)}</span>` : ''}
      ${(mem.people || []).map((p) => `<span class="person-chip">${escapeHtml(p)}</span>`).join('')}
    </div>
  `;
  openModal('memoryDetailModal');
}

function setupAuthEvents() {
  const loginTab = document.getElementById('showLoginTab');
  const signupTab = document.getElementById('showSignupTab');
  const loginForm = document.getElementById('loginForm');
  const signupForm = document.getElementById('signupForm');

  loginTab.addEventListener('click', () => {
    loginTab.classList.add('active');
    signupTab.classList.remove('active');
    loginForm.classList.remove('hidden');
    signupForm.classList.add('hidden');
    showAuthError('');
  });

  signupTab.addEventListener('click', () => {
    signupTab.classList.add('active');
    loginTab.classList.remove('active');
    signupForm.classList.remove('hidden');
    loginForm.classList.add('hidden');
    showAuthError('');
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
      showAppForUser(user);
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
    try {
      const { user } = await apiRequest('/api/auth/signup', {
        method: 'POST',
        body: { name, email, password }
      });
      showAppForUser(user);
      await loadArchiveFromServer();
      showToast('Account created! Starter archive loaded.');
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

  // Sidebar navigation
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  document.querySelectorAll('[data-jump-view]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.jumpView));
  });

  // Mobile sidebar
  document.getElementById('mobileMenuBtn').addEventListener('click', () => {
    document.getElementById('sidebar').classList.add('open');
    document.getElementById('sidebarBackdrop').classList.remove('hidden');
  });
  document.getElementById('sidebarBackdrop').addEventListener('click', closeMobileSidebar);

  // Close modal buttons
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });

  // Dark mode toggle (persisted per browser)
  const darkToggle = document.getElementById('darkModeToggle');
  const savedTheme = localStorage.getItem('memorybox_theme');
  if (savedTheme === 'dark') {
    document.body.classList.add('dark-theme');
    darkToggle.checked = true;
  }
  darkToggle.addEventListener('change', (e) => {
    const isDark = e.target.checked;
    document.body.classList.toggle('dark-theme', isDark);
    localStorage.setItem('memorybox_theme', isDark ? 'dark' : 'light');
  });

  // Privacy blur toggle
  document.getElementById('privacyBlurToggle').addEventListener('change', (e) => {
    document.body.classList.toggle('privacy-blur', e.target.checked);
  });

  // Reset demo archive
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

  // Quick open modals
  document.getElementById('quickMemoryBtn').addEventListener('click', () => openCreateMemoryModal(false));
  document.getElementById('newCapsuleBtn').addEventListener('click', () => openCreateMemoryModal(true));
  document.getElementById('quickDiaryBtn').addEventListener('click', () => {
    document.getElementById('diaryForm').reset();
    document.getElementById('diaryDate').value = getTodayParts().iso;
    openModal('diaryModal');
  });
  document.getElementById('newDiaryBtn').addEventListener('click', () => {
    document.getElementById('diaryForm').reset();
    document.getElementById('diaryDate').value = getTodayParts().iso;
    openModal('diaryModal');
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

  // Memory form submit
  document.getElementById('memoryForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const editId = document.getElementById('memoryEditId').value;
    const existing = state.memories.find((m) => m.id === editId);
    const fileInput = document.getElementById('memoryPhotoFile');
    const urlInput = document.getElementById('memoryPhotoUrl').value.trim();

    let photo = existing ? existing.photo : '';
    if (fileInput.files && fileInput.files[0]) {
      try {
        photo = await readFileAsDataUrl(fileInput.files[0]);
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
      story: document.getElementById('memoryStory').value.trim()
    };

    try {
      if (editId && existing) {
        const { memory } = await apiRequest(`/api/memories/${editId}`, {
          method: 'PUT',
          body: payload
        });
        state.memories = state.memories.map((m) => (m.id === editId ? memory : m));
        showToast('Memory updated!');
      } else {
        const { memory } = await apiRequest('/api/memories', {
          method: 'POST',
          body: payload
        });
        state.memories.unshift(memory);
        showToast('Memory saved to MongoDB!');
      }
      closeModal('memoryModal');
      renderAll();
    } catch (err) {
      showToast(err.message);
    }
  });

  // Album form submit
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
      showToast('Digital album created!');
    } catch (err) {
      showToast(err.message);
    }
  });

  // Diary form submit
  document.getElementById('diaryForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const { entry } = await apiRequest('/api/diary', {
        method: 'POST',
        body: {
          date: document.getElementById('diaryDate').value,
          mood: document.getElementById('diaryMood').value,
          title: document.getElementById('diaryTitle').value.trim(),
          content: document.getElementById('diaryContent').value.trim()
        }
      });
      state.diary.unshift(entry);
      closeModal('diaryModal');
      renderAll();
      showToast('Diary entry saved!');
    } catch (err) {
      showToast(err.message);
    }
  });

  // Reminder form submit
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
      showToast('Reminder added!');
    } catch (err) {
      showToast(err.message);
    }
  });

  // Document form submit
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
      showToast('Document stored in vault!');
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
    activeAlbumId = null;
    renderMemories();
  });

  document.getElementById('clearAlbumFilterBtn').addEventListener('click', () => {
    activeAlbumId = null;
    renderMemories();
  });

  document.getElementById('diarySearchInput').addEventListener('input', renderDiary);
  document.getElementById('docTypeFilter').addEventListener('change', renderDocuments);

  // Delegated clicks for dynamically rendered cards
  document.addEventListener('click', async (e) => {
    const viewBtn = e.target.closest('[data-view-memory]');
    if (viewBtn) return openMemoryDetail(viewBtn.dataset.viewMemory);

    const editBtn = e.target.closest('[data-edit-memory]');
    if (editBtn) return openEditMemoryModal(editBtn.dataset.editMemory);

    const delMemBtn = e.target.closest('[data-delete-memory]');
    if (delMemBtn) {
      try {
        await apiRequest(`/api/memories/${delMemBtn.dataset.deleteMemory}`, { method: 'DELETE' });
        state.memories = state.memories.filter((m) => m.id !== delMemBtn.dataset.deleteMemory);
        renderAll();
        showToast('Memory deleted.');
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
        showToast('Diary entry deleted.');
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
        showToast('Reminder removed.');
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
        showToast('Document deleted.');
      } catch (err) {
        showToast(err.message);
      }
    }
  });
}

// ---------- Init ----------

setupEvents();
checkSessionAndStart();
