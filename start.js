/* Точка входа: сначала восстанавливаем базу из GitHub, затем запускаем сервер */
'use strict';
const path = require('node:path');
const sync = require('./sync-db');

const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'lunagram.db');

(async () => {
  await sync.download(DB_PATH);
  require('./server');
})();
