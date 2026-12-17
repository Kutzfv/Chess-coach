// Entry point: node server/index.js
import { createApp } from './app.js';
import { PORT, HOST } from './config.js';
import { gamesDir } from './accounts.js';
import { startWatcher, syncChessCom } from './import.js';
import { getSettings } from './db.js';

process.removeAllListeners('warning'); // hide node:sqlite "experimental" notice
const app = createApp();
const server = app.listen(PORT, HOST, () => {
  console.log('');
  console.log('  Chess Coach is running.');
  console.log(`  Open:  http://${HOST}:${PORT}`);
  console.log(`  Games folder: ${gamesDir()}`);
  console.log('  (Leave this window open. Close it to stop the app.)');
  console.log('');
});
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`\n  Port ${PORT} is already in use. Chess Coach may already be running - open http://${HOST}:${PORT}\n  or close the other window and try again.\n`);
  else console.error(e);
  process.exit(1);
});
startWatcher((ids) => app.locals.afterImport?.(ids));

// Sync on launch (if switched on). Errors are shown in the app, never crash it.
setTimeout(() => {
  const s = getSettings();
  if (s.syncOnLaunch && s.username && s.onboarded) syncChessCom().then((r) => r.added?.length && app.locals.afterImport?.(r.added)).catch((e) => console.log('Sync on launch skipped:', e.message));
}, 1500);
