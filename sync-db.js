/* Постоянное сохранение базы LunaGram через приватный GitHub Gist.
   Gist не входит в репозиторий и не вызывает автодеплой Render на каждое сообщение.
   Файл базы шифруется AES-256-GCM ключом из GITHUB_TOKEN. */
'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');

const RAW_TOKEN = process.env.GITHUB_TOKEN || '';
const TOKEN = RAW_TOKEN.startsWith('b64:') ? Buffer.from(RAW_TOKEN.slice(4), 'base64').toString('utf8') : RAW_TOKEN;
const GIST_ID = process.env.LUNAGRAM_DB_GIST || 'e3e833fa1ada09f2b19ecfecd6196237';
const FILE = 'lunagram.enc';
const API = 'https://api.github.com/gists';

let timer = null;
let queue = Promise.resolve();
let dbRef = null;
let gistId = GIST_ID;

function key() { return crypto.createHash('sha256').update('lunagram-sync:' + TOKEN).digest(); }
function encrypt(buf) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64');
}
function decrypt(b64) {
  const raw = Buffer.from(String(b64).replace(/\s/g, ''), 'base64');
  const iv = raw.subarray(0, 12), tag = raw.subarray(12, 28), enc = raw.subarray(28);
  const d = crypto.createDecipheriv('aes-256-gcm', key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]);
}
function headers() {
  return {
    Authorization: 'Bearer ' + TOKEN,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'lunagram',
    'Content-Type': 'application/json'
  };
}

async function download(dbPath) {
  if (!TOKEN || !gistId) { console.log('  GitHub sync: GITHUB_TOKEN/LUNAGRAM_DB_GIST не заданы — локальная база'); return false; }
  try {
    const r = await fetch(API + '/' + gistId, { headers: headers() });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    const file = j.files && j.files[FILE];
    if (!file || !file.content) { console.log('  GitHub sync: облачная база пуста'); return false; }
    const buf = decrypt(file.content);
    fs.mkdirSync(require('node:path').dirname(dbPath), { recursive: true });
    // Пишем через временный файл, чтобы не повредить базу при сбое
    const tmp = dbPath + '.restore';
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, dbPath);
    console.log('  GitHub sync: база восстановлена (' + buf.length + ' байт)');
    return true;
  } catch (e) {
    console.error('  GitHub sync: ошибка загрузки —', e.message);
    return false;
  }
}

async function uploadNow(dbPath) {
  if (!TOKEN) return;
  try {
    if (dbRef) { try { dbRef.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch (e) { /* ignore */ } }
    const content = encrypt(fs.readFileSync(dbPath));
    let r;
    if (!gistId) {
      r = await fetch(API, {
        method: 'POST', headers: headers(),
        body: JSON.stringify({ description: 'LunaGram database backup', public: false, files: { [FILE]: { content } } })
      });
      if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + (await r.text()).slice(0, 120));
      gistId = (await r.json()).id;
      console.log('  GitHub sync: создан приватный gist ' + gistId);
    } else {
      r = await fetch(API + '/' + gistId, {
        method: 'PATCH', headers: headers(),
        body: JSON.stringify({ files: { [FILE]: { content } } })
      });
      if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + (await r.text()).slice(0, 120));
    }
    console.log('  GitHub sync: база сохранена' + (gistId ? ' (' + gistId + ')' : ''));
  } catch (e) {
    console.error('  GitHub sync: ошибка сохранения —', e.message);
  }
}

function schedule(dbPath) {
  if (!TOKEN) return;
  clearTimeout(timer);
  timer = setTimeout(() => { queue = queue.then(() => uploadNow(dbPath)); }, 1500);
}

module.exports = {
  enabled: () => !!TOKEN,
  gistId: () => gistId,
  download,
  schedule,
  uploadNow,
  attach: db => { dbRef = db; }
};
