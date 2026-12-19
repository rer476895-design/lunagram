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
  const DEMO_PEERS = [
    { id: 'peer_luna', title: 'Luna Bot', emoji: '🌙', color: '#6c5ce7', status: 'онлайн' },
    { id: 'peer_alisa', title: 'Алиса', emoji: '👩', color: '#e17055', status: 'демо-контакт' },
    { id: 'peer_design', title: 'Дизайн-студия', emoji: '🎨', color: '#00b894', status: '5 участников' }
  ];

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
  function applyTheme() { document.body.classList.toggle('dark', theme === 'dark'); }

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
    document.querySelector('.auth-tab[data-tab="register"]').classList.add('hidden');
    ui.authTab = 'login';
    document.querySelectorAll('.auth-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === ui.authTab));
    const reg = false;
    document.getElementById('auth-fields').innerHTML = reg ? `
      <div class="field"><label>Имя пользователя</label><input name="username" placeholder="например, luna_user" maxlength="24" required></div>
      <div class="field"><label>Номер телефона</label><input name="phone" inputmode="tel" placeholder="+7 999 123-45-67" required></div>
      <div class="field"><label>Пароль</label><input name="password" type="password" placeholder="минимум 6 символов" required></div>
      <div class="field"><label>Повторите пароль</label><input name="confirm" type="password" placeholder="ещё раз пароль" required></div>
    ` : `
      <div class="field"><label>Логин</label><input name="login" placeholder="Chous" required></div>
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
      const preview = last ? (last.from === 'me' ? 'Вы: ' : '') + last.text : 'Нет сообщений';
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
      html += `<div class="msg-row ${m.from === 'me' ? 'out' : ''}"><div class="bubble">${esc(m.text)}<div class="msg-meta">${timeStr(m.ts)}${m.from === 'me' ? '<span class="msg-check">✓✓</span>' : ''}</div></div></div>`;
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
          <div class="post-foot"><span class="post-views">${Number(p.views || 0).toLocaleString('ru-RU')}</span>
          <span data-action="open-channel" data-id="${esc(c.id)}" style="cursor:pointer;color:var(--accent)">Открыть канал →</span></div>
        </div>`).join('') : '<div class="card"><div class="empty-search">Вы ни на кого не подписаны.<br>Зайдите во вкладку «Каналы» 🌙</div></div>';
    } else {
      body.innerHTML = channels().filter(c => c.id === 'ch_lunanew').map(c => `<div class="card channel-row" data-action="open-channel" data-id="${esc(c.id)}">
        ${avatar(c.emoji, c.color, 'md')}
        <div class="channel-info">
          <div class="channel-name">${esc(c.name)} ${c.verified ? '<span class="verified">✔</span>' : ''} ${c.ownerId === me().id ? '<span class="verified">🌟</span>' : ''}</div>
          <div class="channel-meta">@${esc(c.username)} · ${Number(c.subscribersCount).toLocaleString('ru-RU')} подписчиков · ${c.posts.length} постов</div>
        </div>
        <button class="btn ${c.subscribed ? 'btn-ghost' : 'btn-primary'} btn-sm" data-action="subscribe" data-id="${esc(c.id)}">${c.subscribed ? 'Отписаться' : 'Подписаться'}</button>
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
          <div class="channel-stats"><span><b>${Number(c.subscribersCount).toLocaleString('ru-RU')}</b> подписчиков</span><span><b>${c.posts.length}</b> постов</span></div>
          <div class="channel-actions">
            <button class="btn ${c.subscribed ? 'btn-ghost' : 'btn-primary'} btn-sm" data-action="subscribe" data-id="${esc(c.id)}">${c.subscribed ? '✓ Вы подписаны' : 'Подписаться'}</button>
            ${owner ? '<button class="btn btn-primary btn-sm" data-action="focus-post">✎ Написать пост</button>' : ''}
          </div>
        </div>
        ${c.posts.length ? c.posts.map(p => `<div class="post-item">
            <div class="post-head"><div class="post-author">${esc(c.name)}</div><div class="post-date">${fullDate(p.ts)}, ${timeStr(p.ts)}</div></div>
            <div class="post-text">${esc(p.text)}</div>
            <div class="post-foot"><span class="post-views">${Number(p.views || 0).toLocaleString('ru-RU')}</span></div>
          </div>`).join('') : '<div class="empty-search">Пока нет постов 🌙</div>'}
        ${owner ? `<div class="composer" style="border-top:1px solid var(--line)">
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
        <div class="profile-info"><h3>${esc(u.name)}</h3><p>@${esc(u.username)} · ${esc(u.phone)}</p><p class="profile-balance">🌙 ${Number(u.balance || 0).toLocaleString('ru-RU')} лун</p></div></div>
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
  function openNewChatModal() {
    const others = (data.users || []).map(u => `<div class="card channel-row" data-action="start-chat" data-id="${esc(u.id)}">${avatar(u.emoji, u.color, 'md')}
      <div class="channel-info"><div class="channel-name">${esc(u.name)}</div><div class="channel-meta">@${esc(u.username)} · нажмите, чтобы написать</div></div></div>`).join('');
    const demos = DEMO_PEERS.map(p => `<div class="card channel-row" data-action="start-chat" data-id="${esc(p.id)}">${avatar(p.emoji, p.color, 'md')}
      <div class="channel-info"><div class="channel-name">${esc(p.title)}</div><div class="channel-meta">${esc(p.status)}</div></div></div>`).join('');
    openModal(`<h3>Новый чат</h3><p class="modal-sub">Выберите собеседника</p>
      ${others || '<div class="empty-search">Других пользователей пока нет — пригласите друзей зарегистрироваться</div>'}
      <p class="modal-sub" style="margin-top:18px">Демо-собеседники</p>${demos}
      <div class="modal-actions"><button class="btn btn-ghost" data-action="close-modal">Закрыть</button></div>`);
  }
  async function startChat(peerId) {
    try {
      const res = await api('/api/chats', { method: 'POST', body: { peerId } });
      apply(res); closeModal(); switchTab('chats'); openChat(res.chatId);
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
    }
  });
  document.addEventListener('submit', e => {
    e.preventDefault();
    if (e.target.id === 'auth-form') authSubmit(e.target);
    else if (e.target.id === 'channel-form') createChannel(e.target);
    else if (e.target.id === 'settings-form') saveSettings(e.target);
  });
  document.addEventListener('input', e => {
    if (e.target.id === 'chat-search') renderChatList(e.target.value);
    if (e.target.id === 'message-input' || e.target.id === 'channel-post-input') {
      e.target.style.height = 'auto'; e.target.style.height = Math.min(e.target.scrollHeight, 110) + 'px';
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
