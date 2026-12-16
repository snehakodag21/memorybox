# MemoryBox — Personal Digital Memory & Life Archive

A full-stack private digital archive to save life memories with photos, organize digital albums, track birthdays & anniversaries, keep a personal diary, store important documents, and revisit moments with an automatic **"On This Day"** feature and **Yearly Timeline**.

## Tech Stack

- **Frontend:** HTML5, CSS3, Vanilla JavaScript (`public/`)
- **Backend:** Node.js, Express.js (`server.js`, `src/routes/`, `src/middleware/`)
- **Database:** MongoDB Atlas with Mongoose ODM (`src/models/`)
- **Authentication:** JWT (`HttpOnly` cookies) & `bcryptjs` password hashing

## Folder Structure

```text
memorybox/
├── public/
│   ├── index.html             # Auth screen, dashboard, 7 archive views, modals
│   ├── styles.css             # Warm archive theme, timeline, privacy blur
│   └── app.js                 # Frontend state & REST API integration
├── src/
│   ├── config/db.js           # MongoDB connection helper
│   ├── middleware/auth.js     # JWT cookie verification middleware
│   ├── models/                # User, Memory, Album, DiaryEntry, Reminder, DocumentItem
│   ├── routes/
│   │   ├── auth.js            # /api/auth/signup, /login, /logout, /me
│   │   └── archive.js         # /api/archive, /memories, /albums, /diary, /reminders, /documents
│   └── utils/seedUserArchive.js
├── server.js                  # Express server entry point (Port 4000)
├── .env.example
└── package.json
```

## How to Run

1. Install dependencies:
   ```bat
   npm install
   ```
2. Configure `.env` (copy from `.env.example` and set `MONGODB_URI` and `JWT_SECRET`).
3. Start the server:
   ```bat
   npm start
   ```
4. Open `http://localhost:4000` in your browser and click **Create Account** to get started!
