/* =========================================================
   LunaGram — клиент (работает через сервер server.js)
   ========================================================= */
(function () {
  'use strict';

  const TOKEN_KEY = 'lunagram_token_v1';
  const THEME_KEY = 'lunagram_theme';
  const NOTIFY_KEY = 'lunagram_notify';
  const EMOJIS = ['🌙', '📰', '📚', '😄', '🎨', '🚀', '💬', '⭐', '🎵', '🛠', '🐱', '🍕', '💡', '🏆', '🌸', '⚽'];
  const COLORS = ['#6c5ce7', '#4a8bf0', '#00b894', '#e17055', '#e84393', '#0984e3', '#f39c12', '#2d3436'];

  let token = localStorage.getItem(TOKEN_KEY);
  let theme = localStorage.getItem(THEME_KEY) || 'light';
  let notifications = localStorage.getItem(NOTIFY_KEY) !== 'off';
  let data = null;
  let pollTimer = null;
  let ui = { tab: 'chats', authTab: 'login', openChatId: null, newsTab: 'feed', channelViewId: null };

  /* ---------------- API ---------------- */
  async function api(path, opts) {
    opts = opts || {};
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    let res;
    try {
      res = await fetch(path, { method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
    } catch (e) { throw new Error('Нет связи с сервером'); }
    let j = {};
    try { j = await res.json(); } catch (e) { /* ignore */ }
    if (!res.ok) {
      if (res.status === 401 && token) logout(true);
      throw new Error(j.error || 'Ошибка сервера');
    }
    return j;
  }
  function apply(res) {
    if (!res) return;
    if (res.state) data = res.state;
    else if (res.version && res.user) data = res; // ответ /api/state
  }

  /* ---------------- утилиты ---------------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function digits(s) { return String(s || '').replace(/\D/g, ''); }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
  function timeStr(ts) { return new Date(ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }); }
  function dayKey(ts) { const d = new Date(ts); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); }
  function shortTime(ts) {
    const d = new Date(ts), now = new Date();
    if (dayKey(ts) === dayKey(now)) return timeStr(ts);
    if (dayKey(ts) === dayKey(new Date(now.getTime() - 86400000))) return 'вчера';
    return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
  }
  function fullDate(ts) {
    const now = new Date(), d = new Date(ts);
    if (dayKey(ts) === dayKey(now)) return 'Сегодня';
    if (dayKey(ts) === dayKey(new Date(now.getTime() - 86400000))) return 'Вчера';
    return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
  }
  function avatar(emoji, color, size) { return '<div class="avatar ' + (size || 'sm') + '" style="background:' + esc(color) + '">' + esc(emoji) + '</div>'; }
  function me() { return data && data.user; }
  function chats() { return data ? data.chats : []; }
  function channels() { return data ? data.channels : []; }
  function catalog() { return data ? (data.catalog || []) : []; }
  function gifts() { return data ? (data.gifts || []) : []; }
  function giftModel(key) { return catalog().find(g => g.key === key) || { name: key, rarity: 'обычный', bg: '#f1ecff', accent: '#6c5ce7', price: 0 }; }
  function applyTheme() { document.body.classList.toggle('dark', theme === 'dark'); }

  /* ---------------- подарки: ручные анимированные векторные иллюстрации ---------------- */
  function giftArt(key, accent) {
    const c = esc(accent || giftModel(key).accent);
    const soft = 'stroke="' + c + '" stroke-opacity=".22" fill="none"';
    const spark = (x, y, r, delay) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" class="art-spark" style="animation-delay:${delay}s"/>`;
    const shapes = {
      heart: `<circle cx="60" cy="60" r="43" ${soft} stroke-width="1.5"/>
        <g class="art-float"><g class="art-pulse">
          <path d="M60 96 C36 76 22 62 22 45 C22 32 32 24 44 24 C52 24 57 29 60 35 C63 29 68 24 76 24 C88 24 98 32 98 45 C98 62 84 76 60 96 Z" fill="${c}"/>
          <path d="M37 44 q4 -10 13 -10" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" opacity=".85" class="art-shine"/>
        </g></g>
        <g class="art-twinkle">${spark(96, 30, 2.6, .2)}${spark(22, 86, 2, .8)}</g>`,
      teddy: `<circle cx="60" cy="60" r="43" ${soft} stroke-width="1.5"/>
        <g class="art-hop">
          <g class="art-ear-l"><circle cx="38" cy="38" r="12" fill="${c}"/><circle cx="38" cy="38" r="6" class="art-cut"/></g>
          <g class="art-ear-r"><circle cx="82" cy="38" r="12" fill="${c}"/><circle cx="82" cy="38" r="6" class="art-cut"/></g>
          <ellipse cx="60" cy="82" rx="24" ry="21" fill="${c}"/>
          <circle cx="60" cy="54" r="24" fill="${c}"/>
          <ellipse cx="60" cy="62" rx="11" ry="9" class="art-cut" opacity=".85"/>
          <circle cx="52" cy="51" r="2.8" class="art-cut art-blink"/><circle cx="68" cy="51" r="2.8" class="art-cut art-blink"/>
          <ellipse cx="60" cy="59" rx="3.4" ry="2.4" fill="${c}"/>
          <path d="M56 64 q4 4 8 0" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round"/>
          <g class="art-wave"><ellipse cx="32" cy="76" rx="8" ry="11" transform="rotate(-28 32 76)" fill="${c}"/></g>
          <ellipse cx="88" cy="76" rx="8" ry="11" transform="rotate(28 88 76)" fill="${c}"/>
        </g>
        <g class="art-twinkle">${spark(96, 26, 2.2, .3)}${spark(24, 94, 1.8, .9)}</g>`,
      giftbox: `<circle cx="60" cy="60" r="43" ${soft} stroke-width="1.5"/>
        <g class="art-hop">
          <rect x="30" y="56" width="60" height="46" rx="7" fill="${c}"/>
          <rect x="55" y="56" width="10" height="46" class="art-cut"/>
          <g class="art-bob">
            <rect x="25" y="44" width="70" height="16" rx="5" fill="${c}" opacity=".85"/>
            <rect x="55" y="44" width="10" height="16" class="art-cut"/>
            <path d="M60 44 C44 44 40 26 52 26 C58 26 60 36 60 44 Z" fill="${c}" opacity=".6"/>
            <path d="M60 44 C76 44 80 26 68 26 C62 26 60 36 60 44 Z" fill="${c}" opacity=".6"/>
          </g>
        </g>
        <g class="art-twinkle">${spark(94, 34, 2.4, .2)}${spark(24, 92, 2, .8)}</g>`,
      rose: `<circle cx="60" cy="60" r="43" ${soft} stroke-width="1.5"/>
        <g class="art-float"><g class="art-sway">
          <path d="M60 62 L60 100" fill="none" stroke="#2fa35e" stroke-width="4" stroke-linecap="round"/>
          <path d="M59 84 q-15 -3 -18 -14 q13 -3 18 14 Z" fill="#2fa35e"/>
          <path d="M61 78 q14 -4 17 -14 q-12 -2 -17 14 Z" fill="#2fa35e" opacity=".8"/>
          <circle cx="60" cy="44" r="22" fill="${c}"/>
          <path d="M44 44 a16 16 0 0 1 32 0 a11 11 0 0 1 -22 0 a6 6 0 0 1 12 0" fill="none" class="art-line" stroke-width="3.2" stroke-linecap="round"/>
          <circle cx="60" cy="44" r="3.6" fill="${c}" class="art-pulse"/>
        </g></g>
        <g class="art-twinkle">${spark(94, 30, 2.4, .2)}${spark(26, 36, 2, .7)}</g>`,
      cake: `<circle cx="60" cy="60" r="43" ${soft} stroke-width="1.5"/>
        <g class="art-float"><g class="art-bob">
          <rect x="26" y="64" width="68" height="28" rx="7" fill="${c}"/>
          <path d="M27 70 Q35 78 43 70 Q51 78 60 70 Q69 78 77 70 Q85 78 93 70" fill="none" class="art-line" stroke-width="3.5" stroke-linecap="round"/>
          <rect x="42" y="40" width="36" height="24" rx="5" fill="${c}" opacity=".85"/>
          <path d="M43 47 H77" class="art-line" stroke-width="3" opacity=".7"/>
          <rect x="53" y="24" width="4" height="16" rx="2" fill="${c}" opacity=".65"/>
          <rect x="63" y="24" width="4" height="16" rx="2" fill="${c}" opacity=".65"/>
          <path d="M55 24 C50 17 55 10 55 10 C55 10 60 17 55 24 Z" fill="#ffbe3d" class="art-flame"/>
          <path d="M65 24 C60 17 65 10 65 10 C65 10 70 17 65 24 Z" fill="#ffbe3d" class="art-flame" style="animation-delay:.25s"/>
        </g></g>
        <g class="art-twinkle">${spark(94, 32, 2.2, .4)}${spark(24, 92, 1.8, 1)}</g>`,
      bouquet: `<circle cx="60" cy="60" r="43" ${soft} stroke-width="1.5"/>
        <g class="art-float"><g class="art-sway">
          <path d="M60 98 L34 58 H86 Z" fill="${c}" opacity=".6"/>
          <path d="M60 74 L60 46 M60 68 L42 44 M60 68 L78 44" stroke="#2fa35e" stroke-width="3" stroke-linecap="round"/>
          <circle cx="60" cy="38" r="11" fill="${c}"/><circle cx="60" cy="38" r="4" class="art-cut"/>
          <circle cx="40" cy="42" r="10" fill="${c}" opacity=".85"/><circle cx="40" cy="42" r="3.5" class="art-cut"/>
          <circle cx="80" cy="42" r="10" fill="${c}" opacity=".85"/><circle cx="80" cy="42" r="3.5" class="art-cut"/>
          <path d="M34 58 L60 98 L86 58" fill="none" class="art-line" stroke-width="2.4" stroke-linejoin="round"/>
        </g></g>
        <g class="art-twinkle">${spark(94, 28, 2.4, .2)}${spark(24, 86, 2, .8)}</g>`,
      rocket: `<circle cx="60" cy="60" r="43" ${soft} stroke-width="1.5"/>
        <g class="art-speed">
          <path d="M30 82 H42" stroke="${c}" stroke-width="3" stroke-linecap="round" class="art-line-s"/>
          <path d="M20 95 H34" stroke="${c}" stroke-width="3" stroke-linecap="round" class="art-line-s s2"/>
          <path d="M84 90 H94" stroke="${c}" stroke-width="3" stroke-linecap="round" class="art-line-s s3"/>
        </g>
        <g class="art-lift">
          <path d="M60 16 C72 30 76 48 74 74 L46 74 C44 48 48 30 60 16 Z" fill="${c}"/>
          <path d="M46 60 32 76 46 74 Z M74 60 88 76 74 74 Z" fill="${c}" opacity=".72"/>
          <circle cx="60" cy="47" r="8" class="art-cut"/>
          <path d="M53 80 L60 101 L67 80 Z" fill="#ffbe3d" class="art-flame"/>
        </g>
        <g class="art-twinkle">${spark(30, 30, 2, .1)}${spark(92, 38, 1.6, .6)}</g>`,
      champagne: `<circle cx="60" cy="60" r="43" ${soft} stroke-width="1.5"/>
        <g class="art-float"><g class="art-sway">
          <rect x="53" y="18" width="14" height="14" rx="3" fill="${c}" opacity=".7"/>
          <path d="M52 32 L68 32 L74 50 L74 92 Q74 100 66 100 L54 100 Q46 100 46 92 L46 50 Z" fill="${c}"/>
          <rect x="50" y="58" width="20" height="22" rx="3" class="art-cut"/>
          <path d="M53 76 h14" class="art-line" stroke-width="2.5" stroke-linecap="round"/>
          <circle cx="60" cy="14" r="3" fill="${c}" class="art-pulse"/>
        </g></g>
        <g class="art-twinkle">${spark(92, 32, 2.6, .2)}${spark(26, 38, 2.2, .8)}</g>`,
      trophy: `<circle cx="60" cy="60" r="43" ${soft} stroke-width="1.5"/>
        <g class="art-float"><g class="art-bob">
          <path d="M36 26 H84 V52 Q84 72 60 74 Q36 72 36 52 Z" fill="${c}"/>
          <path d="M36 34 H24 Q24 54 40 54 M84 34 H96 Q96 54 80 54" fill="none" stroke="${c}" stroke-width="5" stroke-linecap="round"/>
          <rect x="55" y="72" width="10" height="14" fill="${c}" opacity=".85"/>
          <rect x="38" y="86" width="44" height="10" rx="3" fill="${c}"/>
          <path d="M52 42 l4 4 8 -8" fill="none" class="art-line" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
        </g></g>
        <g class="art-twinkle">${spark(26, 28, 3, 0)}${spark(94, 26, 3, .5)}</g>`,
      ring: `<circle cx="60" cy="60" r="43" ${soft} stroke-width="1.5"/>
        <g class="art-float"><g class="art-rock">
          <circle cx="60" cy="72" r="24" fill="none" stroke="${c}" stroke-width="9"/>
          <path d="M44 46 L52 28 H68 L76 46 L60 60 Z" fill="${c}"/>
          <path d="M52 28 H68 L60 60 Z" class="art-cut" opacity=".35"/>
          <path d="M52 28 L44 46 L60 60" fill="none" class="art-line" stroke-width="2"/>
        </g></g>
        <g class="art-twinkle">${spark(92, 26, 3, .1)}${spark(28, 42, 2.4, .7)}</g>`,
      gem: `<circle cx="60" cy="60" r="43" ${soft} stroke-width="1.5"/>
        <g class="art-float"><g class="art-sway">
          <path d="M60 20 94 48 60 100 26 48 Z" fill="${c}"/>
          <path d="M60 20 48 48 60 100 72 48 Z" class="art-cut" opacity=".35"/>
          <path d="M26 48 H94 M48 48 60 20 72 48" class="art-line" stroke-width="2" fill="none" opacity=".85"/>
          <path d="M42 43 52 31" stroke="#fff" stroke-width="3.2" stroke-linecap="round" class="art-shine"/>
        </g></g>
        <g class="art-twinkle">${spark(92, 28, 2.2, .4)}${spark(26, 84, 1.8, 1)}</g>`,
      eternalrose: `<circle cx="60" cy="60" r="43" ${soft} stroke-width="1.5"/>
        <g class="art-float">
          <path d="M32 88 A28 28 0 0 1 88 88" fill="none" stroke="${c}" stroke-width="2.5" opacity=".45"/>
          <rect x="30" y="88" width="60" height="9" rx="4" fill="${c}" opacity=".8"/>
          <path d="M60 88 L60 60" stroke="#2fa35e" stroke-width="3" stroke-linecap="round"/>
          <circle cx="60" cy="46" r="16" fill="${c}" class="art-pulse"/>
          <path d="M48 46 a12 12 0 0 1 24 0 a8 8 0 0 1 -16 0" fill="none" class="art-line" stroke-width="2.6" stroke-linecap="round"/>
        </g>
        <g class="art-twinkle">${spark(92, 26, 2.6, .2)}${spark(28, 30, 2, .7)}</g>`,
      snowglobe: `<circle cx="60" cy="60" r="43" ${soft} stroke-width="1.5"/>
        <g class="art-float"><g class="art-sway">
          <circle cx="60" cy="50" r="30" fill="${c}" opacity=".45" stroke="${c}" stroke-width="2.5"/>
          <path d="M60 30 L48 58 H72 Z" fill="#2fa35e"/>
          <rect x="57" y="58" width="6" height="12" fill="#8c6239"/>
          <circle cx="42" cy="40" r="2.4" fill="#fff" class="art-pulse"/>
          <circle cx="78" cy="44" r="2" fill="#fff" class="art-pulse" style="animation-delay:.5s"/>
          <circle cx="52" cy="68" r="2" fill="#fff" class="art-pulse" style="animation-delay:.9s"/>
          <path d="M38 82 H82 L76 96 H44 Z" fill="${c}"/>
        </g></g>
        <g class="art-twinkle">${spark(94, 28, 2.2, .3)}${spark(26, 84, 1.8, .9)}</g>`,
      genielamp: `<circle cx="60" cy="60" r="43" ${soft} stroke-width="1.5"/>
        <g class="art-float"><g class="art-tilt">
          <path d="M40 68 Q36 50 56 46 Q80 42 84 62 Q86 80 62 84 Q44 86 40 68 Z" fill="${c}"/>
          <path d="M40 62 L22 54 L38 72 Z" fill="${c}" opacity=".85"/>
          <path d="M80 54 Q102 50 96 68 Q92 76 82 74" fill="none" stroke="${c}" stroke-width="5" stroke-linecap="round"/>
          <path d="M54 46 L58 34 H68 L72 46" fill="${c}" opacity=".7"/>
          <circle cx="62" cy="65" r="8" class="art-cut"/>
          <path d="M62 58 a7 7 0 1 0 0 14" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round"/>
        </g></g>
        <g class="art-twinkle">${spark(92, 30, 3, .1)}${spark(28, 32, 2, .8)}</g>`,
      durovcap: `<circle cx="60" cy="60" r="43" ${soft} stroke-width="1.5"/>
        <g class="art-float"><g class="art-bob">
          <path d="M28 66 Q30 34 60 34 Q90 34 92 66 Z" fill="${c}"/>
          <path d="M28 66 Q54 58 96 66 Q98 78 78 78 L34 76 Z" fill="${c}" opacity=".72"/>
          <circle cx="60" cy="34" r="4" fill="${c}" opacity=".7"/>
          <path d="M44 56 H76" class="art-line" stroke-width="2.5" stroke-linecap="round" opacity=".6"/>
        </g></g>
        <g class="art-twinkle">${spark(94, 30, 2.6, .2)}${spark(26, 86, 2, .8)}</g>`,
      perfume: `<circle cx="60" cy="60" r="43" ${soft} stroke-width="1.5"/>
        <g class="art-float"><g class="art-sway">
          <rect x="52" y="20" width="16" height="14" rx="3" fill="${c}" opacity=".75"/>
          <rect x="48" y="34" width="24" height="8" rx="2" fill="${c}" opacity=".55"/>
          <rect x="34" y="42" width="52" height="50" rx="12" fill="${c}"/>
          <rect x="42" y="54" width="36" height="28" rx="7" class="art-cut"/>
          <path d="M50 68 q10 -10 20 0" fill="none" stroke="${c}" stroke-width="2.5" stroke-linecap="round" class="art-pulse"/>
        </g></g>
        <g class="art-twinkle">${spark(92, 32, 2.6, .3)}${spark(26, 38, 2, .9)}</g>`,
      pepe: `<circle cx="60" cy="60" r="43" ${soft} stroke-width="1.5"/>
        <g class="art-hop">
          <ellipse cx="60" cy="80" rx="28" ry="22" fill="${c}"/>
          <ellipse cx="60" cy="52" rx="30" ry="24" fill="${c}"/>
          <circle cx="47" cy="40" r="11" fill="${c}"/><circle cx="73" cy="40" r="11" fill="${c}"/>
          <circle cx="47" cy="40" r="6" class="art-cut"/><circle cx="73" cy="40" r="6" class="art-cut"/>
          <circle cx="48" cy="40" r="2.6" fill="#2b2b3a" class="art-blink"/><circle cx="72" cy="40" r="2.6" fill="#2b2b3a" class="art-blink"/>
          <circle cx="45" cy="56" r="3.5" class="art-cut" opacity=".5"/>
          <circle cx="75" cy="56" r="3.5" class="art-cut" opacity=".5"/>
          <path d="M42 62 Q60 76 78 62" fill="none" class="art-line" stroke-width="3" stroke-linecap="round"/>
          <g class="art-wave"><ellipse cx="32" cy="78" rx="8" ry="10" transform="rotate(-25 32 78)" fill="${c}"/></g>
          <ellipse cx="88" cy="78" rx="8" ry="10" transform="rotate(25 88 78)" fill="${c}"/>
        </g>
        <g class="art-twinkle">${spark(96, 26, 2.2, .3)}${spark(24, 94, 1.8, .9)}</g>`
    };
    return `<svg viewBox="0 0 120 120" class="gift-svg" aria-hidden="true">${shapes[key] || shapes.crescent}</svg>`;
  }

  const STYLE_NAMES = { classic: 'Классика', silver: 'Серебро', gold: 'Золото', midnight: 'Полночь' };
  const RARITY_NAMES = { 'обычный': 'Обычный', 'редкий': 'Редкий', 'эпический': 'Эпический', 'легендарный': 'Легендарный' };
  function giftTileHtml(g, extra, revealId) {
    const m = giftModel(g.key || g.giftKey);
    const act = revealId ? ' data-action="reveal-gift" data-gift="' + esc(revealId) + '"' : '';
    return `<div class="gift-art gift-art-${esc(g.style || 'classic')}"${act} style="--g-bg:${esc(m.bg)};--g-accent:${esc(m.accent)}">
      ${giftArt(g.key || g.giftKey, m.accent)}
      ${g.nft ? '<span class="nft-tag">NFT #' + Number(g.serial || 1) + '</span>' : ''}
      ${extra || ''}
    </div>`;
  }

  /* ---------------- анимация открытия подарка ---------------- */
  let revealTimer = null;
  function findGiftById(id) {
    const mine = gifts().find(g => g.id === id);
    if (mine) return mine;
    for (const c of chats()) for (const m of c.messages) if (m.gift && m.gift.id === id) return m.gift;
    return null;
  }
  function closeReveal() {
    if (revealTimer) { clearTimeout(revealTimer); revealTimer = null; }
    const ov = document.getElementById('reveal-overlay');
    if (ov) ov.remove();
  }
  function openGiftReveal(gift) {
    if (!gift) return;
    closeReveal();
    const m = giftModel(gift.key);
    const own = !!(gift.ownerId && me() && gift.ownerId === me().id);
    const ov = document.createElement('div');
    ov.id = 'reveal-overlay';
    ov.className = 'reveal-overlay';
    const rays = Array.from({ length: 16 }, (_, i) => {
      const a = i * 22.5 * Math.PI / 180, r1 = 50, r2 = i % 2 ? 80 : 94;
      return `<line x1="${(70 + Math.cos(a) * r1).toFixed(1)}" y1="${(70 + Math.sin(a) * r1).toFixed(1)}" x2="${(70 + Math.cos(a) * r2).toFixed(1)}" y2="${(70 + Math.sin(a) * r2).toFixed(1)}" stroke="${esc(m.accent)}" stroke-width="${i % 2 ? 3 : 4.5}" stroke-linecap="round"/>`;
    }).join('');
    const palette = [m.accent, '#f7c948', '#ff7eb6', '#4ad0c3', '#ff9f43', '#8f7bff'];
    const shards = Array.from({ length: 32 }, (_, i) => {
      const ang = (i * 137.5 + (i % 5) * 9) * Math.PI / 180;
      const dist = 120 + (i % 7) * 16;
      const dx = Math.round(Math.cos(ang) * dist), dy = Math.round(Math.sin(ang) * dist + 95);
      const rot = (i % 2 ? 1 : -1) * (200 + (i % 6) * 70);
      const shape = ['', ' round', ' bar', ' tri'][i % 4];
      return `<i class="confetti${shape}" style="--pc:${palette[i % palette.length]};--dx:${dx}px;--dy:${dy}px;--rot:${rot}deg;--delay:${((i % 5) * 0.035).toFixed(3)}s;left:${42 + (i % 8) * 2}%"></i>`;
    }).join('');
    ov.innerHTML = `<div class="reveal-stage" style="--g-bg:${esc(m.bg)};--g-accent:${esc(m.accent)}">
      <svg viewBox="0 0 140 140" class="reveal-rays" aria-hidden="true">${rays}</svg>
      <div class="confetti-layer" aria-hidden="true">${shards}</div>
      <div class="reveal-box" aria-hidden="true">
        <svg viewBox="0 0 140 140" class="reveal-box-svg">
          <rect x="26" y="60" width="88" height="62" rx="10" fill="${esc(m.accent)}"/>
          <rect x="63" y="60" width="14" height="62" fill="${esc(m.bg)}"/>
          <g class="reveal-lid">
            <rect x="20" y="44" width="100" height="22" rx="7" fill="${esc(m.accent)}" opacity=".86"/>
            <rect x="63" y="44" width="14" height="22" fill="${esc(m.bg)}"/>
            <path d="M70 44 C52 44 48 25 60 25 C66 25 70 33 70 44 Z" fill="${esc(m.bg)}"/>
            <path d="M70 44 C88 44 92 25 80 25 C74 25 70 33 70 44 Z" fill="${esc(m.bg)}"/>
          </g>
        </svg>
        <span class="reveal-ring" aria-hidden="true"></span>
      </div>
      <div class="reveal-result">
        ${giftTileHtml(gift)}
        <div class="reveal-name">${esc(gift.name)}</div>
        <div class="reveal-sub">${esc(RARITY_NAMES[gift.rarity] || gift.rarity)}${gift.nft ? ' · NFT #' + Number(gift.serial || 1) + ' · ' + esc(STYLE_NAMES[gift.style] || 'Классика') : ''}</div>
        ${gift.caption ? '<div class="reveal-caption">' + esc(gift.caption) + '</div>' : ''}
        ${gift.senderName && !own ? '<div class="reveal-from">от ' + esc(gift.senderName) + '</div>' : ''}
        <div class="reveal-actions">
          <button class="btn btn-primary reveal-btn" data-action="close-reveal">${gift.nft && own ? 'Мой NFT ✨' : 'Забрать подарок 🎁'}</button>
          <button class="btn btn-ghost reveal-replay" data-action="replay-reveal">↻ Показать ещё раз</button>
        </div>
      </div>
    </div>`;
    document.body.appendChild(ov);
    ov.addEventListener('click', e => {
      if (e.target.closest('[data-action="replay-reveal"]')) { openGiftReveal(gift); return; }
      if (e.target.closest('[data-action="close-reveal"]')) { closeReveal(); return; }
      if (!ov.classList.contains('stage-open')) { if (revealTimer) clearTimeout(revealTimer); ov.classList.add('stage-open'); }
    });
    revealTimer = setTimeout(() => { revealTimer = null; ov.classList.add('stage-open'); }, 1000);
  }

  function toast(msg) {
    const el = document.createElement('div'); el.className = 'toast'; el.textContent = msg;
    document.getElementById('toast-root').appendChild(el);
    setTimeout(() => el.remove(), 2800);
  }

  /* ---------------- автообновление ---------------- */
  function startPolling() {
    clearInterval(pollTimer);
    pollTimer = setInterval(async () => {
      if (!token || !data || document.hidden || document.querySelector('.modal-overlay')) return;
      try {
        const fresh = await api('/api/state');
        if (fresh.version !== data.version) { data = fresh; onDataChanged(); }
      } catch (e) { /* следующая попытка */ }
    }, 2000);
  }
  function onDataChanged() {
    if (!me()) return;
    updateDrawer();
    renderChatList();
    if (ui.openChatId) renderMessagesOnly();
    if (ui.tab === 'news') renderNews();
    updateUnreadBadge();
  }

  /* ---------------- экран входа ---------------- */
  function renderAuth() {
    document.querySelectorAll('.auth-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === ui.authTab));
    const reg = ui.authTab === 'register';
    document.getElementById('auth-fields').innerHTML = reg ? `
      <div class="field"><label>Имя пользователя</label><input name="username" placeholder="например, luna_user" maxlength="24" required></div>
      <div class="field"><label>Номер телефона</label><input name="phone" inputmode="tel" placeholder="+7 999 123-45-67" required></div>
      <div class="field"><label>Пароль</label><input name="password" type="password" placeholder="минимум 6 символов" required></div>
      <div class="field"><label>Повторите пароль</label><input name="confirm" type="password" placeholder="ещё раз пароль" required></div>
    ` : `
      <div class="field"><label>Логин</label><input name="login" placeholder="+7... или @username" required></div>
      <div class="field"><label>Пароль</label><input name="password" type="password" placeholder="ваш пароль" required></div>
    `;
    document.getElementById('auth-submit').textContent = reg ? 'Создать аккаунт' : 'Войти';
    document.getElementById('auth-error').classList.add('hidden');
  }
  function authError(msg) { const e = document.getElementById('auth-error'); e.textContent = msg; e.classList.remove('hidden'); }

  async function authSubmit(form) {
    const fd = new FormData(form), err = document.getElementById('auth-error');
    err.classList.add('hidden');
    try {
      if (ui.authTab === 'register') {
        const username = String(fd.get('username') || '').trim().replace(/^@/, '');
        const phone = String(fd.get('phone') || '').trim(), pass = String(fd.get('password') || '');
        if (username.length < 3 || username.length > 24 || !/^[\wа-яА-ЯёЁ]+$/.test(username)) return authError('Имя пользователя: 3–24 символа, буквы, цифры или _');
        if (digits(phone).length < 10) return authError('Введите корректный номер телефона');
        if (pass.length < 6) return authError('Пароль должен быть не короче 6 символов');
        if (pass !== String(fd.get('confirm') || '')) return authError('Пароли не совпадают');
        const res = await api('/api/register', { method: 'POST', body: { username, phone, password: pass } });
        token = res.token; localStorage.setItem(TOKEN_KEY, token); apply(res); showApp(); toast('Добро пожаловать в LunaGram 🌙');
      } else {
        const res = await api('/api/login', { method: 'POST', body: { login: String(fd.get('login') || '').trim(), password: String(fd.get('password') || '') } });
        token = res.token; localStorage.setItem(TOKEN_KEY, token); apply(res); showApp(); toast('С возвращением, ' + res.state.user.name + '!');
      }
    } catch (e) { authError(e.message); }
  }

  function showApp() {
    document.getElementById('auth-screen').classList.add('hidden');
    document.getElementById('app-screen').classList.remove('hidden');
    applyTheme(); updateDrawer(); switchTab(ui.tab); startPolling();
  }
  function logout(silent) {
    if (token && !silent) api('/api/logout', { method: 'POST' }).catch(() => {});
    clearInterval(pollTimer);
    token = null; data = null; localStorage.removeItem(TOKEN_KEY);
    ui.openChatId = null; ui.channelViewId = null;
    document.getElementById('app-screen').classList.add('hidden');
    document.getElementById('auth-screen').classList.remove('hidden');
    ui.authTab = 'login'; renderAuth(); closeDrawer();
  }

  /* ---------------- навигация ---------------- */
  function switchTab(tab) {
    ui.tab = tab;
    ['chats', 'news', 'settings'].forEach(t => document.getElementById('page-' + t).classList.toggle('hidden', t !== tab));
    document.querySelectorAll('.bottom-nav .nav-item').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    closeDrawer(); updateUnreadBadge(); renderTab();
  }
  function renderTab() {
    if (!me()) return;
    if (ui.tab === 'chats') { renderChatList(); renderConversation(); }
    else if (ui.tab === 'news') renderNews();
    else renderSettings();
  }
  function updateUnreadBadge() {
    const n = chats().reduce((a, c) => a + (c.unread || 0), 0);
    const b = document.getElementById('nav-unread');
    b.textContent = n > 99 ? '99+' : n;
    b.classList.toggle('hidden', !n || ui.tab === 'chats');
  }
  function updateDrawer() {
    if (!me()) return;
    document.getElementById('drawer-name').textContent = me().name;
    document.getElementById('drawer-phone').textContent = me().phone;
    document.getElementById('drawer-avatar').textContent = me().emoji;
    document.getElementById('drawer-avatar').style.background = me().color;
  }
  function openDrawer() { document.getElementById('drawer').classList.remove('hidden'); document.querySelector('.drawer-overlay').classList.remove('hidden'); }
  function closeDrawer() { document.getElementById('drawer').classList.add('hidden'); document.querySelector('.drawer-overlay').classList.add('hidden'); }

  /* ---------------- чаты ---------------- */
  function renderChatList(query) {
    const box = document.getElementById('chat-list');
    const q = (query === undefined ? (document.getElementById('chat-search').value || '') : query).trim().toLowerCase();
    let list = chats().slice();
    if (q) list = list.filter(c => c.title.toLowerCase().includes(q) || c.messages.some(m => m.text.toLowerCase().includes(q)));
    if (!list.length) { box.innerHTML = '<div class="empty-search">' + (q ? 'Ничего не найдено 🌙' : 'Нажмите ✎, чтобы начать чат') + '</div>'; return; }
    box.innerHTML = list.map(c => {
      const last = c.messages[c.messages.length - 1];
      const preview = !last ? 'Нет сообщений'
        : last.kind === 'gift' && last.gift ? (last.from === 'me' ? 'Вы: ' : '') + '🎁 Подарок «' + last.gift.name + '»'
        : (last.from === 'me' ? 'Вы: ' : '') + last.text;
      return `<div class="chat-item ${c.id === ui.openChatId ? 'active' : ''}" data-action="open-chat" data-id="${esc(c.id)}">
        ${avatar(c.emoji, c.color, 'sm')}
        <div class="chat-item-body">
          <div class="chat-item-top"><span class="chat-item-name">${c.pinned ? '📌 ' : ''}${esc(c.title)}</span><span class="chat-item-time">${last ? shortTime(last.ts) : ''}</span></div>
          <div class="chat-item-bottom"><span class="chat-item-preview">${esc(preview)}</span>${c.unread ? '<span class="unread">' + c.unread + '</span>' : ''}</div>
        </div>
      </div>`;
    }).join('');
  }

  async function openChat(id) {
    const c = chats().find(x => x.id === id); if (!c) return;
    ui.openChatId = id;
    document.getElementById('empty-conversation').classList.add('hidden');
    document.getElementById('conversation-pane').classList.add('open');
    renderChatList(); renderConversation(); updateUnreadBadge();
    try { apply(await api('/api/chats/' + encodeURIComponent(id) + '/read', { method: 'POST' })); renderChatList(); updateUnreadBadge(); }
    catch (e) { /* ignore */ }
  }

  function messagesHtml(c) {
    let html = '', prevDay = '';
    c.messages.forEach(m => {
      const dk = dayKey(m.ts);
      if (dk !== prevDay) { html += '<div class="date-sep"><span>' + fullDate(m.ts) + '</span></div>'; prevDay = dk; }
      if (m.kind === 'gift' && m.gift) {
        const g = m.gift;
        html += `<div class="msg-row ${m.from === 'me' ? 'out' : ''}"><div class="bubble gift-bubble">
          <div class="gift-msg-head">🎁 ${m.from === 'me' ? 'Вы отправили подарок' : esc(g.senderName) + ' отправил(а) подарок'}</div>
          ${giftTileHtml(g, '<span class="gift-msg-rarity">' + esc(RARITY_NAMES[g.rarity] || g.rarity) + '</span>', g.id)}
          <div class="gift-msg-name">${esc(g.name)}${g.nft ? ' <span class="nft-inline">NFT #' + Number(g.serial) + '</span>' : ''}</div>
          ${g.caption ? '<div class="gift-msg-caption">' + esc(g.caption) + '</div>' : ''}
          <div class="msg-meta">${timeStr(m.ts)}${m.from === 'me' ? '<span class="msg-check">✓✓</span>' : ''}</div>
        </div></div>`;
      } else {
        html += `<div class="msg-row ${m.from === 'me' ? 'out' : ''}"><div class="bubble">${esc(m.text)}<div class="msg-meta">${timeStr(m.ts)}${m.from === 'me' ? '<span class="msg-check">✓✓</span>' : ''}</div></div></div>`;
      }
    });
    return html;
  }
  function renderMessagesOnly() {
    const c = chats().find(x => x.id === ui.openChatId), area = document.getElementById('messages-area');
    if (!c || !area) return;
    const nearBottom = area.scrollHeight - area.scrollTop - area.clientHeight < 140;
    area.innerHTML = messagesHtml(c);
    if (nearBottom) area.scrollTop = area.scrollHeight;
  }
  function renderConversation() {
    const c = chats().find(x => x.id === ui.openChatId);
    const box = document.getElementById('conversation');
    if (!c) {
      box.classList.add('hidden');
      document.getElementById('empty-conversation').classList.remove('hidden');
      document.getElementById('conversation-pane').classList.remove('open');
      return;
    }
    box.classList.remove('hidden');
    box.innerHTML = `<div class="conv-header">
        <button class="icon-btn back-btn" data-action="back-chat" title="Назад">←</button>
        ${avatar(c.emoji, c.color, 'sm')}
        <div class="conv-header-text"><div class="conv-title">${esc(c.title)}</div><div class="conv-status">${esc(c.status || '')}</div></div>
        <button class="icon-btn" data-action="send-gift" data-id="${esc(c.peerId || '')}" title="Отправить подарок">🎁</button>
        <button class="icon-btn" data-action="toast-info" title="Поиск">🔍</button>
        <button class="icon-btn" data-action="toast-info" title="Ещё">⋮</button>
      </div>
      <div class="messages-area" id="messages-area">${messagesHtml(c)}</div>
      <div class="composer">
        <button class="icon-btn" data-action="attach" title="Прикрепить">📎</button>
        <textarea class="composer-input" id="message-input" rows="1" placeholder="Напишите сообщение..."></textarea>
        <button class="icon-btn" data-action="emoji" data-emoji="😊" title="Эмодзи">😊</button>
        <button class="send-btn" data-action="send-message" title="Отправить"><svg viewBox="0 0 24 24"><path d="M3 20.5 22 12 3 3.5 3 10l13 2L3 14v6.5Z"/></svg></button>
      </div>`;
    const area = document.getElementById('messages-area'); area.scrollTop = area.scrollHeight;
    const input = document.getElementById('message-input');
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); } });
  }
  async function sendMessage() {
    const input = document.getElementById('message-input'); if (!input) return;
    const text = input.value.trim(); if (!text || !ui.openChatId) return;
    input.value = ''; input.style.height = 'auto';
    try {
      apply(await api('/api/chats/' + encodeURIComponent(ui.openChatId) + '/messages', { method: 'POST', body: { text } }));
      renderConversation(); renderChatList(); updateUnreadBadge();
    } catch (e) { toast(e.message); input.value = text; }
  }

  /* ---------------- новости ---------------- */
  function renderNews() {
    const root = document.getElementById('news-content');
    if (ui.channelViewId) { renderChannelView(root, ui.channelViewId); return; }
    root.innerHTML = `<div class="section-head">
        <div><div class="section-title">Новости</div><div class="section-sub">Только LunaNew 🌙</div></div>
      </div>
      <div class="segmented">
        <button class="${ui.newsTab === 'feed' ? 'active' : ''}" data-action="news-tab" data-tab="feed">Лента</button>
        <button class="${ui.newsTab === 'channels' ? 'active' : ''}" data-action="news-tab" data-tab="channels">Каналы</button>
      </div>
      <div id="news-body"></div>`;
    const body = document.getElementById('news-body');
    if (ui.newsTab === 'feed') {
      const posts = [];
      channels().filter(c => c.id === 'ch_lunanew' && c.subscribed).forEach(c => c.posts.forEach(p => posts.push({ c, p })));
      posts.sort((a, b) => b.p.ts - a.p.ts);
      body.innerHTML = posts.length ? posts.map(({ c, p }) => `<div class="card post-item">
          <div class="post-head">${avatar(c.emoji, c.color, 'sm')}
            <div><div class="post-author">${esc(c.name)} ${c.verified ? '<span class="verified">✔</span>' : ''}</div>
            <div class="post-date">@${esc(c.username)} · ${fullDate(p.ts)}, ${timeStr(p.ts)}</div></div></div>
          <div class="post-text">${esc(p.text)}</div>
          <div class="post-foot">
          <span data-action="open-channel" data-id="${esc(c.id)}" style="cursor:pointer;color:var(--accent)">Открыть канал →</span></div>
        </div>`).join('') : '<div class="card"><div class="empty-search">Вы ни на кого не подписаны.<br>Зайдите во вкладку «Каналы» 🌙</div></div>';
    } else {
      body.innerHTML = channels().filter(c => c.id === 'ch_lunanew').map(c => `<div class="card channel-row" data-action="open-channel" data-id="${esc(c.id)}">
        ${avatar(c.emoji, c.color, 'md')}
        <div class="channel-info">
          <div class="channel-name">${esc(c.name)} ${c.verified ? '<span class="verified">✔</span>' : ''} ${c.ownerId === me().id ? '<span class="verified">🌟</span>' : ''}</div>
          <div class="channel-meta">@${esc(c.username)} · ${c.posts.length} постов</div>
        </div>
      </div>`).join('');
    }
  }

  function renderChannelView(root, id) {
    const c = channels().find(x => x.id === id);
    if (!c) { ui.channelViewId = null; renderNews(); return; }
    const owner = c.ownerId === me().id;
    root.innerHTML = `<button class="btn btn-ghost btn-sm" data-action="back-news" style="margin-bottom:14px">← Назад к новостям</button>
      <div class="card">
        <div class="channel-hero">
          ${avatar(c.emoji, c.color, 'xl')}
          <div class="channel-title">${esc(c.name)} ${c.verified ? '<span class="verified">✔</span>' : ''}</div>
          <div class="channel-username">@${esc(c.username)}</div>
          <div class="channel-desc">${esc(c.desc || 'Описание отсутствует')}</div>
          <div class="channel-stats"><span><b>${c.posts.length}</b> постов</span></div>
          <div class="channel-actions">
            ${owner ? '<button class="btn btn-primary btn-sm" data-action="focus-post">✎ Написать пост</button>' : ''}
          </div>
        </div>
        ${c.posts.length ? c.posts.map(p => `<div class="post-item">
            <div class="post-head"><div class="post-author">${esc(c.name)}</div><div class="post-date">${fullDate(p.ts)}, ${timeStr(p.ts)}</div></div>
            <div class="post-text">${esc(p.text)}</div>
            <div class="post-foot"></div>
          </div>`).join('') : '<div class="empty-search">Пока нет постов 🌙</div>'}
        ${owner ? `<div class="composer">
          <textarea class="composer-input" id="channel-post-input" rows="1" placeholder="Напишите пост в свой канал..."></textarea>
          <button class="send-btn" data-action="post-to-channel" title="Опубликовать"><svg viewBox="0 0 24 24"><path d="M3 20.5 22 12 3 3.5 3 10l13 2L3 14v6.5Z"/></svg></button>
        </div>` : ''}
      </div>`;
    const pin = document.getElementById('channel-post-input');
    if (pin) pin.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); postToChannel(); } });
  }

  async function subscribe(id) {
    try { apply(await api('/api/channels/' + encodeURIComponent(id) + '/subscribe', { method: 'POST' })); renderNews(); }
    catch (e) { toast(e.message); }
  }
  async function postToChannel() {
    const input = document.getElementById('channel-post-input'); if (!input) return;
    const text = input.value.trim(); if (!text) return;
    try {
      apply(await api('/api/channels/' + encodeURIComponent(ui.channelViewId) + '/posts', { method: 'POST', body: { text } }));
      renderNews(); toast('Пост опубликован 🌙');
    } catch (e) { toast(e.message); }
  }
  function openCreateChannelModal() {
    const emoji = '🌙', color = '#6c5ce7';
    openModal(`<h3>Создать канал</h3><p class="modal-sub">Канал — способ делиться новостями с подписчиками</p>
      <form id="channel-form">
        <div class="field"><label>Название канала</label><input name="name" placeholder="Мой канал" maxlength="40" required></div>
        <div class="field"><label>Имя пользователя (@...)</label><input name="username" placeholder="mychannel" maxlength="32" required></div>
        <div class="field"><label>Описание</label><input name="desc" placeholder="О чём ваш канал?" maxlength="200"></div>
        <div class="field"><label>Иконка</label><div class="emoji-picker" id="emoji-picker">
          ${EMOJIS.map(e => `<button type="button" data-action="pick-emoji" data-emoji="${e}" class="${e === emoji ? 'selected' : ''}">${e}</button>`).join('')}</div></div>
        <div class="field"><label>Цвет аватара</label><div class="color-picker" id="color-picker">
          ${COLORS.map(c => `<button type="button" data-action="pick-color" data-color="${c}" class="${c === color ? 'selected' : ''}" style="background:${c}"></button>`).join('')}</div></div>
        <input type="hidden" name="emoji" id="ch-emoji" value="${emoji}"><input type="hidden" name="color" id="ch-color" value="${color}">
        <div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="close-modal">Отмена</button><button type="submit" class="btn btn-primary">Создать канал</button></div>
      </form>`);
  }
  async function createChannel(form) {
    const fd = new FormData(form);
    try {
      const res = await api('/api/channels', { method: 'POST', body: {
        name: String(fd.get('name') || '').trim(), username: String(fd.get('username') || '').trim(),
        desc: String(fd.get('desc') || ''), emoji: String(fd.get('emoji') || '🌙'), color: String(fd.get('color') || '#6c5ce7')
      } });
      apply(res); closeModal(); ui.channelViewId = res.channelId; ui.newsTab = 'channels'; renderNews(); toast('Канал создан 🌙');
    } catch (e) { toast(e.message); }
  }

  /* ---------------- настройки ---------------- */
  function renderSettings() {
    const u = me(); if (!u) return;
    document.getElementById('settings-content').innerHTML = `
      <div class="section-head"><div><div class="section-title">Настройки</div><div class="section-sub">Ваш профиль и LunaGram</div></div></div>
      <div class="card profile-card">${avatar(u.emoji, u.color, 'lg')}
        <div class="profile-info"><h3>${esc(u.name)}${(() => { const dg = data.displayedGiftId ? gifts().find(g => g.id === data.displayedGiftId) : null; return dg ? ' <span class="profile-gift-badge" title="' + esc(dg.name) + '">' + giftArt(dg.key, giftModel(dg.key).accent) + '</span>' : ''; })()}</h3><p>@${esc(u.username)} · ${esc(u.phone)}</p><p class="profile-balance">🌙 ${Number(u.balance || 0).toLocaleString('ru-RU')} лун</p></div></div>
      <div class="card gifts-entry">
        <div class="gifts-entry-left">
          <div class="gifts-entry-title">🎁 Подарки и NFT</div>
          <div class="gifts-entry-sub">${gifts().length ? 'В коллекции: ' + gifts().length + ' · NFT: ' + gifts().filter(g => g.nft).length : 'Отправляйте подарки и собирайте коллекцию'}</div>
        </div>
        <div class="gifts-entry-actions">
          <button class="btn btn-primary btn-sm" data-action="open-gift-send">Отправить</button>
          <button class="btn btn-ghost btn-sm" data-action="open-gifts">Коллекция</button>
        </div>
      </div>
      <div class="card settings-card"><h4>Редактировать профиль</h4>
        <form id="settings-form"><div class="settings-grid">
          <div class="field"><label>Имя</label><input name="name" value="${esc(u.name)}" required></div>
          <div class="field"><label>Новый пароль (если нужен)</label><input name="password" type="password" placeholder="не менять — оставьте пустым"></div>
        </div>
        <div class="field"><label>Иконка профиля</label><div class="emoji-picker" id="profile-emoji-picker">
          ${EMOJIS.map(e => `<button type="button" data-action="pick-profile-emoji" data-emoji="${e}" class="${e === u.emoji ? 'selected' : ''}">${e}</button>`).join('')}
        </div></div>
        <div class="field"><label>Цвет профиля</label><div class="color-picker" id="profile-color-picker">
          ${COLORS.map(c => `<button type="button" data-action="pick-profile-color" data-color="${c}" class="${c === u.color ? 'selected' : ''}" style="background:${c}"></button>`).join('')}
        </div></div>
        <input type="hidden" name="emoji" id="prof-emoji" value="${esc(u.emoji)}">
        <input type="hidden" name="color" id="prof-color" value="${esc(u.color)}">
        <button type="submit" class="btn btn-primary btn-sm">Сохранить изменения</button>
        </form>
        <p class="auth-hint">Логин и номер телефона закреплены за владельцем</p>
      </div>
      <div class="card settings-card"><h4>Валюта LunaGram</h4>
        <div class="balance-box"><div class="balance-amount">🌙 ${Number(u.balance || 0).toLocaleString('ru-RU')}</div><div class="balance-label">лун на балансе</div></div>
        <button class="btn btn-primary btn-sm" data-action="earn">＋ Получить 25 🌙</button>
      </div>
      <div class="card settings-card"><h4>Приложение</h4>
        <div class="setting-row"><div><div class="setting-label">🌙 Тёмная тема</div><div class="setting-desc">Комфортное общение ночью</div></div><button class="switch ${theme === 'dark' ? 'on' : ''}" data-action="toggle-theme"></button></div>
        <div class="setting-row"><div><div class="setting-label">🔔 Уведомления</div><div class="setting-desc">Показывать новые сообщения</div></div><button class="switch ${notifications ? 'on' : ''}" data-action="toggle-notifications"></button></div>
        <div class="setting-row"><div><div class="setting-label">🌐 Сервер</div><div class="setting-desc">Личный доступ владельца</div></div><span style="color:var(--accent);font-weight:700">онлайн</span></div>
      </div>
      <div class="logout-wrap"><button class="btn btn-danger" data-action="logout">Выйти из аккаунта</button></div>`;
  }
  async function saveSettings(form) {
    const fd = new FormData(form);
    try {
      apply(await api('/api/update-profile', { method: 'POST', body: {
        name: String(fd.get('name') || '').trim(),
        password: String(fd.get('password') || ''),
        emoji: String(fd.get('emoji') || '🌙'),
        color: String(fd.get('color') || '#6c5ce7')
      } }));
      updateDrawer(); renderSettings(); toast('Изменения сохранены');
    } catch (e) { toast(e.message); }
  }

  async function earnLuna() {
    try { apply(await api('/api/earn', { method: 'POST' })); renderSettings(); toast('+25 🌙 зачислено'); }
    catch (e) { toast(e.message); }
  }

  /* ---------------- модалки ---------------- */
  function openModal(html) { document.getElementById('modal-root').innerHTML = '<div class="modal-overlay" data-action="close-modal"><div class="modal">' + html + '</div></div>'; }
  function closeModal() { document.getElementById('modal-root').innerHTML = ''; }
  function chatFindResultsHtml() {
    const s = ui.chatFind || { q: '', results: [], searching: false };
    if (s.searching) return '<div class="empty-search">Ищем…</div>';
    if (s.q.replace(/^@/, '').trim().length < 2) return '<div class="empty-search">Введите @username человека, чтобы найти его</div>';
    const list = (s.results || []).filter(u => !u.self);
    if (!list.length) return '<div class="empty-search">Пользователь с таким @username не найден</div>';
    return list.map(u => `<div class="card channel-row" data-action="start-chat" data-id="${esc(u.id)}">${avatar(u.emoji, u.color, 'md')}
      <div class="channel-info"><div class="channel-name">${esc(u.name)}</div><div class="channel-meta">@${esc(u.username)} · нажмите, чтобы написать</div></div></div>`).join('');
  }
  async function searchChatUser(q) {
    ui.chatFind = ui.chatFind || { q: '', results: [], searching: false };
    ui.chatFind.q = q;
    const clean = String(q || '').trim().replace(/^@/, '');
    if (clean.length < 2) { ui.chatFind.results = []; ui.chatFind.searching = false; }
    else {
      ui.chatFind.searching = true;
      const box = document.getElementById('chat-find-results');
      if (box) box.innerHTML = chatFindResultsHtml();
      try { const r = await api('/api/users/search?q=' + encodeURIComponent(clean)); ui.chatFind.results = r.users || []; }
      catch (e) { ui.chatFind.results = []; }
      ui.chatFind.searching = false;
    }
    const box = document.getElementById('chat-find-results');
    if (box) box.innerHTML = chatFindResultsHtml();
  }
  function openNewChatModal() {
    ui.chatFind = ui.chatFind || { q: '', results: [], searching: false };
    openModal(`<h3>Новый чат</h3><p class="modal-sub">Найдите человека по @username</p>
      <input id="chat-find-input" class="gift-caption" autocomplete="off" maxlength="32" placeholder="@username" value="${esc(ui.chatFind.q)}">
      <div id="chat-find-results" class="gift-search-results">${chatFindResultsHtml()}</div>
      <div class="modal-actions"><button class="btn btn-ghost" data-action="close-modal">Закрыть</button></div>`);
  }
  async function startChat(peerId) {
    try {
      const res = await api('/api/chats', { method: 'POST', body: { peerId } });
      apply(res); closeModal(); switchTab('chats'); openChat(res.chatId);
    } catch (e) { toast(e.message); }
  }

  /* ---------------- подарки и NFT (модалки) ---------------- */
  // Карточка подарка в стиле Telegram: квадратная иллюстрация + цена со звёздочкой
  function giftPickHtml(g, i, selected, owned) {
    const label = owned ? (g.nft ? '#' + Number(g.serial) : 'МОЁ') : '★ ' + g.price;
    return `<button type="button" class="gift-pick ${selected ? 'selected' : ''}" style="--i:${i}"
      data-action="${owned ? 'pick-owned-gift' : 'pick-gift'}" ${owned ? 'data-giftid="' + esc(g.id) + '"' : 'data-key="' + esc(g.key) + '"'}>
      ${giftTileHtml(g)}
      ${!owned && g.collectible ? '<span class="gift-limited">ЛИМИТ</span>' : ''}
      <span class="gift-star">${label}</span>
    </button>`;
  }
  function catalogGridHtml(selectedKey) {
    return catalog().map((g, i) => giftPickHtml(g, i, g.key === selectedKey, false)).join('');
  }
  function ownedGiftGridHtml(list, selectedId) {
    if (!list.length) return '<div class="empty-search">Здесь пока пусто — подарите или получите подарок 🎁</div>';
    return list.map((g, i) => giftPickHtml(g, i, g.id === selectedId, true)).join('');
  }
  function recipientResultsHtml(q) {
    const s = ui.giftSend || {};
    if (s.peerId) {
      const label = s.peerUsername ? '@' + esc(s.peerUsername) : 'Вы';
      return `<div class="recipient-selected">${avatar(s.peerEmoji || '🌙', s.peerColor || '#6c5ce7', 'xs')}
        <div><b>${esc(s.peerName || label)}</b><small>${esc(label)} · получатель</small></div>
        <button type="button" class="recipient-clear" data-action="clear-recipient" title="Сменить получателя">✕</button></div>`;
    }
    if (s.searching) return '<div class="empty-search">Ищем…</div>';
    if (!q || q.replace(/^@/, '').length < 2) return '<div class="empty-search">Напишите @username человека, чтобы найти его</div>';
    const list = s.results || [];
    if (!list.length) return '<div class="empty-search">Пользователь с таким @username не найден</div>';
    return list.map(u => `<button type="button" class="recipient-row" data-action="pick-recipient" data-id="${esc(u.id)}"
      data-name="${esc(u.name)}" data-username="${esc(u.username)}" data-emoji="${esc(u.emoji)}" data-color="${esc(u.color)}">
      ${avatar(u.emoji, u.color, 'sm')}<div><b>${esc(u.name)}</b><small>@${esc(u.username)}${u.self ? ' · вы' : ''}</small></div><span class="recipient-pick">Выбрать</span></button>`).join('');
  }
  async function searchRecipient(q) {
    if (!ui.giftSend) return;
    ui.giftSend.query = q;
    ui.giftSend.peerId = '';
    const clean = String(q || '').trim().replace(/^@/, '');
    if (clean.length < 2) { ui.giftSend.results = []; ui.giftSend.searching = false; }
    else {
      ui.giftSend.searching = true;
      const box = document.getElementById('gift-search-results');
      if (box) box.innerHTML = recipientResultsHtml(clean);
      try {
        const r = await api('/api/users/search?q=' + encodeURIComponent(clean));
        ui.giftSend.results = r.users || [];
      } catch (e) { ui.giftSend.results = []; }
      ui.giftSend.searching = false;
    }
    const box = document.getElementById('gift-search-results');
    if (box) box.innerHTML = recipientResultsHtml(clean);
  }
  function openGiftSendModal(peerId, giftKey) {
    const prev = ui.giftSend || {};
    ui.giftSend = {
      peerId: peerId === me().id ? me().id : (peerId || ''),
      peerName: peerId === me().id ? me().name : '',
      peerUsername: '', peerEmoji: '', peerColor: '',
      tab: 'all', view: 'grid', giftKey: giftKey || prev.giftKey || (catalog()[0] && catalog()[0].key) || '',
      ownedGiftId: '', query: '', results: [], searching: false, caption: prev.caption || ''
    };
    if (peerId && peerId !== me().id) {
      const u = (data.users || []).find(x => x.id === peerId);
      if (u) { ui.giftSend.peerName = u.name; ui.giftSend.peerUsername = u.username; ui.giftSend.peerEmoji = u.emoji; ui.giftSend.peerColor = u.color; }
    }
    if (peerId === me().id) {
      ui.giftSend.peerUsername = me().username; ui.giftSend.peerEmoji = me().emoji; ui.giftSend.peerColor = me().color;
    }
    renderGiftSendModal();
  }
  function renderGiftSendModal(view) {
    const s = ui.giftSend; if (!s) return;
    s.view = view || s.view || 'grid';
    const mine = gifts().filter(g => !g.nft), collectible = gifts().filter(g => g.nft);
    const chosen = s.tab === 'all'
      ? catalog().find(g => g.key === s.giftKey) || catalog()[0]
      : (s.tab === 'mine' ? mine : collectible).find(g => g.id === s.ownedGiftId);

    if (s.view === 'confirm' && chosen) {
      const priceText = s.tab === 'all' ? '★ ' + Number(chosen.price).toLocaleString('ru-RU')
        : chosen.nft ? 'NFT #' + Number(chosen.serial) : 'из коллекции';
      openModal(`<div class="tg-gift-head"><button type="button" class="tg-gift-back" data-action="gift-back-grid">‹ Назад</button><b>Отправить подарок</b></div>
        <div class="tg-gift-preview">
          <div class="tg-gift-preview-art">${giftTileHtml(chosen)}</div>
          <div class="tg-gift-preview-name">${esc(chosen.name)}</div>
          <div class="tg-gift-preview-meta"><span class="rarity rarity-${esc(chosen.rarity)}">${esc(RARITY_NAMES[chosen.rarity] || chosen.rarity)}</span><span class="gift-star">${priceText}</span></div>
        </div>
        <div class="gift-send-foot">
          <div class="gift-send-sum"><b>${s.peerId ? 'Кому: ' + esc(s.peerName || ('@' + (s.peerUsername || ''))) : 'Получатель не выбран'}</b>
            <span>${s.tab === 'all' ? 'баланс ' + Number(me().balance || 0).toLocaleString('ru-RU') + ' 🌙' : 'из вашей коллекции'}</span></div>
          <input id="gift-caption" class="gift-caption" maxlength="200" placeholder="Подпись к подарку (необязательно)" value="${esc(s.caption)}">
          <button class="btn btn-primary btn-block" data-action="send-gift-confirm" ${!s.peerId ? 'disabled' : ''}>Подарить ${priceText}</button>
        </div>`);
      return;
    }

    const grid = s.tab === 'all' ? catalogGridHtml(s.giftKey)
      : s.tab === 'mine' ? ownedGiftGridHtml(mine, s.ownedGiftId)
      : ownedGiftGridHtml(collectible, s.ownedGiftId);
    openModal(`<h3>Отправить подарок</h3>
      <p class="modal-sub">Дарите подарки, которые можно хранить в профиле или обменять на звёзды. Подробнее о звёздах ›</p>
      <div class="gift-find">
        <div class="gift-find-row">
          <input id="gift-user-search" class="gift-caption" autocomplete="off" maxlength="32" placeholder="Введите @username" value="${esc(s.query)}">
          <button type="button" class="btn btn-ghost btn-sm" data-action="gift-self">Себе</button>
        </div>
        <div id="gift-search-results" class="gift-search-results">${recipientResultsHtml(s.query)}</div>
      </div>
      <div class="segmented gift-seg">
        <button class="${s.tab === 'all' ? 'active' : ''}" data-action="gift-send-tab" data-tab="all">Все</button>
        <button class="${s.tab === 'mine' ? 'active' : ''}" data-action="gift-send-tab" data-tab="mine">Мои</button>
        <button class="${s.tab === 'collectible' ? 'active' : ''}" data-action="gift-send-tab" data-tab="collectible">Коллекционные</button>
      </div>
      <div class="gift-catalog">${grid}</div>
      <div class="tg-gift-foot"><span>Баланс: ${Number(me().balance || 0).toLocaleString('ru-RU')} 🌙</span>
        <button type="button" class="btn btn-ghost btn-sm" data-action="close-modal">Назад</button></div>`);
  }
  async function sendGiftConfirm() {
    const captionEl = document.getElementById('gift-caption');
    ui.giftSend.caption = captionEl ? captionEl.value.trim() : '';
    const s = ui.giftSend, peerId = s.peerId;
    try {
      const res = s.tab === 'all'
        ? await api('/api/gifts/send', { method: 'POST', body: { peerId, giftKey: s.giftKey, caption: s.caption } })
        : await api('/api/gifts/' + encodeURIComponent(s.ownedGiftId) + '/regift', { method: 'POST', body: { peerId, caption: s.caption } });
      apply(res); ui.giftSend = null; closeModal();
      if (ui.tab !== 'chats') switchTab('chats'); else renderTab();
      const chat = chats().find(c => c.peerId === peerId);
      if (chat) {
        openChat(chat.id);
        const last = chat.messages[chat.messages.length - 1];
        if (last && last.gift) openGiftReveal(last.gift);
      }
      toast(peerId === me().id ? 'Подарок себе 🎁' : 'Подарок отправлен 🎁');
    } catch (e) { toast(e.message); }
  }

  function giftCollectionHtml() {
    const list = gifts();
    if (!list.length) return '<div class="empty-search">Подарков пока нет.<br>Отправьте подарок другу или получите его в чате 🎁</div>';
    return `<div class="gift-collection">${list.map((g, i) => `<div class="collect-card ${g.displayed ? 'on-profile' : ''}" style="--i:${i}">
      ${giftTileHtml(g, '', g.id)}
      <div class="collect-name">${esc(g.name)}</div>
      <div class="collect-meta">${g.nft ? 'NFT #' + Number(g.serial) + ' · ' + esc(STYLE_NAMES[g.style] || g.style) : esc(RARITY_NAMES[g.rarity] || g.rarity)}</div>
      <div class="collect-from">от ${esc(g.senderName)} · ${shortTime(g.ts)}</div>
      <div class="collect-actions">
        ${g.nft ? `<button class="btn btn-ghost btn-xs" data-action="transfer-gift" data-id="${esc(g.id)}">Передать</button>`
                : `<button class="btn btn-primary btn-xs" data-action="upgrade-gift" data-id="${esc(g.id)}">NFT · 🌙 ${data.upgradeCost}</button>`}
        <button class="btn btn-ghost btn-xs" data-action="display-gift" data-id="${esc(g.id)}">${g.displayed ? 'Скрыть' : 'На профиль'}</button>
      </div>
    </div>`).join('')}</div>`;
  }
  function openGiftsModal(tab) {
    ui.giftsTab = tab || ui.giftsTab || 'collection';
    const dg = gifts().find(g => g.id === data.displayedGiftId);
    openModal(`<h3>Подарки и NFT</h3>
      <div class="segmented gift-seg">
        <button class="${ui.giftsTab === 'collection' ? 'active' : ''}" data-action="gifts-tab" data-tab="collection">Моя коллекция</button>
        <button class="${ui.giftsTab === 'catalog' ? 'active' : ''}" data-action="gifts-tab" data-tab="catalog">Каталог</button>
      </div>
      ${ui.giftsTab === 'collection'
        ? (dg ? `<div class="displayed-banner">${giftTileHtml(dg)}<div><div class="displayed-label">Показан на профиле</div><div class="displayed-name">${esc(dg.name)}${dg.nft ? ' · NFT #' + Number(dg.serial) : ''}</div></div></div>` : '') + giftCollectionHtml()
        : `<div class="gift-catalog">${catalogGridHtml('')}</div>`}
      <div class="modal-actions"><button class="btn btn-primary" data-action="open-gift-send">🎁 Отправить подарок</button>
        <button class="btn btn-ghost" data-action="close-modal">Закрыть</button></div>`);
  }
  function openUpgradeModal(giftId) {
    const g = gifts().find(x => x.id === giftId); if (!g) return;
    const style = ui.upgradeStyle || 'classic';
    openModal(`<h3>Выпустить NFT</h3><p class="modal-sub">«${esc(g.name)}» · отделка и уникальный номер</p>
      <div class="style-picker">${(data.styles || []).map(s => `<button type="button" class="style-pick ${s === style ? 'selected' : ''}" data-action="pick-style" data-style="${esc(s)}" data-id="${esc(giftId)}">
        ${giftTileHtml({ ...g, style: s })}<span>${esc(STYLE_NAMES[s] || s)}</span></button>`).join('')}</div>
      <p class="modal-sub">Стоимость выпуска: 🌙 ${data.upgradeCost}. После выпуска NFT можно передать другому пользователю.</p>
      <div class="modal-actions"><button class="btn btn-ghost" data-action="close-modal">Отмена</button>
        <button class="btn btn-primary" data-action="confirm-upgrade" data-id="${esc(giftId)}" data-style="${esc(style)}">Выпустить NFT</button></div>`);
  }
  async function confirmUpgrade(giftId, style) {
    try {
      apply(await api('/api/gifts/' + encodeURIComponent(giftId) + '/upgrade', { method: 'POST', body: { style } }));
      ui.upgradeStyle = null; closeModal(); onDataChanged(); renderTab();
      openGiftReveal(gifts().find(g => g.id === giftId));
      toast('Коллекционный NFT выпущен ✨');
    } catch (e) { toast(e.message); }
  }
  async function displayGift(giftId) {
    try {
      apply(await api('/api/gifts/' + encodeURIComponent(giftId) + '/display', { method: 'POST' }));
      onDataChanged(); renderTab(); openGiftsModal('collection'); toast('Профиль обновлён');
    } catch (e) { toast(e.message); }
  }
  function transferResultsHtml() {
    const s = ui.transferFind || { q: '', results: [], searching: false };
    if (s.searching) return '<div class="empty-search">Ищем…</div>';
    if (s.q.replace(/^@/, '').trim().length < 2) return '<div class="empty-search">Введите @username нового владельца</div>';
    const list = (s.results || []).filter(u => !u.self);
    if (!list.length) return '<div class="empty-search">Пользователь с таким @username не найден</div>';
    return list.map(u => `<div class="card channel-row" data-action="confirm-transfer" data-id="${esc(ui.transferGiftId)}" data-peer="${esc(u.id)}">
      ${avatar(u.emoji, u.color, 'md')}<div class="channel-info"><div class="channel-name">${esc(u.name)}</div><div class="channel-meta">@${esc(u.username)} · передать</div></div></div>`).join('');
  }
  async function searchTransferUser(q) {
    ui.transferFind = ui.transferFind || { q: '', results: [], searching: false };
    ui.transferFind.q = q;
    const clean = String(q || '').trim().replace(/^@/, '');
    if (clean.length < 2) { ui.transferFind.results = []; ui.transferFind.searching = false; }
    else {
      ui.transferFind.searching = true;
      const box = document.getElementById('transfer-find-results');
      if (box) box.innerHTML = transferResultsHtml();
      try { const r = await api('/api/users/search?q=' + encodeURIComponent(clean)); ui.transferFind.results = r.users || []; }
      catch (e) { ui.transferFind.results = []; }
      ui.transferFind.searching = false;
    }
    const box = document.getElementById('transfer-find-results');
    if (box) box.innerHTML = transferResultsHtml();
  }
  function openTransferModal(giftId) {
    const g = gifts().find(x => x.id === giftId); if (!g) return;
    ui.transferGiftId = giftId;
    ui.transferFind = ui.transferFind || { q: '', results: [], searching: false };
    openModal(`<h3>Передать NFT</h3><p class="modal-sub">«${esc(g.name)}» #${Number(g.serial)} — найдите нового владельца по @username</p>
      <input id="transfer-find-input" class="gift-caption" autocomplete="off" maxlength="32" placeholder="@username" value="${esc(ui.transferFind.q)}">
      <div id="transfer-find-results" class="gift-search-results">${transferResultsHtml()}</div>
      <div class="modal-actions"><button class="btn btn-ghost" data-action="close-modal">Отмена</button></div>`);
  }
  async function confirmTransfer(giftId, peerId) {
    try {
      apply(await api('/api/gifts/' + encodeURIComponent(giftId) + '/transfer', { method: 'POST', body: { peerId } }));
      closeModal(); onDataChanged(); renderTab(); toast('NFT передан 🎁');
    } catch (e) { toast(e.message); }
  }

  /* ---------------- обработчики ---------------- */
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    if (el.classList.contains('modal-overlay') && e.target !== el) return;
    const a = el.dataset.action, id = el.dataset.id;
    switch (a) {
      case 'auth-tab': ui.authTab = el.dataset.tab; renderAuth(); break;
      case 'nav': switchTab(el.dataset.tab); break;
      case 'open-menu': openDrawer(); break;
      case 'close-menu': closeDrawer(); break;
      case 'logout': logout(); break;
      case 'open-chat': openChat(id); break;
      case 'start-chat': startChat(id); break;
      case 'back-chat':
        ui.openChatId = null;
        document.getElementById('conversation-pane').classList.remove('open');
        document.getElementById('empty-conversation').classList.remove('hidden');
        renderChatList(); break;
      case 'send-message': sendMessage(); break;
      case 'emoji': { const i = document.getElementById('message-input'); if (i) { i.value += el.dataset.emoji; i.focus(); } break; }
      case 'attach': toast('📎 Вложения появятся в следующей версии'); break;
      case 'toast-info': toast('Функция появится в следующем обновлении 🌙'); break;
      case 'new-chat': openNewChatModal(); break;
      case 'news-tab': ui.newsTab = el.dataset.tab; renderNews(); break;
      case 'open-channel': ui.channelViewId = id; renderNews(); break;
      case 'back-news': ui.channelViewId = null; renderNews(); break;
      case 'subscribe': subscribe(id); break;
      case 'create-channel': openCreateChannelModal(); break;
      case 'post-to-channel': postToChannel(); break;
      case 'focus-post': { const p = document.getElementById('channel-post-input'); if (p) p.focus(); break; }
      case 'pick-emoji':
        document.querySelectorAll('#emoji-picker button').forEach(b => b.classList.toggle('selected', b.dataset.emoji === el.dataset.emoji));
        document.getElementById('ch-emoji').value = el.dataset.emoji; break;
      case 'pick-color':
        document.querySelectorAll('#color-picker button').forEach(b => b.classList.toggle('selected', b.dataset.color === el.dataset.color));
        document.getElementById('ch-color').value = el.dataset.color; break;
      case 'close-modal': closeModal(); break;
      case 'earn': earnLuna(); break;
      case 'pick-profile-emoji':
        document.querySelectorAll('#profile-emoji-picker button').forEach(b => b.classList.toggle('selected', b.dataset.emoji === el.dataset.emoji));
        document.getElementById('prof-emoji').value = el.dataset.emoji; break;
      case 'pick-profile-color':
        document.querySelectorAll('#profile-color-picker button').forEach(b => b.classList.toggle('selected', b.dataset.color === el.dataset.color));
        document.getElementById('prof-color').value = el.dataset.color; break;
      case 'toggle-theme': theme = theme === 'dark' ? 'light' : 'dark'; localStorage.setItem(THEME_KEY, theme); applyTheme(); renderSettings(); break;
      case 'toggle-notifications': notifications = !notifications; localStorage.setItem(NOTIFY_KEY, notifications ? 'on' : 'off'); renderSettings(); toast(notifications ? 'Уведомления включены' : 'Уведомления выключены'); break;
      case 'send-gift': openGiftSendModal(id); break;
      case 'open-gift-send': openGiftSendModal(); break;
      case 'open-gifts': openGiftsModal('collection'); break;
      case 'gifts-tab': ui.giftsTab = el.dataset.tab; openGiftsModal(ui.giftsTab); break;
      case 'gift-send-tab':
        if (ui.giftSend) {
          const ci = document.getElementById('gift-caption'); if (ci) ui.giftSend.caption = ci.value;
          ui.giftSend.tab = el.dataset.tab; renderGiftSendModal('grid');
        }
        break;
      case 'gift-back-grid':
        if (ui.giftSend) { const ci = document.getElementById('gift-caption'); if (ci) ui.giftSend.caption = ci.value; renderGiftSendModal('grid'); }
        break;
      case 'gift-self':
        if (ui.giftSend) {
          const ci = document.getElementById('gift-caption'); if (ci) ui.giftSend.caption = ci.value;
          ui.giftSend.peerId = me().id; ui.giftSend.peerName = me().name;
          ui.giftSend.peerUsername = me().username; ui.giftSend.peerEmoji = me().emoji; ui.giftSend.peerColor = me().color;
          ui.giftSend.results = [];
          renderGiftSendModal('grid');
        }
        break;
      case 'clear-recipient':
        if (ui.giftSend) {
          ui.giftSend.peerId = ''; ui.giftSend.peerName = ''; ui.giftSend.peerUsername = '';
          const box = document.getElementById('gift-search-results');
          if (box) box.innerHTML = recipientResultsHtml(ui.giftSend.query);
          const btn = document.querySelector('[data-action="send-gift-confirm"]');
          if (btn) btn.disabled = true;
        }
        break;
      case 'pick-recipient':
        if (ui.giftSend) {
          const ci = document.getElementById('gift-caption'); if (ci) ui.giftSend.caption = ci.value;
          ui.giftSend.peerId = id;
          ui.giftSend.peerName = el.dataset.name || '';
          ui.giftSend.peerUsername = el.dataset.username || '';
          ui.giftSend.peerEmoji = el.dataset.emoji || '🌙';
          ui.giftSend.peerColor = el.dataset.color || '#6c5ce7';
          renderGiftSendModal('grid');
        }
        break;
      case 'pick-gift':
        if (ui.giftSend) {
          const ci = document.getElementById('gift-caption'); if (ci) ui.giftSend.caption = ci.value;
          ui.giftSend.tab = 'all';
          ui.giftSend.giftKey = el.dataset.key; ui.giftSend.ownedGiftId = '';
          renderGiftSendModal('confirm');
        } else openGiftSendModal('', el.dataset.key);
        break;
      case 'pick-owned-gift':
        if (ui.giftSend) {
          const ci = document.getElementById('gift-caption'); if (ci) ui.giftSend.caption = ci.value;
          ui.giftSend.ownedGiftId = id; renderGiftSendModal('confirm');
        }
        break;
      case 'send-gift-confirm': sendGiftConfirm(); break;
      case 'upgrade-gift': openUpgradeModal(id); break;
      case 'pick-style': ui.upgradeStyle = el.dataset.style; openUpgradeModal(id); break;
      case 'confirm-upgrade': confirmUpgrade(id, el.dataset.style); break;
      case 'display-gift': displayGift(id); break;
      case 'transfer-gift': openTransferModal(id); break;
      case 'confirm-transfer': confirmTransfer(id, el.dataset.peer); break;
      case 'reveal-gift': openGiftReveal(findGiftById(el.dataset.gift)); break;
      case 'close-reveal': closeReveal(); break;
    }
  });
  document.addEventListener('submit', e => {
    e.preventDefault();
    if (e.target.id === 'auth-form') authSubmit(e.target);
    else if (e.target.id === 'channel-form') createChannel(e.target);
    else if (e.target.id === 'settings-form') saveSettings(e.target);
  });
  let searchTimer = null;
  document.addEventListener('input', e => {
    if (e.target.id === 'chat-search') renderChatList(e.target.value);
    if (e.target.id === 'gift-user-search') {
      clearTimeout(searchTimer);
      const q = e.target.value;
      searchTimer = setTimeout(() => searchRecipient(q), 220);
    }
    if (e.target.id === 'chat-find-input') {
      clearTimeout(searchTimer);
      const q = e.target.value;
      searchTimer = setTimeout(() => searchChatUser(q), 220);
    }
    if (e.target.id === 'transfer-find-input') {
      clearTimeout(searchTimer);
      const q = e.target.value;
      searchTimer = setTimeout(() => searchTransferUser(q), 220);
    }
    if (e.target.id === 'message-input' || e.target.id === 'channel-post-input') {
      e.target.style.height = 'auto'; e.target.style.height = Math.min(e.target.scrollHeight, 110) + 'px';
    }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.id === 'gift-user-search') {
      e.preventDefault(); clearTimeout(searchTimer); searchRecipient(e.target.value);
    }
    if (e.key === 'Enter' && e.target.id === 'chat-find-input') {
      e.preventDefault(); clearTimeout(searchTimer); searchChatUser(e.target.value);
    }
    if (e.key === 'Enter' && e.target.id === 'transfer-find-input') {
      e.preventDefault(); clearTimeout(searchTimer); searchTransferUser(e.target.value);
    }
  });

  /* ---------------- старт ---------------- */
  (async function init() {
    renderAuth();
    if (!token) return;
    try { data = await api('/api/state'); showApp(); }
    catch (e) { logout(true); }
  })();
})();
