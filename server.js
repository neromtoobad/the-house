// The House: one Sprite service. Serves the floor plan, takes visitors' notes,
// runs the ghost while someone is watching, and performs real exorcisms.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as house from './lib/house.js';
import * as ghost from './lib/ghost.js';
import * as cp from './lib/checkpoints.js';
import { readDiary, atticWhere, atticLink, listNights, readNight } from './lib/attic.js';

const PORT = Number(process.env.PORT || 8080);
const TICK_MS = Number(process.env.GHOST_TICK_MS || 15000);
const EXORCISM_COOLDOWN_MS = Number(process.env.EXORCISM_COOLDOWN_MS || 120000);
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const BOOTED = Date.now();

let lastVisit = 0;
let lastExorcism = 0;
const noteTimes = new Map();

const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};

async function body(req) {
  let raw = '';
  for await (const c of req) { raw += c; if (raw.length > 4000) throw new Error('too long'); }
  return raw ? JSON.parse(raw) : {};
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://house');
  try {
    if (url.pathname.startsWith('/api/')) lastVisit = Date.now();

    if (url.pathname === '/api/house') {
      const at = url.searchParams.get('at');
      if (at) {
        // A past night, read back from the attic on GitHub.
        const night = await readNight(at);
        const now = ghost.state();
        return send(res, 200, { at, night: { id: night.id, by: night.by, at: night.at, rewoundTo: night.rewoundTo }, rooms: night.rooms, ghost: { ...now, room: night.ghostRoom, events: night.events }, bootedAt: BOOTED, serverNow: Date.now() });
      }
      return send(res, 200, { at: 'now', rooms: house.readHouse(), ghost: ghost.state(), bootedAt: BOOTED, serverNow: Date.now() });
    }

    if (url.pathname === '/api/disk') {
      // The raw truth: every path in the house, like `find ~/house -type f`.
      const rooms = house.readHouse();
      const lines = rooms.flatMap((r) => [`~/house/${r.room}/`, ...r.objects.map((o) => `~/house/${r.room}/${o.name}  (${o.bytes} B)`)]);
      return send(res, 200, lines.join('\n') + '\n', 'text/plain; charset=utf-8');
    }

    if (url.pathname === '/api/nights') {
      // Nights the ghost carried up to the attic, plus the Sprite's own checkpoints.
      const [nights, checkpoints] = await Promise.all([
        listNights().catch(() => []),
        cp.listCheckpoints().catch(() => []),
      ]);
      return send(res, 200, { nights, checkpoints });
    }

    if (url.pathname === '/api/diary') {
      return send(res, 200, { where: atticWhere(), link: atticLink(), diary: await readDiary() });
    }

    if (url.pathname === '/api/note' && req.method === 'POST') {
      const { room, name, text } = await body(req);
      const who = String(name || 'a visitor').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20) || 'a-visitor';
      const ip = req.headers['fly-client-ip'] || req.socket.remoteAddress;
      if (Date.now() - (noteTimes.get(ip) || 0) < 20000) return send(res, 429, { error: 'The house is listening. Wait a moment before leaving another note.' });
      if (!house.roomNames().includes(room)) return send(res, 400, { error: `There is no room called ${room}.` });
      const msg = String(text || '').trim().slice(0, 280);
      if (!msg) return send(res, 400, { error: 'The note is empty.' });
      noteTimes.set(ip, Date.now());
      const rel = house.writeObject(room, `note-from-${who}-${Date.now().toString(36).slice(-4)}`, msg);
      return send(res, 200, { ok: true, file: `~/house/${rel}` });
    }

    if (url.pathname === '/api/exorcise' && req.method === 'POST') {
      const { name } = await body(req).catch(() => ({}));
      if (Date.now() - lastExorcism < EXORCISM_COOLDOWN_MS) return send(res, 429, { error: 'The house was just rewound. Give it two minutes.' });
      if (Date.now() - BOOTED < 20000) return send(res, 429, { error: 'The house is still waking up.' });
      const clean = await cp.cleanCheckpoint();
      await ghost.markExorcism(clean, String(name || '').slice(0, 30));
      lastExorcism = Date.now();
      send(res, 202, { ok: true, checkpoint: clean, note: 'Lights out. The Sprite is restoring its disk and restarting.' });
      setTimeout(() => cp.restore(clean).catch(async (e) => { console.error(e); await ghost.clearExorcism(); }), 800);
      return;
    }

    if (url.pathname === '/api/health') return send(res, 200, { ok: true, bootedAt: BOOTED });

    // static
    const file = path.join(PUBLIC, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname).replace(/^\/+/, ''));
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(res, 404, 'not found', 'text/plain');
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': url.pathname.startsWith('/art/') ? 'public, max-age=86400' : 'no-cache' });
    fs.createReadStream(file).pipe(res);
  } catch (err) {
    send(res, /^refused/.test(err.message || '') ? 400 : 500, { error: err.message });
  }
});

server.listen(PORT, async () => {
  console.log(`The House is open on :${PORT} (house at ${house.HOUSE})`);
  let awake = false;
  const tryWake = async () => {
    try { await ghost.wake(); awake = true; }
    catch (e) { ghost.note('error', `The ghost cannot wake: ${e.message}`); }
  };
  await tryWake();
  // The ghost only moves while someone is in the house. No visitors: the Sprite sleeps.
  setInterval(() => {
    if (Date.now() - lastVisit > 30000) return;
    if (!awake) return tryWake();
    ghost.tick();
  }, TICK_MS);
});
