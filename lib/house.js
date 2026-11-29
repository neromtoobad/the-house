// The house is a real folder on the Sprite's disk.
// Every folder is a room, every file is an object in that room.
// Nothing here is simulated: the page draws whatever `find` would print.
import fs from 'node:fs';
import path from 'node:path';

export const HOUSE = path.resolve(process.env.HOUSE_DIR || path.join(process.env.HOME || '/home/sprite', 'house'));

const NAME_OK = /^[a-z0-9][a-z0-9-]{0,40}(\.txt)?$/;
const MAX_FILE_BYTES = 2000;

// Resolve a house-relative path and refuse anything that escapes the house.
export function inHouse(rel) {
  const clean = String(rel || '').replace(/^\/+/, '');
  const abs = path.resolve(HOUSE, clean);
  if (abs !== HOUSE && !abs.startsWith(HOUSE + path.sep)) {
    throw new Error(`refused: ${rel} is outside the house`);
  }
  return abs;
}

export function safeName(name) {
  const n = String(name || '').toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9.-]/g, '');
  const withExt = n.endsWith('.txt') ? n : `${n}.txt`;
  if (!NAME_OK.test(withExt)) throw new Error(`refused: bad object name "${name}"`);
  return withExt;
}

// Read the house as rooms. `root` lets us read an old checkpoint
// (/.sprite/checkpoints/vN/...) with the same code.
export function readHouse(root = HOUSE) {
  const rooms = [];
  const walk = (dir, rel) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    const objects = [];
    let hasRooms = false;
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) { hasRooms = true; walk(abs, rel ? `${rel}/${e.name}` : e.name); continue; }
      if (!e.isFile()) continue;
      const st = fs.statSync(abs);
      let text = '';
      try { text = fs.readFileSync(abs, 'utf8').slice(0, MAX_FILE_BYTES); } catch {}
      objects.push({ name: e.name, text, bytes: st.size, mtime: st.mtimeMs });
    }
    // A folder that only holds other rooms (like upstairs/) is a landing, not a room.
    if (rel && !(hasRooms && !objects.length)) rooms.push({ room: rel, objects: objects.sort((a, b) => a.name.localeCompare(b.name)) });
  };
  walk(root, '');
  return rooms.sort((a, b) => a.room.localeCompare(b.room));
}

export function roomNames() {
  return readHouse().map((r) => r.room);
}

export function writeObject(room, name, text) {
  const dir = inHouse(room);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error(`refused: no room "${room}"`);
  const file = safeName(name);
  const body = String(text || '').slice(0, MAX_FILE_BYTES);
  fs.writeFileSync(path.join(dir, file), body.endsWith('\n') ? body : body + '\n');
  return `${room}/${file}`;
}

export function moveObject(from, toRoom) {
  const src = inHouse(from);
  if (!fs.existsSync(src) || !fs.statSync(src).isFile()) throw new Error(`refused: no object "${from}"`);
  const destDir = inHouse(toRoom);
  if (!fs.existsSync(destDir) || !fs.statSync(destDir).isDirectory()) throw new Error(`refused: no room "${toRoom}"`);
  const dest = path.join(destDir, path.basename(src));
  if (fs.existsSync(dest)) throw new Error(`refused: ${toRoom} already has ${path.basename(src)}`);
  fs.renameSync(src, dest);
  return `${toRoom}/${path.basename(src)}`;
}

// "Creak": bump the file's mtime so the page sees the object shiver.
export function touchObject(rel) {
  const abs = inHouse(rel);
  if (!fs.existsSync(abs)) throw new Error(`refused: no object "${rel}"`);
  const now = new Date();
  fs.utimesSync(abs, now, now);
  return rel;
}

export function readObject(rel) {
  return fs.readFileSync(inHouse(rel), 'utf8');
}

export function removeObject(rel) {
  fs.unlinkSync(inHouse(rel));
}

export function objectExists(rel) {
  try { return fs.statSync(inHouse(rel)).isFile(); } catch { return false; }
}
