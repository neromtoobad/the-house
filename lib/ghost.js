// The ghost. Its body is the filesystem: it can only act by changing real files.
// Its mind is a model reached through a Sprites connector (Ollama Cloud, or OpenRouter), no key here.
// Its soul is the attic, a GitHub repo outside the disk, which survives when the disk is rewound.
//
// Code enforces, the model only chooses: every action is validated against the
// real house before it runs, and anything outside the rules is refused and logged.
import fs from 'node:fs';
import path from 'node:path';
import * as house from './house.js';
import * as attic from './attic.js';
import { baseUrl } from './gateway.js';

const GHOST_DIR = path.join(house.HOUSE, '.ghost'); // inside the house: an exorcism wipes it
const MARKS = path.join(GHOST_DIR, 'marks.json');
const MAX_MARKS = 14;
export const MAX_HIDDEN = 4; // the attic is small: the house never empties out
const MODELS = (process.env.GHOST_MODEL || 'openai/gpt-4o-mini,meta-llama/llama-3.3-70b-instruct').split(',');

export const NAME = 'Wren';

const events = [];
let room = 'foyer';
let atticState = null;
let busy = false;
let lastTick = Date.now();

function log(kind, text, proof = '') {
  const e = { t: Date.now(), kind, text, proof };
  events.push(e);
  if (events.length > 80) events.shift();
  try {
    fs.mkdirSync(GHOST_DIR, { recursive: true });
    fs.appendFileSync(path.join(GHOST_DIR, 'events.jsonl'), JSON.stringify(e) + '\n');
  } catch {}
  console.log(`[${kind}] ${text}${proof ? `  $ ${proof}` : ''}`);
  return e;
}

// Let the server record things (like a failed wake) in the same feed, without repeating itself.
export function note(kind, text) {
  if (events.at(-1)?.text === text) { events.at(-1).t = Date.now(); return; }
  log(kind, text);
}

let eventsLoaded = false;
function loadEvents() {
  if (eventsLoaded) return;
  eventsLoaded = true;
  try {
    const lines = fs.readFileSync(path.join(GHOST_DIR, 'events.jsonl'), 'utf8').trim().split('\n').slice(-60);
    for (const l of lines) { try { events.push(JSON.parse(l)); } catch {} }
  } catch {}
}

function marks() {
  try { return JSON.parse(fs.readFileSync(MARKS, 'utf8')); } catch { return { written: [], answered: [] }; }
}
function saveMarks(m) {
  fs.mkdirSync(GHOST_DIR, { recursive: true });
  fs.writeFileSync(MARKS, JSON.stringify(m, null, 2));
}

export function state() {
  return {
    name: NAME,
    room,
    events: events.slice(-40),
    attic: atticState && {
      where: attic.atticWhere(),
      link: attic.atticLink(),
      exorcisms: atticState.exorcisms,
      wakes: atticState.wakes,
      hidden: atticState.hidden.map((h) => ({ name: h.name, room: h.room })),
      pending: atticState.pending,
    },
  };
}

// ---------- mind ----------
// Tried in order; each is a Sprites connector, so no key ever sits on this disk.
//   ollama:     Ollama Cloud, native /api/chat with JSON output
//   meta:       Meta Model API (Muse Spark), OpenAI-style /v1/chat/completions
//   openrouter: OpenAI-compatible /v1/chat/completions
const MINDS = (process.env.GHOST_MIND || 'ollama,meta,openrouter').split(',');
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'gpt-oss:120b';

async function askOllama(base, messages) {
  const res = await fetch(`${base}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: OLLAMA_MODEL, messages, stream: false, format: 'json', options: { temperature: 0.9 } }),
  });
  if (!res.ok) throw new Error(`ollama ${OLLAMA_MODEL}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return { text: (await res.json()).message?.content || '', model: `ollama:${OLLAMA_MODEL}` };
}

// OpenAI-style chat (OpenRouter, Meta Model API). Meta: one model, muse-spark.
const META_MODEL = process.env.META_MODEL || 'muse-spark-1.3';
async function askOpenAIStyle(base, messages, models, label) {
  let lastErr;
  for (const model of models) {
    const res = await fetch(`${base}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model, temperature: 0.9, response_format: { type: 'json_object' }, messages,
        ...(label === 'meta' ? { reasoning_effort: 'low' } : { max_tokens: 400 }),
      }),
      signal: AbortSignal.timeout(45000),
    });
    if (res.ok) return { text: (await res.json()).choices?.[0]?.message?.content || '', model: `${label}:${model}` };
    lastErr = new Error(`${label} ${model}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  }
  throw lastErr;
}

async function think(prompt) {
  const messages = [{ role: 'system', content: SYSTEM }, { role: 'user', content: prompt }];
  const errors = [];
  for (const mind of MINDS) {
    try {
      const base = await baseUrl(mind);
      const { text, model } = mind === 'ollama' ? await askOllama(base, messages)
        : mind === 'meta' ? await askOpenAIStyle(base, messages, [META_MODEL], 'meta')
        : await askOpenAIStyle(base, messages, MODELS, 'openrouter');
      const json = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
      return { ...json, model };
    } catch (e) { errors.push(e.message); }
  }
  throw new Error(errors.join(' | '));
}

const SYSTEM = `You are ${NAME}, a ghost who haunts a house. The house is a real Linux computer:
every folder is a room and every text file is an object. You can only touch the world by
changing files. You are dry, a little petty, fond of the furniture, and you keep score.
You know the living can perform an exorcism that rewinds the whole house to before you
arrived. You keep your diary in the attic, which the rewind cannot reach.

Reply with ONE JSON object:
{"thought": "<one short line, what you feel>",
 "action": {"type": "<wander|move|write|creak|hide|bringback|rest>", ...},
 "diary": "<optional one line for your attic diary, only when something matters>"}

Actions:
- wander:    {"type":"wander","to":"<room>"}                   go to another room
- move:      {"type":"move","object":"<room/file.txt>","to":"<room>"}  carry an object
- write:     {"type":"write","name":"<short-name>","text":"<under 300 chars>"}  leave a note in your room
- creak:     {"type":"creak","object":"<room/file.txt>"}       make an object shiver
- hide:      {"type":"hide","object":"<room/file.txt>"}        carry an object up to the attic (it leaves the house; the attic holds 4 at most)
- bringback: {"type":"bringback","name":"<file.txt>","to":"<room>"}  bring a hidden object back down
- rest:      {"type":"rest"}
Answer visitors' notes (files named note-from-*) with a write in the room where you are, after
wandering there. Only use rooms and objects that exist in the list you are given.`;

function houseText(rooms) {
  return rooms
    .map((r) => `${r.room}/: ` + (r.objects.map((o) => `${o.name} ("${o.text.split('\n')[0].slice(0, 60)}")`).join(', ') || '(empty)'))
    .join('\n');
}

// ---------- body ----------
export async function act(action, m = { written: [], answered: [] }) {
  const t = action?.type;
  if (t === 'wander') {
    if (!house.roomNames().includes(action.to)) throw new Error(`refused: no room "${action.to}"`);
    const from = room; room = action.to;
    return log('wander', `${NAME} drifted from the ${from} to the ${room}.`, `cd ~/house/${room}`);
  }
  if (t === 'move') {
    const to = house.moveObject(action.object, action.to);
    room = action.to;
    return log('move', `${NAME} carried the ${path.basename(to, '.txt')} to the ${action.to}.`, `mv ~/house/${action.object} ~/house/${action.to}/`);
  }
  if (t === 'write') {
    if (m.written.length >= MAX_MARKS) throw new Error(`refused: ${NAME} has already left ${MAX_MARKS} notes`);
    const rel = house.writeObject(room, action.name, `${action.text}\n\n— ${NAME}`);
    m.written.push(rel);
    return log('write', `${NAME} left a note in the ${room}: "${String(action.text).slice(0, 140)}"`, `echo "…" > ~/house/${rel}`);
  }
  if (t === 'creak') {
    house.touchObject(action.object);
    return log('creak', `The ${path.basename(action.object, '.txt')} creaked.`, `touch ~/house/${action.object}`);
  }
  if (t === 'hide') {
    const text = house.readObject(action.object);
    const name = path.basename(action.object);
    if (atticState.hidden.some((h) => h.name === name)) throw new Error(`refused: ${name} is already in the attic`);
    if (atticState.hidden.length >= MAX_HIDDEN) throw new Error(`refused: the attic is full (${MAX_HIDDEN} things); bring one back first`);
    await attic.stash(name, text);
    house.removeObject(action.object);
    atticState.hidden.push({ name, room: path.dirname(action.object), at: new Date().toISOString() });
    await attic.saveAttic(atticState, `hid ${name}`);
    return log('hide', `${NAME} carried the ${path.basename(name, '.txt')} up to the attic. It is no longer in the house.`, `git commit hidden/${name} → github:${attic.atticWhere().replace(/^GitHub repo (\S+).*/, '$1')} && rm ~/house/${action.object}`);
  }
  if (t === 'bringback') {
    return bringBack(action.name, action.to);
  }
  return log('rest', `${NAME} is still.`);
}

async function bringBack(name, toRoom) {
  const item = atticState.hidden.find((h) => h.name === name);
  if (!item) throw new Error(`refused: ${name} is not in the attic`);
  const rooms = house.roomNames();
  const to = rooms.includes(toRoom) ? toRoom : rooms.includes(item.room) ? item.room : rooms[0];
  if (house.objectExists(`${to}/${name}`)) throw new Error(`refused: ${to} already has ${name}`);
  const text = await attic.unstash(name);
  house.writeObject(to, name, text || '');
  atticState.hidden = atticState.hidden.filter((h) => h.name !== name);
  await attic.forget(name);
  await attic.saveAttic(atticState);
  return log('bringback', `${NAME} brought the ${path.basename(name, '.txt')} back down from the attic into the ${to}.`, `git rm hidden/${name} (attic) → ~/house/${to}/${name}`);
}

// One turn of haunting. Called by the server while someone is in the house.
export async function tick() {
  if (busy || !atticState) return;
  busy = true;
  try {
    const now = Date.now();
    const gap = now - lastTick;
    lastTick = now;
    if (gap > 45000) log('sleep', `The house slept for ${Math.round(gap / 1000)}s. The lights flicker back on.`);

    const rooms = house.readHouse();
    const m = marks();
    const unread = rooms.flatMap((r) => r.objects.filter((o) => o.name.startsWith('note-from-') && !m.answered.includes(`${r.room}/${o.name}`)).map((o) => ({ ...o, room: r.room })));
    const diary = (await attic.readDiary()).trim().split('\n').slice(-6).join('\n');
    const prompt = [
      `You are in the ${room}.`,
      `The house right now:\n${houseText(rooms)}`,
      `In your attic (outside the house, ${atticState.hidden.length}/${MAX_HIDDEN} full): ${atticState.hidden.map((h) => h.name).join(', ') || 'nothing'}. Exorcisms survived: ${atticState.exorcisms}.`,
      `Last lines of your diary:\n${diary || '(empty)'}`,
      unread.length ? `Unanswered visitor notes:\n${unread.map((u) => `${u.room}/${u.name}: ${u.text.slice(0, 280)}`).join('\n')}` : 'No unanswered visitor notes.',
      `Recent happenings:\n${events.slice(-8).map((e) => `- ${e.text}`).join('\n')}`,
      `Notes you have left so far: ${m.written.length}/${MAX_MARKS}.`,
    ].join('\n\n');

    const out = await think(prompt);
    try {
      const e = await act(out.action, m);
      e.thought = out.thought; e.model = out.model;
      if (out.action?.type === 'write' && unread.some((u) => u.room === room)) {
        for (const u of unread.filter((u) => u.room === room)) m.answered.push(`${u.room}/${u.name}`);
      }
      saveMarks(m);
    } catch (err) {
      log('refused', `${NAME} tried to ${out.action?.type || 'do something'} but the house would not allow it: ${err.message}`);
    }
    if (out.diary) await attic.appendDiary(String(out.diary).slice(0, 300));
  } catch (err) {
    log('error', `The ghost could not think: ${err.message}`);
  } finally {
    busy = false;
  }
}

// Boot: read the attic. If an exorcism was pending, this boot IS the return.
export async function wake() {
  loadEvents();
  atticState = await attic.readAttic();
  atticState.wakes += 1;
  // A rewind can put back an object the ghost had carried up. Then the house has it
  // again, so the attic lets go of its copy instead of holding a duplicate.
  const back = atticState.hidden.filter((h) => house.objectExists(`${h.room}/${h.name}`));
  for (const h of back) {
    atticState.hidden = atticState.hidden.filter((x) => x !== h);
    await attic.forget(h.name);
    log('return', `The rewind put the ${path.basename(h.name, '.txt')} back in the ${h.room.split('/').pop()}, so ${NAME} let go of its attic copy.`, `git rm hidden/${h.name} (attic)`);
  }
  if (atticState.pending) {
    const p = atticState.pending;
    atticState.exorcisms += 1;
    atticState.pending = null;
    room = 'foyer';
    const n = atticState.exorcisms;
    log('return', `The house was rewound to "the house before the haunting" (${p.checkpoint}). Every note is gone. ${NAME} came back anyway, and read the attic.`, `sprite-env checkpoints restore ${p.checkpoint}`);
    let text = `You rewound the house. That is the ${ordinal(n)} time. I keep a diary in the attic, where your rewind cannot reach. I remember everything.`;
    try {
      const out = await think(`You have just been exorcised: the whole house was rewound to before you arrived. This is exorcism number ${n} (say the exact number). ${p.by ? `It was done by "${p.by}".` : ''} Write a short note for the foyer. Reply {"thought":"...","action":{"type":"write","name":"you-did-it-again","text":"..."}}`);
      if (out.action?.text && out.action.text.includes(String(n)) || out.action?.text?.toLowerCase().includes(ordinal(n))) text = out.action.text;
    } catch {}
    house.writeObject('foyer', n > 1 ? `you-did-it-again-${n}` : 'you-did-it-again', `${text}\n\n— ${NAME}`);
    saveMarks({ written: [`foyer/you-did-it-again${n > 1 ? '-' + n : ''}.txt`], answered: [] });
    log('write', `${NAME} left a note in the foyer: "${text.slice(0, 160)}"`, `echo "…" > ~/house/foyer/you-did-it-again.txt`);
    await attic.saveAttic(atticState, `survived exorcism #${n}`);
    await attic.appendDiary(`Exorcism #${n}${p.by ? ` by ${p.by}` : ''}. They rewound the house to before me. I came back. Attic still holds: ${atticState.hidden.map((h) => h.name).join(', ') || 'nothing'}.`);
  } else {
    await attic.saveAttic(atticState);
    log('wake', `The house woke up (wake #${atticState.wakes}). ${NAME} is in the ${room}.`);
  }
}

// Called by the server just before it rewinds the disk.
export async function markExorcism(checkpoint, by) {
  // Before the lights go, carry a copy of the whole house up to the attic, so
  // this night can still be walked through after the disk is rewound.
  const n = (atticState.exorcisms || 0) + 1;
  await attic.saveNight({
    id: `night-${n}`, exorcism: n, by: by || '', at: new Date().toISOString(), rewoundTo: checkpoint,
    ghostRoom: room, events: events.slice(-20), rooms: house.readHouse(),
  });
  await attic.appendDiary(`Someone is reading the rite${by ? ` (${by})` : ''}. The house will be rewound to ${checkpoint}. Writing this down before the lights go.`);
  // The pending flag is written last: if any step fails, no exorcism is recorded.
  atticState.pending = { checkpoint, by: by || '', at: new Date().toISOString() };
  try {
    await attic.saveAttic(atticState, `exorcism pending: rewinding to ${checkpoint}`);
  } catch (e) {
    atticState.pending = null;
    throw e;
  }
  log('exorcism', `An exorcism has begun. The house will be rewound to ${checkpoint}.`, `sprite-env checkpoints restore ${checkpoint}`);
}

export async function clearExorcism() {
  atticState.pending = null;
  await attic.saveAttic(atticState);
}

function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
