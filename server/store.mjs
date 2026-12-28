// SQLite store (built into Node). Files lie next to the database as ordinary files.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';

export function sqliteStore(dir) {
  const files = join(dir, 'files');
  mkdirSync(files, { recursive: true });
  const db = new DatabaseSync(join(dir, '3drieltor.db'));
  db.exec(`
    PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, doc TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS homes (id TEXT PRIMARY KEY, ownerId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, status TEXT NOT NULL, doc TEXT NOT NULL) STRICT;
    CREATE INDEX IF NOT EXISTS homes_status ON homes(status); CREATE INDEX IF NOT EXISTS homes_owner ON homes(ownerId);
    CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, ownerId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, type TEXT NOT NULL, size INTEGER NOT NULL, createdAt INTEGER NOT NULL) STRICT;
    CREATE INDEX IF NOT EXISTS files_owner ON files(ownerId);
  `);
  const q = {
    userByEmail: db.prepare('SELECT doc FROM users WHERE email = ?'), userById: db.prepare('SELECT doc FROM users WHERE id = ?'),
    putUser: db.prepare('INSERT INTO users (id, email, doc) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET email = excluded.email, doc = excluded.doc'),
    addSession: db.prepare('INSERT INTO sessions VALUES (?, ?, ?)'), session: db.prepare('SELECT * FROM sessions WHERE id = ?'),
    dropSession: db.prepare('DELETE FROM sessions WHERE id = ?'), dropUserSessions: db.prepare('DELETE FROM sessions WHERE userId = ?'), dropOld: db.prepare('DELETE FROM sessions WHERE expires < ?'),
    home: db.prepare('SELECT doc FROM homes WHERE id = ?'), all: db.prepare('SELECT doc FROM homes'), byStatus: db.prepare('SELECT doc FROM homes WHERE status = ?'), byOwner: db.prepare('SELECT doc FROM homes WHERE ownerId = ?'),
    putHome: db.prepare('INSERT INTO homes VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET status = excluded.status, doc = excluded.doc'), dropHome: db.prepare('DELETE FROM homes WHERE id = ?'),
    addFile: db.prepare('INSERT INTO files VALUES (?, ?, ?, ?, ?)'), file: db.prepare('SELECT * FROM files WHERE id = ?'), dropFile: db.prepare('DELETE FROM files WHERE id = ?'),
    usage: db.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM files WHERE ownerId = ?'), oldFiles: db.prepare('SELECT id FROM files WHERE createdAt < ?'),
  };
  const doc = (r) => (r ? JSON.parse(r.doc) : null), docs = (l) => l.map(doc);
  const idsOf = (h) => [h.cover, h.coverDepth, ...h.rooms.flatMap((r) => [r.model, ...r.photos])].filter(Boolean);
  const dropFiles = async (ids) => {
    const used = new Set(docs(q.all.all()).flatMap(idsOf));
    for (const id of ids) if (!used.has(id)) { q.dropFile.run(id); await rm(join(files, id), { force: true }); }
  };
  return {
    userByEmail: (e) => doc(q.userByEmail.get(e)), userById: (id) => doc(q.userById.get(id)),
    addUser: (u) => { q.putUser.run(u.id, u.email, JSON.stringify(u)); }, saveUser: (u) => { q.putUser.run(u.id, u.email, JSON.stringify(u)); },
    addSession: (s) => { q.addSession.run(s.id, s.userId, s.expires); }, session: (id) => q.session.get(id) ?? null,
    dropSession: (id) => { q.dropSession.run(id); }, dropUserSessions: (id) => { q.dropUserSessions.run(id); },
    home: (id) => doc(q.home.get(id)),
    homes: ({ status, ownerId }) => docs(status ? q.byStatus.all(status) : ownerId ? q.byOwner.all(ownerId) : q.all.all()),
    saveHome: (h) => { q.putHome.run(h.id, h.ownerId, h.status, JSON.stringify(h)); },
    dropHome: async (h) => { q.dropHome.run(h.id); await dropFiles(idsOf(h)); },
    fileMeta: (id) => q.file.get(id) ?? null, filePath: (id) => join(files, id), usage: (id) => q.usage.get(id).n,
    addFile: async (m, data) => { await writeFile(join(files, m.id), data); q.addFile.run(m.id, m.ownerId, m.type, m.size, m.createdAt); },
    // Uploads that never became part of a home, and expired sessions.
    sweep: async (now = Date.now()) => { q.dropOld.run(now); await dropFiles(q.oldFiles.all(now - 2 * 86400000).map((f) => f.id)); },
    close: () => db.close(),
  };
}
