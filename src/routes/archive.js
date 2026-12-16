const express = require('express');
const mongoose = require('mongoose');
const Album = require('../models/Album');
const Memory = require('../models/Memory');
const DiaryEntry = require('../models/DiaryEntry');
const Reminder = require('../models/Reminder');
const DocumentItem = require('../models/DocumentItem');
const { requireAuth } = require('../middleware/auth');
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

// Fetch the entire private archive for the logged-in user
router.get('/archive', async (req, res, next) => {
  try {
    const userId = req.user.id;
    const [memories, albums, diary, reminders, documents] = await Promise.all([
      Memory.find({ userId }).sort({ date: -1, createdAt: -1 }),
      Album.find({ userId }).sort({ createdAt: 1 }),
      DiaryEntry.find({ userId }).sort({ date: -1, createdAt: -1 }),
      Reminder.find({ userId }).sort({ createdAt: 1 }),
      DocumentItem.find({ userId }).sort({ createdAt: -1 })
    ]);

    res.json({
      memories: memories.map(formatDoc),
      albums: albums.map(formatDoc),
      diary: diary.map(formatDoc),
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

// ---- Memories ----
router.post('/memories', async (req, res, next) => {
  try {
    const { title, date, category, albumId, people, photo, story } = req.body || {};
    if (!title || !date || !story) {
      return res.status(400).json({ error: 'Title, date, and story are required.' });
    }
    const created = await Memory.create({
      userId: req.user.id,
      title,
      date,
      category: category || 'Everyday',
      albumId: albumId || '',
      people: Array.isArray(people) ? people : [],
      photo: photo || '',
      story
    });
    res.status(201).json({ memory: formatDoc(created) });
  } catch (err) {
    next(err);
  }
});

router.put('/memories/:id', async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid memory ID.' });
    }
    const { title, date, category, albumId, people, photo, story } = req.body || {};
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
          story
        }
      },
      { new: true, runValidators: true }
    );
    if (!updated) return res.status(404).json({ error: 'Memory not found.' });
    res.json({ memory: formatDoc(updated) });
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
router.post('/diary', async (req, res, next) => {
  try {
    const { date, mood, title, content } = req.body || {};
    if (!date || !title || !content) {
      return res.status(400).json({ error: 'Date, title, and content are required.' });
    }
    const created = await DiaryEntry.create({
      userId: req.user.id,
      date,
      mood: mood || 'Grateful',
      title,
      content
    });
    res.status(201).json({ entry: formatDoc(created) });
  } catch (err) {
    next(err);
  }
});

router.delete('/diary/:id', async (req, res, next) => {
  try {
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
    const { title, type, date, note } = req.body || {};
    if (!title || !date) {
      return res.status(400).json({ error: 'Title and date are required.' });
    }
    const created = await Reminder.create({
      userId: req.user.id,
      title,
      type: type || 'Birthday',
      date,
      note: note || ''
    });
    res.status(201).json({ reminder: formatDoc(created) });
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
