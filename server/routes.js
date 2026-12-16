// Later build phases register their API routes here.
import { getSettings, setSettings } from './db.js';
import { emit } from './events.js';

export function registerRoutes(app) {
  app.get('/api/status', (req, res) => res.json({
    paused: getSettings().paused, engine: { busy: false }, queue: { running: null, waiting: 0 }, ai: { enabled: false, loaded: false },
  }));
  app.post('/api/control/pause', (req, res) => { const s = setSettings({ paused: !!req.body?.paused }); emit('pause', { paused: s.paused }); res.json({ paused: s.paused }); });
}
