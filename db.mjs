import initSqlJs from 'sql.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = path.join(__dirname, 'bookmarks.db');

let db = null;
let SQL = null;

// 初始化数据库（异步，首次调用时加载 WASM）
export async function getDb() {
  if (db) return db;

  SQL = await initSqlJs();

  // 从磁盘加载已有数据库，没有则创建
  if (fs.existsSync(DB_PATH)) {
    const buffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(buffer);
  } else {
    db = new SQL.Database();
  }

  db.run('PRAGMA journal_mode = OFF'); // sql.js 不需要 WAL
  db.run('PRAGMA foreign_keys = ON');
  initTables();
  return db;
}

function initTables() {
  db.run(`
    CREATE TABLE IF NOT EXISTS bookmarks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      url TEXT NOT NULL UNIQUE,
      title TEXT,
      description TEXT,
      full_text TEXT,
      screenshot TEXT,
      tags TEXT DEFAULT '[]',
      is_archived INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT DEFAULT (datetime('now', 'localtime'))
    )
  `);
  db.run('CREATE INDEX IF NOT EXISTS idx_bookmarks_url ON bookmarks(url)');
  db.run('CREATE INDEX IF NOT EXISTS idx_bookmarks_created ON bookmarks(created_at)');
  saveDb();
}

// 持久化到磁盘
function saveDb() {
  if (!db) return;
  const data = db.export();
  const buffer = Buffer.from(data);
  fs.writeFileSync(DB_PATH, buffer);
}

// ---------- 增删改查 ----------

export function insertBookmark({ url, title, description, full_text, screenshot, tags }) {
  const existing = getBookmarkByUrl(url);
  if (existing) {
    // 更新
    db.run(
      `UPDATE bookmarks SET title = ?, description = ?, full_text = ?,
       screenshot = COALESCE(?, screenshot), tags = ?, updated_at = datetime('now', 'localtime')
       WHERE url = ?`,
      [title || '', description || '', full_text || '', screenshot || null, JSON.stringify(tags || []), url]
    );
    saveDb();
    return getBookmarkByUrl(url);
  }

  db.run(
    `INSERT INTO bookmarks (url, title, description, full_text, screenshot, tags)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [url, title || '', description || '', full_text || '', screenshot || null, JSON.stringify(tags || [])]
  );
  saveDb();

  // 直接用 URL 查回刚插入的记录
  return getBookmarkByUrl(url);
}

export function getBookmarkByUrl(url) {
  const stmt = db.prepare('SELECT * FROM bookmarks WHERE url = ?');
  stmt.bind([url]);
  if (stmt.step()) {
    const obj = rowToObject(stmt);
    stmt.free();
    return obj;
  }
  stmt.free();
  return null;
}

export function getBookmarkById(id) {
  const stmt = db.prepare('SELECT * FROM bookmarks WHERE id = ?');
  stmt.bind([id]);
  if (stmt.step()) {
    const obj = rowToObject(stmt);
    stmt.free();
    return obj;
  }
  stmt.free();
  return null;
}

export function listBookmarks({ search, tag, page = 1, limit = 50 } = {}) {
  const conditions = [];
  const params = [];

  if (search) {
    conditions.push('(title LIKE ? OR description LIKE ? OR full_text LIKE ?)');
    const kw = `%${search}%`;
    params.push(kw, kw, kw);
  }
  if (tag) {
    conditions.push('tags LIKE ?');
    params.push(`%"${tag}"%`);
  }

  const where = conditions.length > 0 ? 'WHERE ' + conditions.join(' AND ') : '';
  const offset = (page - 1) * limit;

  // 查询总数
  const countStmt = db.prepare(`SELECT COUNT(*) as count FROM bookmarks ${where}`);
  countStmt.bind(params);
  let total = 0;
  if (countStmt.step()) {
    total = countStmt.getAsObject().count;
  }
  countStmt.free();

  // 查询数据
  const rows = [];
  const stmt = db.prepare(
    `SELECT * FROM bookmarks ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`
  );
  stmt.bind([...params, limit, offset]);
  while (stmt.step()) {
    rows.push(rowToObject(stmt));
  }
  stmt.free();

  return {
    items: rows.map(r => ({ ...r, tags: JSON.parse(r.tags || '[]') })),
    total,
    page,
    totalPages: Math.ceil(total / limit),
  };
}

export function deleteBookmark(id) {
  db.run('DELETE FROM bookmarks WHERE id = ?', [id]);
  saveDb();
}

export function updateBookmark(id, fields) {
  const sets = [];
  const params = [];
  for (const [k, v] of Object.entries(fields)) {
    if (k === 'tags') {
      sets.push('tags = ?');
      params.push(JSON.stringify(v));
    } else if (['title', 'description', 'full_text', 'screenshot', 'is_archived'].includes(k)) {
      sets.push(`${k} = ?`);
      params.push(v);
    }
  }
  if (sets.length === 0) return getBookmarkById(id);
  sets.push("updated_at = datetime('now', 'localtime')");
  params.push(id);
  db.run(`UPDATE bookmarks SET ${sets.join(', ')} WHERE id = ?`, params);
  saveDb();
  return getBookmarkById(id);
}

export function getAllTags() {
  const rows = [];
  const stmt = db.prepare('SELECT tags FROM bookmarks');
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();

  const tagSet = new Set();
  for (const r of rows) {
    try {
      const tags = JSON.parse(r.tags || '[]');
      tags.forEach(t => tagSet.add(t));
    } catch { /* skip */ }
  }
  return [...tagSet].sort();
}

// 关闭数据库
export function closeDb() {
  if (db) {
    saveDb();
    db.close();
    db = null;
  }
}

// ---------- 辅助：Statement → 对象 ----------
function rowToObject(stmt) {
  const columns = stmt.getColumnNames();
  const values = stmt.get();
  const obj = {};
  columns.forEach((col, i) => {
    obj[col] = values[i];
  });
  // 注意：不在这里 free，由调用方负责释放
  return obj;
}
