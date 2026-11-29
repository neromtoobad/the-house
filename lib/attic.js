// The attic lives OUTSIDE the house: in a GitHub repo, reached through the Sprites
// GitHub connector (no token on this disk). An exorcism rewinds the Sprite's whole
// disk, but it cannot touch GitHub. So the ghost's diary, its exorcism count and the
// things it hid survive, and every change to them is a real git commit.
//
// Layout in the repo (default <you>/the-house-attic, private):
//   attic.json   machine state: { exorcisms, pending, hidden: [...], wakes }
//   diary.md     the ghost's diary, human-readable
//   hidden/<object>.txt   objects the ghost carried up to the attic
//   nights/night-<n>.json the whole house, copied up just before exorcism #n
//
// Dev mode: set ATTIC_DIR to use a local folder instead (never on the Sprite).
import fs from 'node:fs';
import path from 'node:path';
import { baseUrl } from './gateway.js';

const REPO_NAME = process.env.ATTIC_REPO || 'the-house-attic';
const LOCAL = process.env.ATTIC_DIR || '';

const empty = () => ({ exorcisms: 0, pending: null, hidden: [], wakes: 0, created: new Date().toISOString() });

// ---------- local dev backend ----------
const local = {
  async read(name) {
    try { return fs.readFileSync(path.join(LOCAL, name), 'utf8'); } catch { return null; }
  },
  async write(name, text) {
    fs.mkdirSync(path.dirname(path.join(LOCAL, name)), { recursive: true });
    fs.writeFileSync(path.join(LOCAL, name), text);
  },
  async remove(name) { try { fs.unlinkSync(path.join(LOCAL, name)); } catch {} },
  async list(dir) { try { return fs.readdirSync(path.join(LOCAL, dir)); } catch { return []; } },
  where() { return `local folder ${LOCAL} (dev only)`; },
  link() { return null; },
};

// ---------- GitHub backend (Sprites connector) ----------
let repo = null; // "owner/name"
const shas = new Map();

async function gh(pathname, init = {}) {
  const base = await baseUrl('github');
  const { allow, ...rest } = init;
  const res = await fetch(`${base}${pathname}`, {
    ...rest,
    headers: { accept: 'application/vnd.github+json', 'content-type': 'application/json', 'user-agent': 'the-house', ...(init.headers || {}) },
  });
  if (!res.ok && res.status !== 404 && !(allow || []).includes(res.status)) {
    throw new Error(`github ${init.method || 'GET'} ${pathname}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  }
  return res;
}

async function ensureRepo() {
  if (repo) return repo;
  const me = await (await gh('/user')).json();
  const full = `${me.login}/${REPO_NAME}`;
  const found = await gh(`/repos/${full}`);
  if (found.status === 404) {
    await gh('/user/repos', {
      method: 'POST',
      body: JSON.stringify({
        name: REPO_NAME,
        private: process.env.ATTIC_PUBLIC !== '1',
        description: 'The attic of The House: a ghost keeps its diary here, outside the Sprite, where exorcisms cannot reach.',
        auto_init: true,
      }),
    });
  }
  repo = full;
  return repo;
}

async function read(name) {
  const r = await ensureRepo();
  const res = await gh(`/repos/${r}/contents/${encodeURIComponent(name).replace(/%2F/g, '/')}`);
  if (res.status === 404) { shas.delete(name); return null; }
  const file = await res.json();
  shas.set(name, file.sha);
  return Buffer.from(file.content || '', 'base64').toString('utf8');
}

async function write(name, text, message) {
  const r = await ensureRepo();
  const p = encodeURIComponent(name).replace(/%2F/g, '/');
  const put = (sha) => gh(`/repos/${r}/contents/${p}`, {
    method: 'PUT',
    allow: [409, 422], // stale sha: re-read and retry once below
    body: JSON.stringify({ message: message || `attic: ${name}`, content: Buffer.from(text).toString('base64'), ...(sha ? { sha } : {}) }),
  });
  if (!shas.has(name)) await read(name);
  let res = await put(shas.get(name));
  if (res.status === 409 || res.status === 422) { await read(name); res = await put(shas.get(name)); }
  if (!res.ok) throw new Error(`github PUT ${name}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  const out = await res.json();
  if (out.content?.sha) shas.set(name, out.content.sha);
}

async function remove(name) {
  const r = await ensureRepo();
  if (!shas.has(name)) await read(name);
  const sha = shas.get(name);
  if (!sha) return;
  await gh(`/repos/${r}/contents/${encodeURIComponent(name).replace(/%2F/g, '/')}`, {
    method: 'DELETE',
    body: JSON.stringify({ message: `attic: ${name} taken back down`, sha }),
  });
  shas.delete(name);
}

async function list(dir) {
  const r = await ensureRepo();
  const res = await gh(`/repos/${r}/contents/${dir}`);
  if (res.status === 404) return [];
  const items = await res.json();
  return Array.isArray(items) ? items.filter((i) => i.type === 'file').map((i) => i.name) : [];
}

const remote = {
  read, write, remove, list,
  where() { return repo ? `GitHub repo ${repo} via the Sprites GitHub connector` : 'GitHub via the Sprites GitHub connector'; },
  link() { return repo ? `https://github.com/${repo}` : null; },
};

const store = LOCAL ? local : remote;

// One attic write at a time. The ghost's turns and an exorcism can overlap, and
// read-modify-write on the same GitHub file would otherwise race (409s, lost lines).
let chain = Promise.resolve();
function serial(fn) {
  const run = chain.then(fn, fn);
  chain = run.catch(() => {});
  return run;
}

export function atticWhere() { return store.where(); }
export function atticLink() { return store.link(); }

export async function readAttic() {
  const raw = await store.read('attic.json');
  if (!raw) return empty();
  try { return { ...empty(), ...JSON.parse(raw) }; } catch { return empty(); }
}

export async function saveAttic(state, why) {
  return serial(() => store.write('attic.json', JSON.stringify(state, null, 2) + '\n', why ? `attic: ${why}` : undefined));
}

export async function readDiary() {
  return (await store.read('diary.md')) || '';
}

export function appendDiary(line) {
  return serial(() => appendDiaryNow(line));
}
async function appendDiaryNow(line) {
  const prev = await readDiary();
  const stamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
  const next = (prev || '# The ghost\'s diary\n\nKept in the attic, where exorcisms can\'t reach.\n\n') + `- **${stamp} UTC** ${line}\n`;
  await store.write('diary.md', next, `diary: ${line.slice(0, 60)}`);
  return next;
}

export async function stash(name, text) { return serial(() => store.write(`hidden/${name}`, text, `the ghost carried ${name} up to the attic`)); }
export async function unstash(name) { return store.read(`hidden/${name}`); }
export async function forget(name) { return serial(() => store.remove(`hidden/${name}`)); }

// Past nights: a copy of the whole house, carried up just before each exorcism.
const NIGHT_ID = /^night-\d{1,6}$/;
export async function saveNight(night) {
  if (!NIGHT_ID.test(night.id)) throw new Error('bad night id');
  return serial(() => store.write(`nights/${night.id}.json`, JSON.stringify(night, null, 1) + '\n', `the ghost carried ${night.id} up to the attic`));
}
export async function listNights() {
  return (await store.list('nights')).map((f) => f.replace(/\.json$/, '')).filter((id) => NIGHT_ID.test(id))
    .sort((a, b) => Number(a.split('-')[1]) - Number(b.split('-')[1]));
}
export async function readNight(id) {
  if (!NIGHT_ID.test(id)) throw new Error('refused: bad night id');
  const raw = await store.read(`nights/${id}.json`);
  if (!raw) throw new Error(`refused: no ${id} in the attic`);
  return JSON.parse(raw);
}
