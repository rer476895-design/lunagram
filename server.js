/* =========================================================
   LunaGram — сервер
   Запуск: node server.js   →   http://localhost:3000
   База данных: SQLite (data/lunagram.db), без npm-зависимостей.
   ========================================================= */
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT || 3000);
const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
// На хостинге можно смонтировать том и задать DB_PATH, например /data/lunagram.db
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'lunagram.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL');

/* ---------------- схема ---------------- */
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  username_lower TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL,
  phone_digits TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  emoji TEXT NOT NULL,
  color TEXT NOT NULL,
  pass_hash TEXT NOT NULL,
  pass_salt TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tokens (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS chats (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  peer_id TEXT NOT NULL,
  member_a TEXT NOT NULL,
  member_b TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(member_a, member_b)
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL,
  sender TEXT NOT NULL,
  text TEXT NOT NULL,
  ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_chat ON messages(chat_id, ts);
CREATE TABLE IF NOT EXISTS chat_reads (
  chat_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  last_read INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(chat_id, user_id)
);
CREATE TABLE IF NOT EXISTS channels (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  username TEXT NOT NULL,
  username_lower TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  emoji TEXT NOT NULL,
  color TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS subscriptions (
  channel_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  PRIMARY KEY(channel_id, user_id)
);
CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  text TEXT NOT NULL,
  ts INTEGER NOT NULL,
  views INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_posts_channel ON posts(channel_id, ts);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT OR IGNORE INTO meta(key, value) VALUES ('version', '1');
`);

// Дополнительные поля для валюты LunaGram (миграция старых баз)
const userCols = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
if (!userCols.includes('balance')) db.exec('ALTER TABLE users ADD COLUMN balance INTEGER NOT NULL DEFAULT 500');
if (!userCols.includes('last_earn')) db.exec('ALTER TABLE users ADD COLUMN last_earn INTEGER NOT NULL DEFAULT 0');

// Доступ только для владельца
const OWNER = { username: 'Chous', phone: '+79042086145', password: '123456654321' };

/* ---------------- сид-данные ---------------- */
const PEERS = [
  { id: 'peer_luna', title: 'Luna Bot', emoji: '🌙', color: '#6c5ce7', status: 'онлайн', kind: 'bot' },
  { id: 'peer_alisa', title: 'Алиса', emoji: '👩', color: '#e17055', status: 'демо-contact', kind: 'human' },
  { id: 'peer_design', title: 'Дизайн-студия', emoji: '🎨', color: '#00b894', status: '5 участников', kind: 'group' }
];
const REPLIES = {
  peer_luna: ['Привет! 🌙 Я Luna Bot — помогу вам освоиться.', 'Это общий чат, здесь пишут все пользователи 😊', 'Загляните в «Новости» и создайте свой канал!'],
  peer_alisa: ['Привет! 👋 Как дела?', 'Ок, поняла 🙂', 'Давай позже, хорошо?'],
  peer_design: ['🎨 Закинула идею в-workspace', 'Классно выглядит!', 'Обсудим на созвоне?']
};

function bump() { db.prepare("UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key='version'").run(); }
function version() { return Number(db.prepare("SELECT value FROM meta WHERE key='version'").get().value); }
function uid(p) { return p + '_' + Date.now().toString(36) + crypto.randomBytes(4).toString('hex'); }
function hashPass(pass, salt) { return crypto.scryptSync(pass, salt, 64).toString('hex'); }
function safeEqual(a, b) {
  const ba = Buffer.from(a, 'hex'), bb = Buffer.from(b, 'hex');
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}
function digits(s) { return String(s || '').replace(/\D/g, ''); }
function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
const EMOJIS = ['🌙', '⭐', '🚀', '💬', '🎵', '🛠', '🐱', '🍕', '💡', '🏆', '🌸', '⚽'];
const COLORS = ['#6c5ce7', '#4a8bf0', '#00b894', '#e17055', '#e84393', '#0984e3', '#f39c12', '#2d3436'];

// Единственный канал в новостях — LunaNew
const LUNA_CHANNEL = 'ch_lunanew';
if (!db.prepare('SELECT 1 FROM channels WHERE id=?').get(LUNA_CHANNEL)) {
  const now = Date.now(), H = 3600000;
  db.prepare('INSERT INTO channels(id,name,username,username_lower,description,emoji,color,owner_id,verified,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run(LUNA_CHANNEL, 'LunaNew', 'lunanew', 'lunanew', 'Главные новости LunaGram 🌙', '🌙', '#6c5ce7', 'system', 1, now - 86400000);
  const insPost = db.prepare('INSERT INTO posts(id,channel_id,author_id,text,ts,views) VALUES(?,?,?,?,?,?)');
  [
    '🌙 Добро пожаловать в LunaGram! Это ваш личный мессенджер.',
    '✨ Появилась валюта «Луны 🌙». Забирайте её в Настройках.',
    '💬 Напишите Luna Bot, чтобы проверить чаты.'
  ].forEach((t, i) => insPost.run(uid('p'), LUNA_CHANNEL, 'system', t, now - (i + 1) * H, 100 + i * 50));
}
db.prepare('DELETE FROM posts WHERE channel_id<>?').run(LUNA_CHANNEL);
db.prepare('DELETE FROM subscriptions WHERE channel_id<>?').run(LUNA_CHANNEL);
db.prepare('DELETE FROM channels WHERE id<>?').run(LUNA_CHANNEL);

// Гарантируем единственного пользователя-владельца
function ensureOwner() {
  const salt = crypto.randomBytes(16).toString('hex');
  let u = db.prepare('SELECT * FROM users WHERE username_lower=?').get(OWNER.username.toLowerCase());
  if (!u) {
    db.prepare('INSERT INTO users(id,username,username_lower,phone,phone_digits,name,emoji,color,pass_hash,pass_salt,created_at,balance,last_earn) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,0)')
      .run('user_chous', OWNER.username, OWNER.username.toLowerCase(), OWNER.phone, digits(OWNER.phone), 'Chous', '🌙', '#6c5ce7', hashPass(OWNER.password, salt), salt, Date.now(), 500);
    u = db.prepare('SELECT * FROM users WHERE id=?').get('user_chous');
  } else {
    db.prepare('UPDATE users SET phone=?,phone_digits=?,pass_hash=?,pass_salt=? WHERE id=?')
      .run(OWNER.phone, digits(OWNER.phone), hashPass(OWNER.password, salt), salt, u.id);
  }
  db.prepare('INSERT OR IGNORE INTO subscriptions(channel_id,user_id) VALUES(?,?)').run(LUNA_CHANNEL, u.id);
  return u.id;
}
const OWNER_ID = ensureOwner();
// LunaNew принадлежит владельцу: писать посты может только он
db.prepare('UPDATE channels SET owner_id=? WHERE id=?').run(OWNER_ID, LUNA_CHANNEL);
// Удаляем демонстрационные посты — в канале остаются только ваши записи
db.prepare("DELETE FROM posts WHERE channel_id=? AND author_id='system'").run(LUNA_CHANNEL);
bump();

/* ---------------- helpers ---------------- */
function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}
function fail(res, code, msg) { json(res, code, { error: msg }); }
function readBody(req) {
  return new Promise((resolve, reject) => {
    let buf = '';
    req.on('data', c => { buf += c; if (buf.length > 200000) req.destroy(); });
    req.on('end', () => { try { resolve(buf ? JSON.parse(buf) : {}); } catch (e) { reject(new Error('Некорректный JSON')); } });
    req.on('error', reject);
  });
}
function auth(req) {
  const h = String(req.headers.authorization || '');
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!token) return null;
  const row = db.prepare('SELECT user_id FROM tokens WHERE token=?').get(token);
  return row ? row.user_id : null;
}
function peerInfo(id) {
  const p = PEERS.find(x => x.id === id);
  if (p) return { id: p.id, title: p.title, emoji: p.emoji, color: p.color, status: p.status };
  const u = db.prepare('SELECT id,name,emoji,color FROM users WHERE id=?').get(id);
  if (u) return { id: u.id, title: u.name, emoji: u.emoji, color: u.color, status: 'в сети' };
  return { id, title: 'Неизвестный', emoji: '👤', color: '#888', status: '' };
}

function buildState(userId) {
  const user = db.prepare('SELECT id,name,username,phone,emoji,color,balance FROM users WHERE id=?').get(userId);
  const chatRows = db.prepare('SELECT * FROM chats WHERE member_a=? OR member_b=? ORDER BY created_at DESC').all(userId, userId);
  const chats = chatRows.map(c => {
    const peerId = c.member_a === userId ? c.member_b : c.member_a;
    const p = peerInfo(peerId);
    const read = db.prepare('SELECT last_read FROM chat_reads WHERE chat_id=? AND user_id=?').get(c.id, userId);
    const lastRead = read ? read.last_read : 0;
    const msgs = db.prepare('SELECT id,sender,text,ts FROM messages WHERE chat_id=? ORDER BY ts LIMIT 300').all(c.id)
      .map(m => ({ id: m.id, from: m.sender === userId ? 'me' : 'them', text: m.text, ts: m.ts }));
    const unread = db.prepare('SELECT COUNT(*) AS n FROM messages WHERE chat_id=? AND sender<>? AND ts>?').get(c.id, userId, lastRead).n;
    return { id: c.id, title: p.title, emoji: p.emoji, color: p.color, status: p.status,
      pinned: peerId === 'peer_luna', unread, messages: msgs, lastTs: msgs.length ? msgs[msgs.length - 1].ts : c.created_at };
  }).sort((a, b) => (a.pinned === b.pinned ? b.lastTs - a.lastTs : a.pinned ? -1 : 1));

  const channels = db.prepare('SELECT * FROM channels').all().map(c => ({
    id: c.id, name: c.name, username: c.username, desc: c.description, emoji: c.emoji, color: c.color,
    verified: !!c.verified, ownerId: c.owner_id,
    subscribersCount: db.prepare('SELECT COUNT(*) AS n FROM subscriptions WHERE channel_id=?').get(c.id).n,
    subscribed: !!db.prepare('SELECT 1 FROM subscriptions WHERE channel_id=? AND user_id=?').get(c.id, userId),
    posts: db.prepare('SELECT id,text,ts,views FROM posts WHERE channel_id=? ORDER BY ts DESC LIMIT 100').all(c.id)
  })).sort((a, b) => b.posts.length - a.posts.length);

  const users = db.prepare('SELECT id,name,username,emoji,color FROM users WHERE id<>? ORDER BY name').all(userId);
  return { version: version(), user, chats, channels, users };
}

function ensureDemoChats(userId) {
  const now = Date.now();
  PEERS.forEach((p, i) => {
    const a = [userId, p.id].sort().join('|');
    const id = 'chat_' + crypto.createHash('sha1').update(a).digest('hex').slice(0, 16);
    if (!db.prepare('SELECT 1 FROM chats WHERE id=?').get(id)) {
      db.prepare('INSERT INTO chats(id,type,peer_id,member_a,member_b,created_at) VALUES(?,?,?,?,?,?)')
        .run(id, 'demo', p.id, [userId, p.id].sort()[0], [userId, p.id].sort()[1], now - i * 3600000);
      const intro = p.kind === 'bot' ? 'Привет! 🌙 Я Luna Bot. Рад тебя видеть!' : (p.kind === 'group' ? '🎨 Привет команде! Сегодня выбираем новый стиль.' : 'Привет! Давай обсудим?!');
      db.prepare('INSERT INTO messages(id,chat_id,sender,text,ts) VALUES(?,?,?,?,?)').run(uid('m'), id, p.id, intro, now - (i + 1) * 3600000);
      db.prepare('INSERT INTO messages(id,chat_id,sender,text,ts) VALUES(?,?,?,?,?)').run(uid('m'), id, p.id, p.kind === 'bot' ? 'Напиши мне, если нужна помощь 😊' : 'Как дела?', now - i * 3600000);
      db.prepare('INSERT OR REPLACE INTO chat_reads(chat_id,user_id,last_read) VALUES(?,?,?)').run(id, userId, now);
      bump();
    }
  });
}
function subscribeDefaults(userId) {
  const ins = db.prepare('INSERT OR IGNORE INTO subscriptions(channel_id,user_id) VALUES(?,?)');
  [LUNA_CHANNEL].forEach(id => ins.run(id, userId));
}

/* ---------------- API ---------------- */
async function handleApi(req, res, url) {
  const p = url.pathname, method = req.method;

  if (method === 'POST' && p === '/api/register') {
    const b = await readBody(req);
    const username = String(b.username || '').trim().replace(/^@/, '');
    const phone = String(b.phone || '').trim(), pass = String(b.password || '');
    if (username.length < 3 || username.length > 24 || !/^[\wа-яА-ЯёЁ]+$/.test(username)) return fail(res, 400, 'Имя пользователя: 3–24 символа');
    if (digits(phone).length < 10) return fail(res, 400, 'Некорректный номер телефона');
    if (pass.length < 6) return fail(res, 400, 'Пароль короче 6 символов');
    if (db.prepare('SELECT 1 FROM users WHERE username_lower=?').get(username.toLowerCase())) return fail(res, 409, 'Имя пользователя занято');
    if (db.prepare('SELECT 1 FROM users WHERE phone_digits=?').get(digits(phone))) return fail(res, 409, 'Номер уже зарегистрирован');
    const id = uid('u'), salt = crypto.randomBytes(16).toString('hex');
    db.prepare('INSERT INTO users(id,username,username_lower,phone,phone_digits,name,emoji,color,pass_hash,pass_salt,created_at,balance,last_earn) VALUES(?,?,?,?,?,?,?,?,?,?,?,500,0)')
      .run(id, username, username.toLowerCase(), phone, digits(phone), username.charAt(0).toUpperCase() + username.slice(1), pick(EMOJIS), pick(COLORS), hashPass(pass, salt), salt, Date.now());
    const token = crypto.randomBytes(32).toString('hex');
    db.prepare('INSERT INTO tokens(token,user_id,created_at) VALUES(?,?,?)').run(token, id, Date.now());
    ensureDemoChats(id); subscribeDefaults(id); bump();
    return json(res, 200, { token, state: buildState(id) });
  }

  if (method === 'POST' && p === '/api/login') {
    const b = await readBody(req);
    const login = String(b.login || '').trim().replace(/^@/, ''), pass = String(b.password || '');
    const u = db.prepare('SELECT * FROM users WHERE username_lower=? OR phone_digits=?').get(login.toLowerCase(), digits(login));
    if (!u || !safeEqual(u.pass_hash, hashPass(pass, u.pass_salt))) return fail(res, 401, 'Неверный логин или пароль');
    const token = crypto.randomBytes(32).toString('hex');
    db.prepare('INSERT INTO tokens(token,user_id,created_at) VALUES(?,?,?)').run(token, u.id, Date.now());
    ensureDemoChats(u.id); subscribeDefaults(u.id);
    return json(res, 200, { token, state: buildState(u.id) });
  }

  const userId = auth(req);
  if (!userId) return fail(res, 401, 'Нужна авторизация');

  if (method === 'GET' && p === '/api/state') return json(res, 200, buildState(userId));

  if (method === 'POST' && p === '/api/update-profile') {
    const b = await readBody(req);
    const name = String(b.name || '').trim(), pass = String(b.password || '');
    const emoji = String(b.emoji || '🌙'), color = String(b.color || '#6c5ce7');
    if (!name) return fail(res, 400, 'Введите имя');
    if (pass && pass.length < 6) return fail(res, 400, 'Пароль короче 6 символов');
    if (pass) {
      const salt = crypto.randomBytes(16).toString('hex');
      db.prepare('UPDATE users SET name=?,emoji=?,color=?,pass_hash=?,pass_salt=? WHERE id=?')
        .run(name, emoji, color, hashPass(pass, salt), salt, userId);
    } else {
      db.prepare('UPDATE users SET name=?,emoji=?,color=? WHERE id=?').run(name, emoji, color, userId);
    }
    bump();
    return json(res, 200, buildState(userId));
  }

  if (method === 'POST' && p === '/api/earn') {
    const u = db.prepare('SELECT balance,last_earn FROM users WHERE id=?').get(userId);
    if (Date.now() - u.last_earn < 60000) return fail(res, 429, 'Подождите минуту до следующего получения');
    db.prepare('UPDATE users SET balance=balance+25,last_earn=? WHERE id=?').run(Date.now(), userId);
    bump();
    return json(res, 200, buildState(userId));
  }

  if (method === 'POST' && p === '/api/chats') {
    const b = await readBody(req), peerId = String(b.peerId || '');
    const valid = PEERS.some(x => x.id === peerId) || !!db.prepare('SELECT 1 FROM users WHERE id=?').get(peerId);
    if (!valid) return fail(res, 400, 'Собеседник не найден');
    const a = [userId, peerId].sort();
    const id = 'chat_' + crypto.createHash('sha1').update(a.join('|')).digest('hex').slice(0, 16);
    if (!db.prepare('SELECT 1 FROM chats WHERE id=?').get(id)) {
      db.prepare('INSERT INTO chats(id,type,peer_id,member_a,member_b,created_at) VALUES(?,?,?,?,?,?)')
        .run(id, PEERS.some(x => x.id === peerId) ? 'demo' : 'private', peerId === userId ? '' : peerId, a[0], a[1], Date.now());
      bump();
    }
    return json(res, 200, { chatId: id, state: buildState(userId) });
  }

  let m;
  if ((m = p.match(/^\/api\/chats\/([^/]+)\/read$/)) && method === 'POST') {
    const chatId = m[1];
    if (!db.prepare('SELECT 1 FROM chats WHERE id=? AND (member_a=? OR member_b=?)').get(chatId, userId, userId)) return fail(res, 404, 'Чат не найден');
    const last = db.prepare('SELECT MAX(ts) AS ts FROM messages WHERE chat_id=?').get(chatId).ts || Date.now();
    db.prepare('INSERT OR REPLACE INTO chat_reads(chat_id,user_id,last_read) VALUES(?,?,?)').run(chatId, userId, last);
    return json(res, 200, buildState(userId));
  }

  if ((m = p.match(/^\/api\/chats\/([^/]+)\/messages$/)) && method === 'POST') {
    const chatId = m[1], b = await readBody(req), text = String(b.text || '').trim();
    const chat = db.prepare('SELECT * FROM chats WHERE id=? AND (member_a=? OR member_b=?)').get(chatId, userId, userId);
    if (!chat) return fail(res, 404, 'Чат не найден');
    if (!text || text.length > 4000) return fail(res, 400, 'Пустое или слишком длинное сообщение');
    const ts = Date.now();
    db.prepare('INSERT INTO messages(id,chat_id,sender,text,ts) VALUES(?,?,?,?,?)').run(uid('m'), chatId, userId, text, ts);
    db.prepare('INSERT OR REPLACE INTO chat_reads(chat_id,user_id,last_read) VALUES(?,?,?)').run(chatId, userId, ts);
    bump();
    if (chat.type === 'demo') {
      const peer = chat.peer_id;
      setTimeout(() => {
        try {
          db.prepare('INSERT INTO messages(id,chat_id,sender,text,ts) VALUES(?,?,?,?,?)').run(uid('m'), chatId, peer, pick(REPLIES[peer] || ['Ок! 😊']), Date.now());
          bump();
        } catch (e) { /* ignore */ }
      }, 900 + Math.random() * 700);
    }
    return json(res, 200, buildState(userId));
  }

  if (method === 'POST' && p === '/api/channels') {
    return fail(res, 403, 'Доступен только канал LunaNew');
  }

  let cm;
  if ((cm = p.match(/^\/api\/channels\/([^/]+)\/subscribe$/)) && method === 'POST') {
    const id = cm[1];
    if (id !== LUNA_CHANNEL) return fail(res, 404, 'Канал не найден');
    if (!db.prepare('SELECT 1 FROM channels WHERE id=?').get(id)) return fail(res, 404, 'Канал не найден');
    if (db.prepare('SELECT 1 FROM subscriptions WHERE channel_id=? AND user_id=?').get(id, userId)) db.prepare('DELETE FROM subscriptions WHERE channel_id=? AND user_id=?').run(id, userId);
    else db.prepare('INSERT INTO subscriptions(channel_id,user_id) VALUES(?,?)').run(id, userId);
    bump();
    return json(res, 200, buildState(userId));
  }

  if ((cm = p.match(/^\/api\/channels\/([^/]+)\/posts$/)) && method === 'POST') {
    const id = cm[1], b = await readBody(req), text = String(b.text || '').trim();
    if (id !== LUNA_CHANNEL) return fail(res, 404, 'Канал не найден');
    const c = db.prepare('SELECT * FROM channels WHERE id=?').get(id);
    if (!c) return fail(res, 404, 'Канал не найден');
    if (c.owner_id !== userId) return fail(res, 403, 'Публиковать может только владелец');
    if (!text || text.length > 5000) return fail(res, 400, 'Пустой или слишком длинный пост');
    db.prepare('INSERT INTO posts(id,channel_id,author_id,text,ts,views) VALUES(?,?,?,?,?,0)').run(uid('p'), id, userId, text, Date.now());
    bump();
    return json(res, 200, buildState(userId));
  }

  if (method === 'POST' && p === '/api/logout') {
    const h = String(req.headers.authorization || '');
    db.prepare('DELETE FROM tokens WHERE token=?').run(h.slice(7));
    return json(res, 200, { ok: true });
  }

  return fail(res, 404, 'Неизвестный запрос');
}

/* ---------------- статика ---------------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (rel === '/' || rel === '/index.html') rel = '/index.html';
  const file = path.join(ROOT, path.normalize(rel).replace(/^([/\\]|\.\.[/\\])+/, ''));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('404 Not Found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' }); return res.end(); }
  if (url.pathname.startsWith('/api/')) {
    try { await handleApi(req, res, url); }
    catch (e) { console.error(e); fail(res, 500, 'Ошибка сервера'); }
  } else serveStatic(req, res, url);
});

server.listen(PORT, () => {
  console.log('\n  🌙 LunaGram запущен: http://localhost:' + PORT);
  console.log('  База данных: ' + DB_PATH);
  console.log('  Остановка: Ctrl+C\n');
});
