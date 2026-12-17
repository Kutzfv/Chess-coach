// Searching, filtering and sorting the game library.
import fs from 'node:fs';
import path from 'node:path';
import { all, get, run, tx } from './db.js';
import { gamesDir } from './accounts.js';

const SORTS = {
  date: 'COALESCE(end_time, date)', opponent: 'lower(opponent)', result: 'result', color: 'my_color', time: 'tc_class',
  opening: 'lower(opening)', rating: 'my_elo', opp_rating: 'opp_elo', accuracy: 'accuracy', blunders: 'blunders',
  moves: 'plies', favorite: 'favorite',
};

export function listGames(q = {}) {
  const where = [], args = [];
  const add = (sql, ...a) => { where.push(sql); args.push(...a); };
  if (q.q) {
    const like = `%${String(q.q).trim().toLowerCase()}%`;
    add('(lower(opponent) LIKE ? OR lower(white) LIKE ? OR lower(black) LIKE ? OR lower(opening) LIKE ? OR lower(notes) LIKE ?)', like, like, like, like, like);
  }
  if (q.result) add(`result IN (${q.result.split(',').map(() => '?').join(',')})`, ...q.result.split(','));
  if (q.color) add('my_color = ?', q.color);
  if (q.tc) add(`tc_class IN (${q.tc.split(',').map(() => '?').join(',')})`, ...q.tc.split(','));
  if (q.from) add('date >= ?', q.from);
  if (q.to) add('date <= ?', q.to);
  if (q.opening) add('lower(opening) LIKE ?', `%${q.opening.toLowerCase()}%`);
  if (q.ratingMin) add('my_elo >= ?', Number(q.ratingMin));
  if (q.ratingMax) add('my_elo <= ?', Number(q.ratingMax));
  if (q.oppMin) add('opp_elo >= ?', Number(q.oppMin));
  if (q.oppMax) add('opp_elo <= ?', Number(q.oppMax));
  if (q.accMin) add('accuracy >= ?', Number(q.accMin));
  if (q.accMax) add('accuracy <= ?', Number(q.accMax));
  if (q.favorite === '1') add('favorite = 1');
  if (q.analyzed === '1') add('analyzed = 1'); else if (q.analyzed === '0') add('analyzed = 0');
  if (q.tag) add('id IN (SELECT game_id FROM tags WHERE tag = ?)', q.tag);
  if (q.termination) add('termination = ?', q.termination);
  const W = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const col = SORTS[q.sort] || SORTS.date;
  const dir = q.dir === 'asc' ? 'ASC' : 'DESC';
  const limit = Math.min(500, Math.max(1, Number(q.limit) || 50));
  const offset = Math.max(0, Number(q.offset) || 0);
  const total = get(`SELECT COUNT(*) n FROM games ${W}`, ...args).n;
  const rows = all(`SELECT id, source, url, white, black, white_elo, black_elo, my_color, opponent, my_elo, opp_elo, result, result_code, termination,
      date, end_time, time_control, tc_class, eco, opening, plies, favorite, notes, accuracy, blunders, mistakes, inaccuracies, analyzed, has_clock
    FROM games ${W} ORDER BY ${col} ${dir} NULLS LAST, id DESC LIMIT ? OFFSET ?`, ...args, limit, offset);
  const tagRows = rows.length ? all(`SELECT game_id, tag FROM tags WHERE game_id IN (${rows.map(() => '?').join(',')})`, ...rows.map((r) => r.id)) : [];
  const tagMap = {};
  for (const t of tagRows) (tagMap[t.game_id] ||= []).push(t.tag);
  return { total, limit, offset, games: rows.map((r) => ({ ...r, tags: tagMap[r.id] || [] })) };
}

export function libraryFacets() {
  return {
    total: get('SELECT COUNT(*) n FROM games').n,
    analyzed: get('SELECT COUNT(*) n FROM games WHERE analyzed = 1').n,
    openings: all(`SELECT opening, COUNT(*) n FROM games WHERE opening IS NOT NULL AND opening != '' GROUP BY opening ORDER BY n DESC LIMIT 60`),
    tags: all('SELECT tag, COUNT(*) n FROM tags GROUP BY tag ORDER BY n DESC'),
    timeClasses: all('SELECT tc_class, COUNT(*) n FROM games WHERE tc_class IS NOT NULL GROUP BY tc_class ORDER BY n DESC'),
    dateRange: get('SELECT MIN(date) min, MAX(date) max FROM games'),
  };
}

export function getGame(id) {
  const g = get('SELECT * FROM games WHERE id = ?', id);
  if (!g) return null;
  g.tags = all('SELECT tag FROM tags WHERE game_id = ?', id).map((t) => t.tag);
  return g;
}

export function patchGame(id, p) {
  const g = get('SELECT id, my_color, result_code FROM games WHERE id = ?', id);
  if (!g) return null;
  tx(() => {
    if (p.favorite !== undefined) run('UPDATE games SET favorite = ? WHERE id = ?', p.favorite ? 1 : 0, id);
    if (typeof p.notes === 'string') run('UPDATE games SET notes = ? WHERE id = ?', p.notes.slice(0, 5000), id);
    if (Array.isArray(p.tags)) {
      run('DELETE FROM tags WHERE game_id = ?', id);
      for (const t of [...new Set(p.tags.map((x) => String(x).trim().toLowerCase().slice(0, 30)).filter(Boolean))]) run('INSERT INTO tags(game_id, tag) VALUES(?,?)', id, t);
    }
    if (p.myColor === 'white' || p.myColor === 'black' || p.myColor === null) {
      // Lets you tell the app which side was you when the names don't match your username.
      const full = get('SELECT * FROM games WHERE id = ?', id);
      const mc = p.myColor;
      const code = full.result_code;
      const result = !mc ? null : code === '1/2-1/2' ? 'draw' : (code === '1-0') === (mc === 'white') ? 'win' : 'loss';
      run('UPDATE games SET my_color=?, opponent=?, my_elo=?, opp_elo=?, result=?, analyzed=0, accuracy=NULL WHERE id=?', mc,
        !mc ? null : mc === 'white' ? full.black : full.white, !mc ? null : mc === 'white' ? full.white_elo : full.black_elo,
        !mc ? null : mc === 'white' ? full.black_elo : full.white_elo, result, id);
      run('DELETE FROM analyses WHERE game_id = ?', id); run('DELETE FROM moves WHERE game_id = ?', id);
    }
  });
  return getGame(id);
}

export function deleteGame(id, { deleteFile = false } = {}) {
  const g = get('SELECT file FROM games WHERE id = ?', id);
  if (!g) return false;
  run('DELETE FROM games WHERE id = ?', id);
  if (deleteFile && g.file) { try { fs.unlinkSync(path.join(gamesDir(), path.basename(g.file))); } catch { /* already gone */ } }
  return true;
}
