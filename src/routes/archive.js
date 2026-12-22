const crypto = require('crypto');
const express = require('express');
const mongoose = require('mongoose');
const Album = require('../models/Album');
const Memory = require('../models/Memory');
const DiaryEntry = require('../models/DiaryEntry');
const Reminder = require('../models/Reminder');
const DocumentItem = require('../models/DocumentItem');
const User = require('../models/User');
const { requireAuth, isJournalUnlockedForUser } = require('../middleware/auth');
const { seedSampleArchiveForUser } = require('../utils/seedUserArchive');

const router = express.Router();
router.use(requireAuth);

function formatDoc(doc) {
  const obj = doc.toObject ? doc.toObject() : { ...doc };
  obj.id = obj._id.toString();
  delete obj._id;
  delete obj.__v;
  delete obj.userId;
  return obj;
}

function isValidId(id) {
  return mongoose.Types.ObjectId.isValid(id);
}

function getTodayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDaysUntilDate(targetIso, todayIso) {
  if (!targetIso) return 0;
  const [ty, tm, td] = targetIso.split('-').map(Number);
  const [cy, cm, cd] = todayIso.split('-').map(Number);
  const target = new Date(ty, tm - 1, td);
  const current = new Date(cy, cm - 1, cd);
  return Math.max(0, Math.round((target.getTime() - current.getTime()) / (1000 * 60 * 60 * 24)));
}

/**
 * Formats a Memory document and enforces server-side Time Capsule sealing:
 * if unlockDate is in the future, story and photo are redacted from API responses.
 */
function formatMemory(doc) {
  const obj = formatDoc(doc);
  const todayIso = getTodayIso();
  const unlockDate = obj.unlockDate || '';
  const isLocked = Boolean(unlockDate && unlockDate > todayIso);
  const notePhotos = Array.isArray(obj.photos) ? obj.photos : [];
  const totalPhotosCount = (obj.photo ? 1 : 0) + notePhotos.length;
  const hasVideo = Boolean(obj.video);
  const hasSong = Boolean(obj.songTitle || obj.songUrl);

  if (isLocked) {
    return {
      ...obj,
      photo: '',
      photos: [],
      video: '',
      songTitle: '',
      songUrl: '',
      hasVideo,
      hasSong,
      totalPhotosCount,
      isLocked: true,
      daysUntilUnlock: getDaysUntilDate(unlockDate, todayIso)
    };
  }

  return {
    ...obj,
    photos: notePhotos,
    video: obj.video || '',
    songTitle: obj.songTitle || '',
    songUrl: obj.songUrl || '',
    hasVideo,
    hasSong,
    totalPhotosCount,
    isLocked: false,
    daysUntilUnlock: 0
  };
}

// Fetch the entire private archive for the logged-in user
router.get('/archive', async (req, res, next) => {
  try {
    const userId = req.user.id;
    const [userDoc, memories, albums, diary, reminders, documents] = await Promise.all([
      User.findById(userId).select('journalPinHash journalPinVersion').lean(),
      Memory.find({ userId }).sort({ date: -1, createdAt: -1 }),
      Album.find({ userId }).sort({ createdAt: 1 }),
      DiaryEntry.find({ userId }).sort({ date: -1, createdAt: -1 }),
      Reminder.find({ userId }).sort({ createdAt: 1 }),
      DocumentItem.find({ userId }).sort({ createdAt: -1 })
    ]);

    const hasJournalPin = Boolean(userDoc && userDoc.journalPinHash);
    const journalUnlocked = isJournalUnlockedForUser(req, userDoc);

    res.json({
      memories: memories.map(formatMemory),
      albums: albums.map(formatDoc),
      diary: journalUnlocked ? diary.map(formatDoc) : [],
      hasJournalPin,
      journalLocked: hasJournalPin && !journalUnlocked,
      diaryCount: diary.length,
      reminders: reminders.map(formatDoc),
      documents: documents.map(formatDoc)
    });
  } catch (err) {
    next(err);
  }
});

// Restore sample archive for the logged-in user
router.post('/archive/seed', async (req, res, next) => {
  try {
    await seedSampleArchiveForUser(req.user.id, { clearExisting: true });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---- Cloudinary Signed Upload (for short video clips) ----
function getCloudinaryConfig() {
  const cloudName = String(process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  const apiKey = String(process.env.CLOUDINARY_API_KEY || '').trim();
  const apiSecret = String(process.env.CLOUDINARY_API_SECRET || '').trim();
  return {
    configured: Boolean(cloudName && apiKey && apiSecret),
    cloudName,
    apiKey,
    apiSecret
  };
}

router.post('/media/signature', (req, res) => {
  const cfg = getCloudinaryConfig();
  if (!cfg.configured) {
    return res.status(503).json({
      configured: false,
      error: 'Cloudinary is not configured yet. Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in .env / Render.'
    });
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const folder = `memorybox/${req.user.id}`;
  // Parameters sorted alphabetically by key, signed with SHA-1 + API secret
  const paramsToSign = `folder=${folder}&timestamp=${timestamp}`;
  const signature = crypto
    .createHash('sha1')
    .update(`${paramsToSign}${cfg.apiSecret}`)
    .digest('hex');

  res.json({
    configured: true,
    cloudName: cfg.cloudName,
    apiKey: cfg.apiKey,
    timestamp,
    folder,
    signature
  });
});

// ---- Memories ----
function sanitizePhotosArray(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item) => typeof item === 'string' && item.trim().length > 0)
    .slice(0, 8);
}

function sanitizeHttpUrl(raw, maxLen, errorMessage) {
  const str = typeof raw === 'string' ? raw.trim() : '';
  if (!str) return '';
  if (!/^https?:\/\//i.test(str)) {
    throw new Error(errorMessage);
  }
  return str.slice(0, maxLen);
}

function sanitizeVideoUrl(raw) {
  return sanitizeHttpUrl(raw, 1000, 'Video must be uploaded via Cloudinary (HTTPS URL required).');
}

function sanitizeSongUrl(raw) {
  return sanitizeHttpUrl(raw, 500, 'Song link must start with http:// or https://.');
}

router.post('/memories', async (req, res, next) => {
  try {
    const { title, date, category, albumId, people, photo, photos, video, songTitle, songUrl, story, unlockDate, favorite } = req.body || {};
    if (!title || !date || !story) {
      return res.status(400).json({ error: 'Title, date, and story are required.' });
    }
    const cleanUnlockDate = String(unlockDate || '').trim();
    if (cleanUnlockDate && !/^\d{4}-\d{2}-\d{2}$/.test(cleanUnlockDate)) {
      return res.status(400).json({ error: 'Invalid Time Capsule unlock date format.' });
    }
    let cleanVideo = '';
    let cleanSongUrl = '';
    try {
      cleanVideo = sanitizeVideoUrl(video);
      cleanSongUrl = sanitizeSongUrl(songUrl);
    } catch (e) {
      return res.status(400).json({ error: e.message });
    }
    const created = await Memory.create({
      userId: req.user.id,
      title,
      date,
      category: category || 'Everyday',
      albumId: albumId || '',
      people: Array.isArray(people) ? people : [],
      photo: photo || '',
      photos: sanitizePhotosArray(photos),
      video: cleanVideo,
      songTitle: String(songTitle || '').trim().slice(0, 140),
      songUrl: cleanSongUrl,
      story,
      unlockDate: cleanUnlockDate,
      favorite: Boolean(favorite)
    });
    res.status(201).json({ memory: formatMemory(created) });
  } catch (err) {
    next(err);
  }
});

router.put('/memories/:id', async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid memory ID.' });
    }
    const existing = await Memory.findOne({ _id: req.params.id, userId: req.user.id });
    if (!existing) return res.status(404).json({ error: 'Memory not found.' });

    const todayIso = getTodayIso();
    if (existing.unlockDate && existing.unlockDate > todayIso) {
      return res.status(403).json({
        error: `This Time Capsule is sealed until ${existing.unlockDate} and cannot be edited.`
      });
    }

    const { title, date, category, albumId, people, photo, photos, video, songTitle, songUrl, story, unlockDate, favorite } = req.body || {};
    const cleanUnlockDate = String(unlockDate || '').trim();
    if (cleanUnlockDate && !/^\d{4}-\d{2}-\d{2}$/.test(cleanUnlockDate)) {
      return res.status(400).json({ error: 'Invalid Time Capsule unlock date format.' });
    }
    let cleanVideo = existing.video || '';
    let cleanSongUrl = existing.songUrl || '';
    try {
      if (typeof video === 'string') cleanVideo = sanitizeVideoUrl(video);
      if (typeof songUrl === 'string') cleanSongUrl = sanitizeSongUrl(songUrl);
    } catch (e) {
      return res.status(400).json({ error: e.message });
    }

    const updated = await Memory.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.id },
      {
        $set: {
          title,
          date,
          category: category || 'Everyday',
          albumId: albumId || '',
          people: Array.isArray(people) ? people : [],
          photo: photo || '',
          photos: Array.isArray(photos) ? sanitizePhotosArray(photos) : existing.photos,
          video: cleanVideo,
          songTitle: typeof songTitle === 'string' ? songTitle.trim().slice(0, 140) : existing.songTitle,
          songUrl: cleanSongUrl,
          story,
          unlockDate: cleanUnlockDate,
          favorite: typeof favorite === 'boolean' ? favorite : existing.favorite
        }
      },
      { new: true, runValidators: true }
    );
    res.json({ memory: formatMemory(updated) });
  } catch (err) {
    next(err);
  }
});

router.delete('/memories/:id', async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ error: 'Invalid memory ID.' });
    const deleted = await Memory.findOneAndDelete({ _id: req.params.id, userId: req.user.id });
    if (!deleted) return res.status(404).json({ error: 'Memory not found.' });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.patch('/memories/:id/favorite', async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ error: 'Invalid memory ID.' });
    const existing = await Memory.findOne({ _id: req.params.id, userId: req.user.id });
    if (!existing) return res.status(404).json({ error: 'Memory not found.' });
    existing.favorite = !existing.favorite;
    await existing.save();
    res.json({ memory: formatMemory(existing) });
  } catch (err) {
    next(err);
  }
});

// ---- Albums ----
router.post('/albums', async (req, res, next) => {
  try {
    const { name, description, color } = req.body || {};
    if (!name) return res.status(400).json({ error: 'Album name is required.' });
    const created = await Album.create({
      userId: req.user.id,
      name,
      description: description || '',
      color: color || '#d97757'
    });
    res.status(201).json({ album: formatDoc(created) });
  } catch (err) {
    next(err);
  }
});

router.delete('/albums/:id', async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ error: 'Invalid album ID.' });
    const deleted = await Album.findOneAndDelete({ _id: req.params.id, userId: req.user.id });
    if (!deleted) return res.status(404).json({ error: 'Album not found.' });
    await Memory.updateMany(
      { userId: req.user.id, albumId: req.params.id },
      { $set: { albumId: '' } }
    );
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---- Diary ----
async function ensureJournalUnlocked(req, res) {
  const userDoc = await User.findById(req.user.id).select('journalPinHash journalPinVersion').lean();
  if (!isJournalUnlockedForUser(req, userDoc)) {
    res.status(403).json({ error: 'Journal is locked. Enter your PIN to unlock it first.' });
    return false;
  }
  return true;
}

router.post('/diary', async (req, res, next) => {
  try {
    if (!(await ensureJournalUnlocked(req, res))) return;
    const { date, mood, title, content, photos, video } = req.body || {};
    if (!date || !title || !content) {
      return res.status(400).json({ error: 'Date, title, and content are required.' });
    }
    let cleanVideo = '';
    try {
      cleanVideo = sanitizeVideoUrl(video);
    } catch (e) {
      return res.status(400).json({ error: e.message });
    }
    const created = await DiaryEntry.create({
      userId: req.user.id,
      date,
      mood: mood || 'Grateful',
      title,
      content,
      photos: sanitizePhotosArray(photos),
      video: cleanVideo
    });
    res.status(201).json({ entry: formatDoc(created) });
  } catch (err) {
    next(err);
  }
});

router.put('/diary/:id', async (req, res, next) => {
  try {
    if (!(await ensureJournalUnlocked(req, res))) return;
    if (!isValidId(req.params.id)) return res.status(400).json({ error: 'Invalid entry ID.' });
    const { date, mood, title, content, photos, video } = req.body || {};
    if (!date || !title || !content) {
      return res.status(400).json({ error: 'Date, title, and content are required.' });
    }
    let cleanVideo = '';
    if (typeof video === 'string') {
      try {
        cleanVideo = sanitizeVideoUrl(video);
      } catch (e) {
        return res.status(400).json({ error: e.message });
      }
    }
    const updated = await DiaryEntry.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.id },
      {
        $set: {
          date,
          mood: mood || 'Grateful',
          title,
          content,
          photos: Array.isArray(photos) ? sanitizePhotosArray(photos) : [],
          video: cleanVideo
        }
      },
      { new: true, runValidators: true }
    );
    if (!updated) return res.status(404).json({ error: 'Diary entry not found.' });
    res.json({ entry: formatDoc(updated) });
  } catch (err) {
    next(err);
  }
});

router.delete('/diary/:id', async (req, res, next) => {
  try {
    if (!(await ensureJournalUnlocked(req, res))) return;
    if (!isValidId(req.params.id)) return res.status(400).json({ error: 'Invalid entry ID.' });
    const deleted = await DiaryEntry.findOneAndDelete({ _id: req.params.id, userId: req.user.id });
    if (!deleted) return res.status(404).json({ error: 'Diary entry not found.' });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---- Reminders ----
router.post('/reminders', async (req, res, next) => {
  try {
    const { title, type, date, birthDate, photo, note } = req.body || {};
    if (!title || !date) {
      return res.status(400).json({ error: 'Title and date are required.' });
    }
    const cleanBirthDate = String(birthDate || '').trim();
    if (cleanBirthDate && !/^\d{4}-\d{2}-\d{2}$/.test(cleanBirthDate)) {
      return res.status(400).json({ error: 'Invalid date of birth format.' });
    }
    const created = await Reminder.create({
      userId: req.user.id,
      title,
      type: type || 'Birthday',
      date,
      birthDate: cleanBirthDate,
      photo: typeof photo === 'string' ? photo : '',
      note: note || ''
    });
    res.status(201).json({ reminder: formatDoc(created) });
  } catch (err) {
    next(err);
  }
});

router.put('/reminders/:id', async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ error: 'Invalid reminder ID.' });
    const { title, type, date, birthDate, photo, note } = req.body || {};
    if (!title || !date) {
      return res.status(400).json({ error: 'Title and date are required.' });
    }
    const cleanBirthDate = String(birthDate || '').trim();
    if (cleanBirthDate && !/^\d{4}-\d{2}-\d{2}$/.test(cleanBirthDate)) {
      return res.status(400).json({ error: 'Invalid date of birth format.' });
    }
    const updateSet = {
      title,
      type: type || 'Birthday',
      date,
      birthDate: cleanBirthDate,
      note: note || ''
    };
    if (typeof photo === 'string') {
      updateSet.photo = photo;
    }
    const updated = await Reminder.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.id },
      { $set: updateSet },
      { new: true, runValidators: true }
    );
    if (!updated) return res.status(404).json({ error: 'Reminder not found.' });
    res.json({ reminder: formatDoc(updated) });
  } catch (err) {
    next(err);
  }
});

router.delete('/reminders/:id', async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ error: 'Invalid reminder ID.' });
    const deleted = await Reminder.findOneAndDelete({ _id: req.params.id, userId: req.user.id });
    if (!deleted) return res.status(404).json({ error: 'Reminder not found.' });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---- Documents ----
router.post('/documents', async (req, res, next) => {
  try {
    const { title, type, date, ref, note, fileData, fileName } = req.body || {};
    if (!title) return res.status(400).json({ error: 'Document title is required.' });
    const created = await DocumentItem.create({
      userId: req.user.id,
      title,
      type: type || 'Other',
      date: date || '',
      ref: ref || '',
      note: note || '',
      fileData: fileData || '',
      fileName: fileName || ''
    });
    res.status(201).json({ document: formatDoc(created) });
  } catch (err) {
    next(err);
  }
});

router.delete('/documents/:id', async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ error: 'Invalid document ID.' });
    const deleted = await DocumentItem.findOneAndDelete({ _id: req.params.id, userId: req.user.id });
    if (!deleted) return res.status(404).json({ error: 'Document not found.' });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
