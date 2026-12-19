const express = require('express');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const {
  signAuthToken,
  setAuthCookie,
  clearAuthCookie,
  signJournalUnlockToken,
  setJournalUnlockCookie,
  clearJournalUnlockCookie,
  requireAuth
} = require('../middleware/auth');
const { seedSampleArchiveForUser } = require('../utils/seedUserArchive');

const router = express.Router();

router.post('/signup', async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const recoveryQuestion = String(req.body?.recoveryQuestion || '').trim();
    const recoveryAnswer = String(req.body?.recoveryAnswer || '').trim().toLowerCase();

    if (!name || name.length < 2) {
      return res.status(400).json({ error: 'Please enter your name (at least 2 characters).' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    }

    const existing = await User.findOne({ email }).lean();
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const recoveryAnswerHash = recoveryQuestion && recoveryAnswer
      ? await bcrypt.hash(recoveryAnswer, 10)
      : '';
    const user = await User.create({
      name,
      email,
      passwordHash,
      recoveryQuestion: recoveryAnswerHash ? recoveryQuestion : '',
      recoveryAnswerHash
    });

    // Give new users starter sample memories (including "On This Day" examples)
    await seedSampleArchiveForUser(user._id);

    const token = signAuthToken(user);
    setAuthCookie(res, token);

    return res.status(201).json({
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        hasRecoveryQuestion: Boolean(recoveryAnswerHash),
        recoveryQuestion: user.recoveryQuestion
      }
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = signAuthToken(user);
    setAuthCookie(res, token);

    return res.json({
      user: { id: user._id.toString(), name: user.name, email: user.email }
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/logout', (_req, res) => {
  clearAuthCookie(res);
  clearJournalUnlockCookie(res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const userDoc = await User.findById(req.user.id)
      .select('journalPinHash recoveryQuestion recoveryAnswerHash')
      .lean();
    res.json({
      user: {
        ...req.user,
        hasJournalPin: Boolean(userDoc && userDoc.journalPinHash),
        hasRecoveryQuestion: Boolean(userDoc && userDoc.recoveryAnswerHash),
        recoveryQuestion: userDoc?.recoveryQuestion || ''
      }
    });
  } catch (err) {
    next(err);
  }
});

// ---- Forgot Password & Recovery Question Endpoints ----
router.post('/recovery-question', requireAuth, async (req, res, next) => {
  try {
    const currentPassword = String(req.body?.currentPassword || '');
    const question = String(req.body?.question || '').trim();
    const answer = String(req.body?.answer || '').trim().toLowerCase();

    if (!question || question.length < 5) {
      return res.status(400).json({ error: 'Please choose or enter a security question.' });
    }
    if (!answer || answer.length < 2) {
      return res.status(400).json({ error: 'Security answer must be at least 2 characters.' });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ error: 'Account not found.' });

    const valid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: 'Current account password is incorrect.' });
    }

    user.recoveryQuestion = question;
    user.recoveryAnswerHash = await bcrypt.hash(answer, 10);
    await user.save();

    res.json({ ok: true, hasRecoveryQuestion: true, recoveryQuestion: user.recoveryQuestion });
  } catch (err) {
    next(err);
  }
});

router.post('/forgot-password/question', async (req, res, next) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email) return res.status(400).json({ error: 'Please enter your email address.' });

    const user = await User.findOne({ email }).select('recoveryQuestion recoveryAnswerHash').lean();
    if (!user || !user.recoveryAnswerHash || !user.recoveryQuestion) {
      return res.status(404).json({
        error: 'No recovery question is set up for this email. Set one in Settings while signed in.'
      });
    }

    res.json({ question: user.recoveryQuestion });
  } catch (err) {
    next(err);
  }
});

router.post('/forgot-password/reset', async (req, res, next) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const answer = String(req.body?.answer || '').trim().toLowerCase();
    const newPassword = String(req.body?.newPassword || '');

    if (!email || !answer) {
      return res.status(400).json({ error: 'Email and security answer are required.' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters long.' });
    }

    const user = await User.findOne({ email });
    if (!user || !user.recoveryAnswerHash) {
      return res.status(400).json({ error: 'Password recovery is not configured for this account.' });
    }

    const ok = await bcrypt.compare(answer, user.recoveryAnswerHash);
    if (!ok) {
      return res.status(401).json({ error: 'Security answer does not match.' });
    }

    user.passwordHash = await bcrypt.hash(newPassword, 10);
    await user.save();

    const token = signAuthToken(user);
    setAuthCookie(res, token);

    res.json({
      user: { id: user._id.toString(), name: user.name, email: user.email }
    });
  } catch (err) {
    next(err);
  }
});

// ---- Journal PIN Lock Endpoints ----
function isValidPin(pin) {
  return /^\d{4,6}$/.test(String(pin || '').trim());
}

router.post('/journal-pin', requireAuth, async (req, res, next) => {
  try {
    const pin = String(req.body?.pin || '').trim();
    const currentPin = String(req.body?.currentPin || '').trim();

    if (!isValidPin(pin)) {
      return res.status(400).json({ error: 'Journal PIN must be 4 to 6 digits.' });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ error: 'Account not found.' });

    if (user.journalPinHash) {
      const ok = await bcrypt.compare(currentPin, user.journalPinHash);
      if (!ok) {
        return res.status(401).json({ error: 'Current PIN is incorrect.' });
      }
    }

    user.journalPinHash = await bcrypt.hash(pin, 10);
    user.journalPinVersion = (user.journalPinVersion || 0) + 1;
    await user.save();

    setJournalUnlockCookie(res, signJournalUnlockToken(user._id, user.journalPinVersion));
    res.json({ ok: true, hasJournalPin: true });
  } catch (err) {
    next(err);
  }
});

router.delete('/journal-pin', requireAuth, async (req, res, next) => {
  try {
    const currentPin = String(req.body?.currentPin || '').trim();
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ error: 'Account not found.' });

    if (user.journalPinHash) {
      const ok = await bcrypt.compare(currentPin, user.journalPinHash);
      if (!ok) {
        return res.status(401).json({ error: 'Current PIN is incorrect.' });
      }
    }

    user.journalPinHash = '';
    user.journalPinVersion = (user.journalPinVersion || 0) + 1;
    await user.save();

    clearJournalUnlockCookie(res);
    res.json({ ok: true, hasJournalPin: false });
  } catch (err) {
    next(err);
  }
});

router.post('/journal-unlock', requireAuth, async (req, res, next) => {
  try {
    const pin = String(req.body?.pin || '').trim();
    const user = await User.findById(req.user.id).select('journalPinHash journalPinVersion').lean();
    if (!user) return res.status(404).json({ error: 'Account not found.' });
    if (!user.journalPinHash) {
      return res.json({ ok: true, unlocked: true });
    }

    const ok = await bcrypt.compare(pin, user.journalPinHash);
    if (!ok) {
      return res.status(401).json({ error: 'Incorrect Journal PIN.' });
    }

    setJournalUnlockCookie(res, signJournalUnlockToken(user._id, user.journalPinVersion));
    res.json({ ok: true, unlocked: true });
  } catch (err) {
    next(err);
  }
});

router.post('/journal-lock', requireAuth, (_req, res) => {
  clearJournalUnlockCookie(res);
  res.json({ ok: true, locked: true });
});

router.post('/journal-pin/reset', requireAuth, async (req, res, next) => {
  try {
    const accountPassword = String(req.body?.accountPassword || '');
    const newPin = String(req.body?.newPin || '').trim();

    if (!accountPassword) {
      return res.status(400).json({ error: 'Please enter your account password.' });
    }
    if (newPin && !isValidPin(newPin)) {
      return res.status(400).json({ error: 'New PIN must be 4 to 6 digits (or leave empty to remove lock).' });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ error: 'Account not found.' });

    const ok = await bcrypt.compare(accountPassword, user.passwordHash);
    if (!ok) {
      return res.status(401).json({ error: 'Incorrect account password.' });
    }

    if (newPin) {
      user.journalPinHash = await bcrypt.hash(newPin, 10);
      user.journalPinVersion = (user.journalPinVersion || 0) + 1;
      await user.save();
      setJournalUnlockCookie(res, signJournalUnlockToken(user._id, user.journalPinVersion));
      return res.json({ ok: true, hasJournalPin: true });
    }

    user.journalPinHash = '';
    user.journalPinVersion = (user.journalPinVersion || 0) + 1;
    await user.save();
    clearJournalUnlockCookie(res);
    return res.json({ ok: true, hasJournalPin: false });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
