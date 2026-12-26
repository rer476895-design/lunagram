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
const sync = require('./sync-db');

const PORT = Number(process.env.PORT || 3000);
const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
// На хостинге можно смонтировать том и задать DB_PATH, например /data/lunagram.db
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'lunagram.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
// DELETE вместо WAL: основной файл всегда содержит все записи и готов к синхронизации
db.exec('PRAGMA journal_mode = DELETE');
sync.attach(db);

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
  ts INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'text',
  gift_id TEXT NOT NULL DEFAULT ''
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
CREATE TABLE IF NOT EXISTS gifts (
  id TEXT PRIMARY KEY,
  gift_key TEXT NOT NULL,
  style TEXT NOT NULL DEFAULT 'classic',
  sender_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL,
  ts INTEGER NOT NULL,
  nft INTEGER NOT NULL DEFAULT 0,
  serial INTEGER,
  displayed INTEGER NOT NULL DEFAULT 0,
  upgraded_ts INTEGER
);
CREATE INDEX IF NOT EXISTS idx_gifts_owner ON gifts(owner_id, ts);
CREATE INDEX IF NOT EXISTS idx_gifts_serial ON gifts(gift_key, serial);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT OR IGNORE INTO meta(key, value) VALUES ('version', '1');
`);

// Дополнительные поля для валюты LunaGram (миграция старых баз)
const userCols = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
if (!userCols.includes('balance')) db.exec('ALTER TABLE users ADD COLUMN balance INTEGER NOT NULL DEFAULT 500');
if (!userCols.includes('last_earn')) db.exec('ALTER TABLE users ADD COLUMN last_earn INTEGER NOT NULL DEFAULT 0');
const msgCols = db.prepare('PRAGMA table_info(messages)').all().map(c => c.name);
if (!msgCols.includes('kind')) db.exec("ALTER TABLE messages ADD COLUMN kind TEXT NOT NULL DEFAULT 'text'");
if (!msgCols.includes('gift_id')) db.exec("ALTER TABLE messages ADD COLUMN gift_id TEXT NOT NULL DEFAULT ''");

// Доступ только для владельца
const OWNER = { username: 'Chous', phone: '+79042086145', password: '123456654321' };

/* ---------------- подарки и коллекционные NFT ---------------- */
// Официальные подарки Telegram (Love Heart, Teddy Bear, Gift Box, Red Rose,
// Birthday Cake, Bouquet of Flowers, Rocket, Champagne Bottle, Trophy,
// Diamond Ring, Gem) + коллекционные серии; цены со скриншотов: 25/50/75/100 и 344–737
const GIFT_CATALOG = [
  { key: 'heart',       name: 'Сердце',                 rarity: 'обычный',     price: 25,  bg: '#ffe9ef', accent: '#f2567d' },
  { key: 'teddy',       name: 'Плюшевый мишка',         rarity: 'обычный',     price: 25,  bg: '#f7ebe0', accent: '#b97a50' },
  { key: 'giftbox',     name: 'Подарочная коробка',     rarity: 'обычный',     price: 25,  bg: '#e7f7ef', accent: '#25a870' },
  { key: 'rose',        name: 'Красная роза',           rarity: 'редкий',      price: 50,  bg: '#ffe9ec', accent: '#e84564' },
  { key: 'cake',        name: 'Торт',                   rarity: 'редкий',      price: 50,  bg: '#fff1e3', accent: '#e88b3a' },
  { key: 'bouquet',     name: 'Букет цветов',           rarity: 'редкий',      price: 50,  bg: '#f6ebff', accent: '#a960d6' },
  { key: 'rocket',      name: 'Ракета',                 rarity: 'редкий',      price: 50,  bg: '#e7f6ff', accent: '#3a9ce0' },
  { key: 'champagne',   name: 'Шампанское',             rarity: 'эпический',   price: 75,  bg: '#fff8e2', accent: '#d9a62b' },
  { key: 'trophy',      name: 'Кубок',                  rarity: 'эпический',   price: 100, bg: '#fff4df', accent: '#d99b26' },
  { key: 'ring',        name: 'Бриллиантовое кольцо',   rarity: 'эпический',   price: 100, bg: '#e8f4ff', accent: '#4c9be8' },
  { key: 'gem',         name: 'Самоцвет',               rarity: 'эпический',   price: 100, bg: '#f3ecff', accent: '#8a63d8' },
  // Коллекционные подарки Telegram — цены со скриншотов: 344 / 393 / 492 / 639 / 689 / 737
  { key: 'eternalrose', name: 'Вечная роза',            rarity: 'эпический',   price: 344, bg: '#ffe8ee', accent: '#d93b63', collectible: true },
  { key: 'snowglobe',   name: 'Снежный шар',            rarity: 'эпический',   price: 393, bg: '#e8f4ff', accent: '#4e9ed8', collectible: true },
  { key: 'genielamp',   name: 'Лампа джинна',           rarity: 'легендарный', price: 492, bg: '#fff3e0', accent: '#d88f2e', collectible: true },
  { key: 'durovcap',    name: 'Кепка Дурова',           rarity: 'легендарный', price: 639, bg: '#eaf0f8', accent: '#3c6ea8', collectible: true },
  { key: 'perfume',     name: 'Флакон духов',           rarity: 'легендарный', price: 689, bg: '#fdeadf', accent: '#cf6b9c', collectible: true },
  { key: 'pepe',        name: 'Плюшевый Пепе',          rarity: 'легендарный', price: 737, bg: '#e9f7e6', accent: '#45a352', collectible: true }
];
const GIFT_BY_KEY = Object.fromEntries(GIFT_CATALOG.map(g => [g.key, g]));
const GIFT_STYLES = ['classic', 'silver', 'gold', 'midnight'];
const UPGRADE_COST = 25;

/* ---------------- удаление демо-чатov (Luna Bot, Алиса, Дизайн-студия) ---------------- */
db.prepare("DELETE FROM messages WHERE chat_id IN (SELECT id FROM chats WHERE type='demo' OR peer_id LIKE 'peer_%')").run();
db.prepare("DELETE FROM chat_reads WHERE chat_id IN (SELECT id FROM chats WHERE type='demo' OR peer_id LIKE 'peer_%')").run();
db.prepare("DELETE FROM chats WHERE type='demo' OR peer_id LIKE 'peer_%'").run();

// Одноразовая очистка подарков и NFT перед переходом на официальный каталог Telegram
if (!db.prepare("SELECT 1 FROM meta WHERE key='gift_reset_v3'").get()) {
  db.exec("DELETE FROM messages WHERE kind='gift' OR gift_id<>''; DELETE FROM gifts;");
  db.exec("UPDATE users SET balance=500 WHERE username='Chous'");
  db.prepare("INSERT OR REPLACE INTO meta(key,value) VALUES('gift_reset_v3','1')").run();
  bump();
}

function bump() {
  db.prepare("UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key='version'").run();
  sync.schedule(DB_PATH);
}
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
    '💬 Пригласите друзей — и общайтесь в чатах.'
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
  const u = db.prepare('SELECT id,name,emoji,color FROM users WHERE id=?').get(id);
  if (u) return { id: u.id, title: u.name, emoji: u.emoji, color: u.color, status: 'в сети' };
  return { id, title: 'Неизвестный', emoji: '👤', color: '#888', status: '' };
}

function giftInfo(id) {
  if (!id) return null;
  const g = db.prepare('SELECT * FROM gifts WHERE id=?').get(id);
  if (!g) return null;
  const model = GIFT_BY_KEY[g.gift_key] || { name: g.gift_key, rarity: 'обычный', bg: '#f1ecff', accent: '#6c5ce7' };
  const sender = db.prepare('SELECT name FROM users WHERE id=?').get(g.sender_id);
  const owner = db.prepare('SELECT name FROM users WHERE id=?').get(g.owner_id);
  return { id: g.id, key: g.gift_key, name: model.name, rarity: model.rarity, bg: model.bg, accent: model.accent,
    style: g.style, caption: g.caption, price: g.price, ts: g.ts, nft: !!g.nft, serial: g.serial,
    collectible: !!model.collectible,
    displayed: !!g.displayed, senderId: g.sender_id, senderName: sender ? sender.name : 'LunaGram',
    ownerId: g.owner_id, ownerName: owner ? owner.name : '', self: g.sender_id === g.owner_id ? 1 : 0 };
}

function buildState(userId) {
  const user = db.prepare('SELECT id,name,username,phone,emoji,color,balance FROM users WHERE id=?').get(userId);
  const chatRows = db.prepare('SELECT * FROM chats WHERE member_a=? OR member_b=? ORDER BY created_at DESC').all(userId, userId);
  const chats = chatRows.map(c => {
    const peerId = c.member_a === userId ? c.member_b : c.member_a;
    const p = peerInfo(peerId);
    const read = db.prepare('SELECT last_read FROM chat_reads WHERE chat_id=? AND user_id=?').get(c.id, userId);
    const lastRead = read ? read.last_read : 0;
    const msgs = db.prepare('SELECT id,sender,text,ts,kind,gift_id FROM messages WHERE chat_id=? ORDER BY ts LIMIT 300').all(c.id)
      .map(m => ({ id: m.id, from: m.sender === userId ? 'me' : 'them', text: m.text, ts: m.ts,
        kind: m.kind || 'text', gift: m.gift_id ? giftInfo(m.gift_id) : null }));
    const unread = db.prepare('SELECT COUNT(*) AS n FROM messages WHERE chat_id=? AND sender<>? AND ts>?').get(c.id, userId, lastRead).n;
    return { id: c.id, peerId, title: p.title, emoji: p.emoji, color: p.color, status: p.status,
      pinned: false, unread, messages: msgs, lastTs: msgs.length ? msgs[msgs.length - 1].ts : c.created_at };
  }).sort((a, b) => (a.pinned === b.pinned ? b.lastTs - a.lastTs : a.pinned ? -1 : 1));

  const channels = db.prepare('SELECT * FROM channels').all().map(c => ({
    id: c.id, name: c.name, username: c.username, desc: c.description, emoji: c.emoji, color: c.color,
    verified: !!c.verified, ownerId: c.owner_id,
    subscribersCount: db.prepare('SELECT COUNT(*) AS n FROM subscriptions WHERE channel_id=?').get(c.id).n,
    subscribed: !!db.prepare('SELECT 1 FROM subscriptions WHERE channel_id=? AND user_id=?').get(c.id, userId),
    posts: db.prepare('SELECT id,text,ts,views FROM posts WHERE channel_id=? ORDER BY ts DESC LIMIT 100').all(c.id)
  })).sort((a, b) => b.posts.length - a.posts.length);

  const users = db.prepare('SELECT id,name,username,emoji,color FROM users WHERE id<>? ORDER BY name').all(userId);
  const gifts = db.prepare('SELECT id FROM gifts WHERE owner_id=? ORDER BY ts DESC').all(userId).map(r => giftInfo(r.id));
  return { version: version(), user, chats, channels, users,
    catalog: GIFT_CATALOG, styles: GIFT_STYLES, upgradeCost: UPGRADE_COST, gifts,
    displayedGiftId: (gifts.find(g => g.displayed) || {}).id || null };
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
    subscribeDefaults(id); bump();
    return json(res, 200, { token, state: buildState(id) });
  }

  if (method === 'POST' && p === '/api/login') {
    const b = await readBody(req);
    const login = String(b.login || '').trim().replace(/^@/, ''), pass = String(b.password || '');
    const u = db.prepare('SELECT * FROM users WHERE username_lower=? OR phone_digits=?').get(login.toLowerCase(), digits(login));
    if (!u || !safeEqual(u.pass_hash, hashPass(pass, u.pass_salt))) return fail(res, 401, 'Неверный логин или пароль');
    const token = crypto.randomBytes(32).toString('hex');
    db.prepare('INSERT INTO tokens(token,user_id,created_at) VALUES(?,?,?)').run(token, u.id, Date.now());
    subscribeDefaults(u.id);
    return json(res, 200, { token, state: buildState(u.id) });
  }

  const userId = auth(req);
  if (!userId) return fail(res, 401, 'Нужна авторизация');

  if (method === 'GET' && p === '/api/state') return json(res, 200, buildState(userId));

  // Поиск человека строго по @username (нужно ввести имя пользователя)
  if (method === 'GET' && p === '/api/users/search') {
    const q = String(url.searchParams.get('q') || '').trim().replace(/^@/, '').toLowerCase();
    if (q.length < 2) return json(res, 200, { users: [] });
    const rows = db.prepare('SELECT id,name,username,emoji,color FROM users WHERE username_lower LIKE ? ORDER BY CASE WHEN username_lower=? THEN 0 WHEN username_lower LIKE ? THEN 1 ELSE 2 END, username LIMIT 20')
      .all('%' + q + '%', q, q + '%');
    return json(res, 200, { users: rows.map(u => ({ ...u, self: u.id === userId })) });
  }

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
    const valid = !!db.prepare('SELECT 1 FROM users WHERE id=?').get(peerId);
    if (!valid) return fail(res, 400, 'Собеседник не найден');
    const a = [userId, peerId].sort();
    const id = 'chat_' + crypto.createHash('sha1').update(a.join('|')).digest('hex').slice(0, 16);
    if (!db.prepare('SELECT 1 FROM chats WHERE id=?').get(id)) {
      db.prepare('INSERT INTO chats(id,type,peer_id,member_a,member_b,created_at) VALUES(?,?,?,?,?,?)')
        .run(id, 'private', peerId === userId ? '' : peerId, a[0], a[1], Date.now());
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
    return json(res, 200, buildState(userId));
  }

  /* ---------------- подарки и NFT ---------------- */
  if (method === 'POST' && p === '/api/gifts/send') {
    const b = await readBody(req);
    const peerId = String(b.peerId || ''), model = GIFT_BY_KEY[String(b.giftKey || '')];
    const caption = String(b.caption || '').trim();
    if (!model) return fail(res, 400, 'Подарок не найден');
    if (caption.length > 200) return fail(res, 400, 'Подпись слишком длинная');
    const peer = db.prepare('SELECT id,name FROM users WHERE id=?').get(peerId);
    if (!peer) return fail(res, 400, 'Получатель не найден — введите @username');
    const meUser = db.prepare('SELECT balance FROM users WHERE id=?').get(userId);
    if (meUser.balance < model.price) return fail(res, 400, 'Недостаточно лун 🌙 — заберите их в Настройках');
    const now = Date.now(), gid = uid('g');
    const a = [userId, peerId].sort();
    const chatId = 'chat_' + crypto.createHash('sha1').update(a.join('|')).digest('hex').slice(0, 16);
    db.exec('BEGIN');
    try {
      db.prepare('UPDATE users SET balance=balance-? WHERE id=?').run(model.price, userId);
      db.prepare('INSERT INTO gifts(id,gift_key,style,sender_id,owner_id,caption,price,ts,nft,displayed) VALUES(?,?,?,?,?,?,?,?,0,0)')
        .run(gid, model.key, 'classic', userId, peerId, caption, model.price, now);
      if (!db.prepare('SELECT 1 FROM chats WHERE id=?').get(chatId)) {
        db.prepare('INSERT INTO chats(id,type,peer_id,member_a,member_b,created_at) VALUES(?,?,?,?,?,?)')
          .run(chatId, 'private', peerId === userId ? '' : peerId, a[0], a[1], now);
      }
      db.prepare('INSERT INTO messages(id,chat_id,sender,text,ts,kind,gift_id) VALUES(?,?,?,?,?,?,?)')
        .run(uid('m'), chatId, userId, caption, now, 'gift', gid);
      db.prepare('INSERT OR REPLACE INTO chat_reads(chat_id,user_id,last_read) VALUES(?,?,?)').run(chatId, userId, now);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    bump();
    return json(res, 200, { giftId: gid, state: buildState(userId) });
  }

  // Подарить подарок из своей коллекции (обычный подарок или NFT)
  let gm;
  if ((gm = p.match(/^\/api\/gifts\/([^/]+)\/regift$/)) && method === 'POST') {
    const gift = db.prepare('SELECT * FROM gifts WHERE id=?').get(gm[1]);
    if (!gift || gift.owner_id !== userId) return fail(res, 404, 'Подарок не найден');
    const b = await readBody(req);
    const peerId = String(b.peerId || ''), caption = String(b.caption || '').trim().slice(0, 200);
    const peer = db.prepare('SELECT id,name FROM users WHERE id=?').get(peerId);
    if (!peer) return fail(res, 400, 'Получатель не найден — введите @username');
    const now = Date.now(), a = [userId, peerId].sort();
    const chatId = 'chat_' + crypto.createHash('sha1').update(a.join('|')).digest('hex').slice(0, 16);
    db.exec('BEGIN');
    try {
      db.prepare('UPDATE gifts SET sender_id=?,owner_id=?,caption=?,displayed=0 WHERE id=?')
        .run(userId, peerId, caption || gift.caption, gift.id);
      if (!db.prepare('SELECT 1 FROM chats WHERE id=?').get(chatId)) {
        db.prepare('INSERT INTO chats(id,type,peer_id,member_a,member_b,created_at) VALUES(?,?,?,?,?,?)')
          .run(chatId, 'private', peerId === userId ? '' : peerId, a[0], a[1], now);
      }
      db.prepare('INSERT INTO messages(id,chat_id,sender,text,ts,kind,gift_id) VALUES(?,?,?,?,?,?,?)')
        .run(uid('m'), chatId, userId, caption || '', now, 'gift', gift.id);
      db.prepare('INSERT OR REPLACE INTO chat_reads(chat_id,user_id,last_read) VALUES(?,?,?)').run(chatId, userId, now);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    bump();
    return json(res, 200, { giftId: gift.id, state: buildState(userId) });
  }

  if ((gm = p.match(/^\/api\/gifts\/([^/]+)\/upgrade$/)) && method === 'POST') {
    const gift = db.prepare('SELECT * FROM gifts WHERE id=?').get(gm[1]);
    if (!gift || gift.owner_id !== userId) return fail(res, 404, 'Подарок не найден');
    if (gift.nft) return fail(res, 400, 'Это уже коллекционный NFT');
    const b = await readBody(req);
    const style = GIFT_STYLES.includes(b.style) ? b.style : 'classic';
    const meUser = db.prepare('SELECT balance FROM users WHERE id=?').get(userId);
    if (meUser.balance < UPGRADE_COST) return fail(res, 400, 'Недостаточно лун 🌙 для выпуска NFT');
    const serial = (db.prepare('SELECT MAX(serial) AS n FROM gifts WHERE gift_key=? AND nft=1').get(gift.gift_key).n || 0) + 1;
    const now = Date.now();
    db.exec('BEGIN');
    try {
      db.prepare('UPDATE users SET balance=balance-? WHERE id=?').run(UPGRADE_COST, userId);
      db.prepare('UPDATE gifts SET nft=1,serial=?,style=?,upgraded_ts=? WHERE id=?').run(serial, style, now, gift.id);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    bump();
    return json(res, 200, { giftId: gift.id, serial, state: buildState(userId) });
  }

  if ((gm = p.match(/^\/api\/gifts\/([^/]+)\/display$/)) && method === 'POST') {
    const gift = db.prepare('SELECT * FROM gifts WHERE id=?').get(gm[1]);
    if (!gift || gift.owner_id !== userId) return fail(res, 404, 'Подарок не найден');
    db.prepare('UPDATE gifts SET displayed=0 WHERE owner_id=?').run(userId);
    if (!gift.displayed) db.prepare('UPDATE gifts SET displayed=1 WHERE id=?').run(gift.id);
    bump();
    return json(res, 200, buildState(userId));
  }

  if ((gm = p.match(/^\/api\/gifts\/([^/]+)\/transfer$/)) && method === 'POST') {
    const gift = db.prepare('SELECT * FROM gifts WHERE id=?').get(gm[1]);
    if (!gift || gift.owner_id !== userId) return fail(res, 404, 'Подарок не найден');
    if (!gift.nft) return fail(res, 400, 'Передавать можно только коллекционные NFT');
    const b = await readBody(req), peerId = String(b.peerId || '');
    const peer = db.prepare('SELECT id,name FROM users WHERE id=?').get(peerId);
    if (!peer || peer.id === userId) return fail(res, 400, 'Выберите другого пользователя');
    const model = GIFT_BY_KEY[gift.gift_key] || { name: gift.gift_key };
    const now = Date.now(), a = [userId, peerId].sort();
    const chatId = 'chat_' + crypto.createHash('sha1').update(a.join('|')).digest('hex').slice(0, 16);
    db.exec('BEGIN');
    try {
      db.prepare('UPDATE gifts SET owner_id=?,displayed=0 WHERE id=?').run(peerId, gift.id);
      if (!db.prepare('SELECT 1 FROM chats WHERE id=?').get(chatId)) {
        db.prepare('INSERT INTO chats(id,type,peer_id,member_a,member_b,created_at) VALUES(?,?,?,?,?,?)')
          .run(chatId, 'private', peerId, a[0], a[1], now);
      }
      db.prepare('INSERT INTO messages(id,chat_id,sender,text,ts) VALUES(?,?,?,?,?)')
        .run(uid('m'), chatId, userId, '🎁 Вы передали NFT «' + model.name + '» #' + gift.serial + ' пользователю ' + peer.name, now);
      db.prepare('INSERT OR REPLACE INTO chat_reads(chat_id,user_id,last_read) VALUES(?,?,?)').run(chatId, userId, now);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    bump();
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

sync.schedule(DB_PATH);
server.listen(PORT, () => {
  console.log('\n  🌙 LunaGram запущен: http://localhost:' + PORT);
  console.log('  База данных: ' + DB_PATH);
  console.log('  Синхронизация с GitHub: ' + (sync.enabled() ? 'включена' : 'выключена'));
  console.log('  Остановка: Ctrl+C\n');
});
