// The attic lives OUTSIDE the house: in Box, reached through the Sprites Box connector.
// An exorcism rewinds the Sprite's whole disk, but it cannot touch Box.
// So the ghost's diary, its exorcism count and the things it hid survive.
//
// Layout in Box (folder "the-house-attic" at the root):
//   attic.json   machine state: { exorcisms, pending, hidden: [{name, room, fileId}], events }
//   diary.md     the ghost's diary, human-readable (open it in the Box web app)
//   <object>.txt objects the ghost carried up to the attic
//
// Dev mode: set ATTIC_DIR to use a local folder instead (never on the Sprite).
import fs from 'node:fs';
import path from 'node:path';
import { baseUrl } from './gateway.js';

const FOLDER = process.env.ATTIC_FOLDER || 'the-house-attic';
const LOCAL = process.env.ATTIC_DIR || '';

const empty = () => ({ exorcisms: 0, pending: null, hidden: [], wakes: 0, created: new Date().toISOString() });

// ---------- local dev backend ----------
const local = {
  async read(name) {
    try { return fs.readFileSync(path.join(LOCAL, name), 'utf8'); } catch { return null; }
  },
  async write(name, text) {
    fs.mkdirSync(LOCAL, { recursive: true });
    fs.writeFileSync(path.join(LOCAL, name), text);
    return { id: `local:${name}` };
  },
  async remove(name) { try { fs.unlinkSync(path.join(LOCAL, name)); } catch {} },
  where() { return `local folder ${LOCAL} (dev only)`; },
};

// ---------- Box backend (Sprites connector) ----------
let folderId = null;
const ids = new Map();

async function box(pathname, init = {}) {
  const base = await baseUrl('box');
  const res = await fetch(`${base}${pathname}`, { redirect: 'follow', ...init });
  if (!res.ok && res.status !== 404) {
    throw new Error(`box ${init.method || 'GET'} ${pathname}: ${res.status} ${(await res.text()).slice(0, 300)}`);
  }
  return res;
}

async function ensureFolder() {
  if (folderId) return folderId;
  const list = await (await box(`/folders/0/items?fields=id,name,type&limit=1000`)).json();
  const hit = (list.entries || []).find((e) => e.type === 'folder' && e.name === FOLDER);
  if (hit) { folderId = hit.id; return folderId; }
  const made = await box(`/folders`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: FOLDER, parent: { id: '0' } }),
  });
  folderId = (await made.json()).id;
  return folderId;
}

async function findFile(name) {
  if (ids.has(name)) return ids.get(name);
  const fid = await ensureFolder();
  const list = await (await box(`/folders/${fid}/items?fields=id,name,type&limit=1000`)).json();
  for (const e of list.entries || []) if (e.type === 'file') ids.set(e.name, e.id);
  return ids.get(name) || null;
}

// Box uploads go to upload.box.com. The connector forwards them under /upload
// unless BOX_UPLOAD_PATH says otherwise (checked live, see README).
const UPLOAD = process.env.BOX_UPLOAD_PATH || '/upload';

async function upload(name, text) {
  const fid = await ensureFolder();
  const existing = await findFile(name);
  const form = new FormData();
  form.append('attributes', JSON.stringify(existing ? { name } : { name, parent: { id: fid } }));
  form.append('file', new Blob([text], { type: 'text/plain' }), name);
  const p = existing ? `${UPLOAD}/files/${existing}/content` : `${UPLOAD}/files/content`;
  const res = await box(p, { method: 'POST', body: form });
  const out = await res.json();
  const id = out.entries?.[0]?.id || existing;
  ids.set(name, id);
  return { id };
}

const remote = {
  async read(name) {
    const id = await findFile(name);
    if (!id) return null;
    const res = await box(`/files/${id}/content`);
    if (res.status === 404) return null;
    return await res.text();
  },
  write: upload,
  // The connector does not forward deletes, so a "taken back" object is
  // emptied instead and the record drops it.
  async remove(name) { if (await findFile(name)) await upload(name, ''); },
  where() { return `Box folder "${FOLDER}" via the Sprites Box connector`; },
};

const store = LOCAL ? local : remote;

export function atticWhere() { return store.where(); }

export async function readAttic() {
  const raw = await store.read('attic.json');
  if (!raw) return empty();
  try { return { ...empty(), ...JSON.parse(raw) }; } catch { return empty(); }
}

export async function saveAttic(state) {
  await store.write('attic.json', JSON.stringify(state, null, 2));
}

export async function readDiary() {
  return (await store.read('diary.md')) || '';
}

export async function appendDiary(line) {
  const prev = await readDiary();
  const stamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
  const next = (prev || '# The ghost\'s diary\n\nKept in the attic, where exorcisms can\'t reach.\n\n') + `- **${stamp} UTC** ${line}\n`;
  await store.write('diary.md', next);
  return next;
}

export async function stash(name, text) { return store.write(name, text); }
export async function unstash(name) { return store.read(name); }
export async function forget(name) { return store.remove(name); }
