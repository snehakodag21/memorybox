const Album = require('../models/Album');
const Memory = require('../models/Memory');
const DiaryEntry = require('../models/DiaryEntry');
const Reminder = require('../models/Reminder');
const DocumentItem = require('../models/DocumentItem');

function pad2(num) {
  return String(num).padStart(2, '0');
}

/**
 * Seeds starter archive data for a user (optional reset or initial onboarding).
 * Always creates memories matching today's month & day in past years for "On This Day".
 */
async function seedSampleArchiveForUser(userId, { clearExisting = false } = {}) {
  if (clearExisting) {
    await Promise.all([
      Album.deleteMany({ userId }),
      Memory.deleteMany({ userId }),
      DiaryEntry.deleteMany({ userId }),
      Reminder.deleteMany({ userId }),
      DocumentItem.deleteMany({ userId })
    ]);
  }

  const now = new Date();
  const year = now.getFullYear();
  const mmdd = `${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  const todayIso = `${year}-${mmdd}`;

  const soonDate = new Date();
  soonDate.setDate(soonDate.getDate() + 5);
  const soonIso = `1999-${pad2(soonDate.getMonth() + 1)}-${pad2(soonDate.getDate())}`;

  const capsuleDate = new Date();
  capsuleDate.setDate(capsuleDate.getDate() + 30);
  const capsuleUnlockIso = `${capsuleDate.getFullYear()}-${pad2(capsuleDate.getMonth() + 1)}-${pad2(capsuleDate.getDate())}`;

  const createdAlbums = await Album.insertMany([
    {
      userId,
      name: 'College Days',
      description: 'Late-night chai, fest days, and graduation memories.',
      color: '#4f7765'
    },
    {
      userId,
      name: 'Family & Celebrations',
      description: 'Festivals, road trips, and Sunday dinners at home.',
      color: '#d97757'
    },
    {
      userId,
      name: 'Travel Diaries',
      description: 'Mountains, beaches, and spontaneous train journeys.',
      color: '#5b7297'
    }
  ]);

  const [collegeAlb, familyAlb, travelAlb] = createdAlbums;

  await Memory.insertMany([
    {
      userId,
      title: 'First Evening Coffee After Moving Cities',
      date: `${year - 1}-${mmdd}`,
      category: 'Milestone',
      albumId: collegeAlb._id.toString(),
      people: ['Riya', 'Kabir'],
      photo: 'https://images.unsplash.com/photo-1511920170033-f8396924c348?auto=format&fit=crop&w=800&q=80',
      story: 'Unpacked the last cardboard box, walked down to the corner cafe, and celebrated starting a brand-new chapter.'
    },
    {
      userId,
      title: 'Rainy Terrace Chai With Cousins',
      date: `${year - 2}-${mmdd}`,
      category: 'Family',
      albumId: familyAlb._id.toString(),
      people: ['Mom', 'Ananya'],
      photo: 'https://images.unsplash.com/photo-1529156069898-49953e39b3ac?auto=format&fit=crop&w=800&q=80',
      story: 'Unexpected evening rain turned into two hours of old childhood stories and hot pakoras on the terrace.'
    },
    {
      userId,
      title: 'Golden Hour at Chapora Fort',
      date: `${year - 1}-02-14`,
      category: 'Travel',
      albumId: travelAlb._id.toString(),
      people: ['Aarav', 'Riya'],
      photo: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=800&q=80',
      story: 'Reached the fort just before sunset. The sea breeze and orange sky made the 5 AM train totally worth it.'
    },
    {
      userId,
      title: 'Final Year Project Showcase',
      date: `${year}-05-18`,
      category: 'Milestone',
      albumId: collegeAlb._id.toString(),
      people: ['Prof. Nair', 'Kabir'],
      photo: 'https://images.unsplash.com/photo-1523580494863-6f3031224c94?auto=format&fit=crop&w=800&q=80',
      story: 'Demoed our project in front of the whole department and got our highest grade of the degree!'
    },
    {
      userId,
      title: 'Letter to Future Me',
      date: todayIso,
      category: 'Milestone',
      albumId: '',
      people: ['Future Me'],
      photo: '',
      story: 'I hope you kept building cool projects, stayed curious, and made time for the people you love!',
      unlockDate: capsuleUnlockIso
    }
  ]);

  await DiaryEntry.insertMany([
    {
      userId,
      date: todayIso,
      mood: 'Grateful',
      title: 'Building my own digital archive',
      content: 'Connected MemoryBox to MongoDB Atlas so all my memories, diary notes, and important documents stay safely backed up in my private account.'
    },
    {
      userId,
      date: `${year - 1}-11-04`,
      mood: 'Reflective',
      title: 'Slow Sunday reset',
      content: 'Cleaned my desk, called home for an hour, and wrote down three goals for the upcoming month.'
    }
  ]);

  await Reminder.insertMany([
    {
      userId,
      title: "Mom's Birthday",
      type: 'Birthday',
      date: soonIso,
      note: 'Order handmade photo book & yellow lilies.'
    },
    {
      userId,
      title: 'Parents Anniversary',
      type: 'Anniversary',
      date: '1998-06-21',
      note: 'Book dinner table at their favorite restaurant.'
    }
  ]);

  await DocumentItem.insertMany([
    {
      userId,
      title: 'Passport Copy',
      type: 'ID / Passport',
      date: `${year + 4}-08-15`,
      ref: 'P-XXXX-8921',
      note: 'Original kept in blue folder inside study drawer.'
    },
    {
      userId,
      title: 'University Degree Certificate',
      type: 'Certificate',
      date: `${year}-06-10`,
      ref: 'UNIV-2026-410',
      note: 'Scanned PDF backup stored safely.'
    }
  ]);
}

module.exports = { seedSampleArchiveForUser };
