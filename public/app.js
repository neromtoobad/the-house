// The page only draws what /api/house reads off the real disk.
// Rooms are folders, objects are files; the art is just how each one is drawn.
const $ = (id) => document.getElementById(id);

const STOREYS = [
  ['Upstairs', [['upstairs/nursery', 3], ['upstairs/bedroom', 3]]],
  ['Ground floor', [['parlour', 2], ['foyer', 2], ['dining-room', 2], ['library', 3], ['kitchen', 3]]],
  ['Below', [['cellar', 6]]],
];
const ROOM_ART = new Set(['nursery', 'bedroom', 'parlour', 'foyer', 'dining-room', 'library', 'kitchen', 'cellar']);
const OBJECT_ART = new Set(['coat-stand', 'umbrella', 'welcome-mat', 'grandfather-clock', 'piano', 'portrait', 'teacup', 'kettle', 'bread-knife', 'atlas', 'candle', 'unfinished-letter', 'long-table', 'silver-spoon', 'jar-of-plums', 'old-trunk', 'music-box', 'rocking-horse', 'mirror', 'quilt']);
const TALL = new Set(['coat-stand', 'grandfather-clock', 'mirror', 'piano']);
const FLAT = new Set(['welcome-mat', 'silver-spoon', 'bread-knife', 'unfinished-letter', 'quilt', 'teacup']);
// Wren's pose is chosen by what it actually did last.
const POSE = { wander: 'idle', wake: 'idle', move: 'carry', hide: 'carry', bringback: 'carry', write: 'write', creak: 'creak', exorcism: 'creak', rest: 'rest', sleep: 'rest', return: 'smug', refused: 'smug', error: 'rest' };

let at = null;            // null = tonight; else night-<n>
let lastSeen = new Map(); // path -> mtime, to make changed objects shiver
let bootedAt = null;
let rewinding = null;
let lastExo = null;

const label = (room) => room.split('/').pop().replace(/-/g, ' ');
const base = (name) => name.replace(/\.txt$/, '');
const pretty = (name) => base(name).replace(/-/g, ' ');
const art = (name) => OBJECT_ART.has(base(name)) ? `/art/objects/${base(name)}.webp` : null;
const escape = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ago = (t) => {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return new Date(t).toLocaleString();
};

function openObject(path, o) {
  const img = art(o.name);
  $('obj-img').hidden = !img; if (img) $('obj-img').src = img;
  $('obj-path').textContent = `~/house/${path}  ·  ${o.bytes} bytes`;
  $('obj-text').textContent = o.text || '(empty)';
  $('obj-dialog').showModal();
}

function drawRoom(r, span, here) {
  const el = document.createElement('div');
  const key = r.room.split('/').pop();
  el.className = `room span${span}`;
  el.dataset.room = r.room;
  el.style.backgroundImage = ROOM_ART.has(key) ? `url(/art/rooms/${key}.webp)` : 'linear-gradient(#cdbfa9,#a8957c)';
  if (here) el.classList.add('here');
  el.innerHTML = `<span class="room-tag"><b>${escape(label(r.room))}</b><code>~/house/${escape(r.room)}/</code></span><div class="wall"></div><div class="floor"></div>`;
  const wall = el.querySelector('.wall'), floor = el.querySelector('.floor');
  for (const o of r.objects) {
    const p = `${r.room}/${o.name}`;
    const prev = lastSeen.get(p);
    const fresh = !at && ((prev !== undefined && prev !== o.mtime) || (prev === undefined && lastSeen.size));
    const b = document.createElement('button');
    b.title = `~/house/${p}`;
    b.onclick = () => openObject(p, o);
    const visitor = o.name.startsWith('note-from-');
    const byWren = /— Wren\s*$/.test(o.text);
    if (visitor || byWren) {
      b.className = `note${byWren ? ' wren' : ''}${fresh ? ' fresh' : ''}`;
      const first = o.text.replace(/\n+— Wren\s*$/, '').split('\n')[0];
      const who = visitor ? `from ${base(o.name).replace(/^note-from-/, '').replace(/-[a-z0-9]{4}$/, '').replace(/-/g, ' ')}` : 'from Wren';
      b.innerHTML = `${escape(first.slice(0, 70))}${first.length > 70 ? '…' : ''}<span class="who">${escape(who)}</span>`;
      wall.append(b);
      continue;
    }
    const img = art(o.name);
    const k = base(o.name);
    b.className = `obj${img ? '' : ' chip'}${TALL.has(k) ? ' tall' : ''}${FLAT.has(k) ? ' flat' : ''}${fresh ? ' fresh' : ''}`;
    b.innerHTML = img ? `<img src="${img}" alt="${escape(pretty(o.name))}" loading="lazy"><span class="name">${escape(pretty(o.name))}</span>` : escape(pretty(o.name));
    floor.append(b);
  }
  return el;
}

function drawPlan(data) {
  const plan = $('plan');
  plan.innerHTML = '';
  const byRoom = new Map(data.rooms.map((r) => [r.room, r]));
  const placed = new Set();
  const here = data.ghost?.room;
  for (const [name, rooms] of STOREYS) {
    const present = rooms.filter(([room]) => byRoom.has(room));
    if (!present.length) continue;
    const tag = document.createElement('div'); tag.className = 'storey-label'; tag.textContent = name; plan.append(tag);
    for (const [room, span] of present) { plan.append(drawRoom(byRoom.get(room), span, room === here)); placed.add(room); }
  }
  const extra = data.rooms.filter((r) => !placed.has(r.room));
  if (extra.length) {
    const tag = document.createElement('div'); tag.className = 'storey-label'; tag.textContent = 'New rooms'; plan.append(tag);
    extra.forEach((r) => plan.append(drawRoom(r, 3, r.room === here)));
  }
  if (!at) lastSeen = new Map(data.rooms.flatMap((r) => r.objects.map((o) => [`${r.room}/${o.name}`, o.mtime])));

  const hidden = (data.ghost?.attic?.hidden || []).map((h) => typeof h === 'string' ? { name: h, room: '' } : h);
  $('attic-floor').innerHTML = hidden.map((h) => art(h.name)
    ? `<img src="${art(h.name)}" alt="${escape(pretty(h.name))}" title="${escape(pretty(h.name))}${h.room ? `: carried up from the ${escape(label(h.room))}` : ''}">`
    : `<span class="obj chip">${escape(pretty(h.name))}</span>`).join('');

  const sel = $('note-room');
  const keep = sel.value;
  sel.innerHTML = data.rooms.map((r) => `<option value="${escape(r.room)}">${escape(label(r.room))}</option>`).join('');
  sel.value = keep && byRoom.has(keep) ? keep : (here || data.rooms[0]?.room);
  placeGhost(data.ghost);
}

function placeGhost(g) {
  const ghost = $('ghost');
  const el = document.querySelector(`.room[data-room="${CSS.escape(g?.room || '')}"]`);
  if (!el) return;
  const wrap = document.querySelector('.house-wrap').getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const w = Math.round(Math.max(58, Math.min(124, r.width * 0.3)));
  ghost.style.width = `${w}px`;
  const h = w * 1.35;
  ghost.style.left = `${r.left - wrap.left + r.width * 0.8 - w / 2}px`;
  ghost.style.top = `${r.top - wrap.top + r.height * 0.8 - h}px`;

  const last = (g.events || []).filter((e) => e.kind !== 'error').at(-1);
  const fresh = last && Date.now() - last.t < 30000;
  const pose = at ? 'idle' : fresh ? (POSE[last.kind] || 'idle') : 'idle';
  ghost.className = `ghost pose-${pose}`;
  const src = `/art/wren/${pose}.webp`;
  if (!$('ghost-img').src.endsWith(src)) $('ghost-img').src = src;

  const thought = !at && last?.thought && Date.now() - last.t < 16000 ? last.thought : null;
  $('bubble').hidden = !thought;
  if (thought && $('bubble').textContent !== thought) $('bubble').textContent = thought;
}

function drawFeed(events) {
  $('feed').innerHTML = events.slice().reverse().map((e) => `
    <li class="k-${e.kind}">
      <img class="av" src="/art/wren/${POSE[e.kind] || 'idle'}.webp" alt="">
      <div>
        <span class="when">${ago(e.t)}${e.model ? ` · ${escape(e.model)}` : ''}</span>
        ${e.thought ? `<span class="thought">“${escape(e.thought)}”</span>` : ''}
        <div>${escape(e.text)}</div>
        ${e.proof ? `<code class="proof">$ ${escape(e.proof)}</code>` : ''}
      </div>
    </li>`).join('') || '<li class="hint">Nothing yet. Wren moves while someone is in the house.</li>';
}

function drawStats(g) {
  $('s-where').textContent = g ? `the ${label(g.room)}` : '–';
  const exo = g?.attic ? g.attic.exorcisms : null;
  $('s-exo').textContent = exo ?? '–';
  if (lastExo !== null && exo !== null && exo !== lastExo) {
    const s = $('s-exo').closest('.stat'); s.classList.remove('bump'); void s.offsetWidth; s.classList.add('bump');
  }
  if (!at && exo !== null) lastExo = exo;
  $('s-wakes').textContent = g?.attic ? g.attic.wakes : '–';
  $('s-attic').textContent = g?.attic ? (g.attic.hidden.length ? g.attic.hidden.map((h) => pretty(h.name || h)).join(', ') : 'nothing yet') : '–';
}

async function refresh() {
  if (rewinding) return;
  try {
    const res = await fetch(`/api/house${at ? `?at=${encodeURIComponent(at)}` : ''}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    if (bootedAt && data.bootedAt !== bootedAt && !at) lastSeen = new Map();
    bootedAt = data.bootedAt;
    drawPlan(data);
    drawFeed(data.ghost.events);
    drawStats(data.ghost);
  } catch (e) { console.warn(e); }
}

async function loadNights() {
  const res = await fetch('/api/nights');
  const { nights = [], checkpoints = [] } = await res.json();
  const ul = $('nights');
  ul.innerHTML = nights.slice().reverse().map((id) => `<li><button data-id="${escape(id)}"><span class="id">${escape(id)}</span>The house just before exorcism #${escape(id.split('-')[1])}</button></li>`).join('')
    || '<li class="hint">No exorcisms yet, so no past nights. The first one will be saved here.</li>';
  ul.querySelectorAll('button[data-id]').forEach((b) => b.onclick = () => visit(b.dataset.id));
  const clean = checkpoints.find((c) => c.comment === 'the house before the haunting');
  $('checkpoints').textContent = checkpoints.length
    ? `This Sprite holds ${checkpoints.length} disk checkpoints. An exorcism restores ${clean ? clean.id : 'the clean one'}, “the house before the haunting”.`
    : '';
}

function visit(id) {
  at = id;
  document.body.classList.add('past');
  $('pastbar').hidden = false;
  $('past-label').textContent = `You are walking through ${id}: the house just before exorcism #${id.split('-')[1]}, read back from the attic on GitHub. Read-only.`;
  window.scrollTo({ top: 0, behavior: 'smooth' });
  refresh();
}
$('back-to-now').onclick = () => { at = null; document.body.classList.remove('past'); $('pastbar').hidden = true; refresh(); };

$('note-form').onsubmit = async (ev) => {
  ev.preventDefault();
  const res = await fetch('/api/note', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ room: $('note-room').value, name: $('note-name').value, text: $('note-text').value }) });
  const out = await res.json();
  $('note-msg').textContent = res.ok ? `Pinned in the room as ${out.file}. Wren will find it.` : out.error;
  if (res.ok) $('note-text').value = '';
  refresh();
};

// Ask in the page (a native confirm() would freeze the house behind it).
$('exorcise').onclick = () => { $('exo-confirm').showModal(); };
$('exo-confirm').addEventListener('close', () => { if ($('exo-confirm').returnValue === 'yes') exorcise(); });

async function exorcise() {
  $('exorcise').disabled = true;
  // Show the room going dark at once: Wren first commits this night to the attic.
  rewinding = { from: bootedAt, start: Date.now() };
  $('lights').hidden = false; $('lights').classList.remove('back');
  $('lights-wren').src = '/art/wren/write.webp';
  $('lights-big').textContent = 'Reading the rite…';
  $('lights-msg').textContent = 'Wren is carrying tonight up to the attic on GitHub before the lights go.';
  $('lights-time').textContent = '';
  let out;
  try {
    const res = await fetch('/api/exorcise', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: $('note-name').value }) });
    out = await res.json();
    if (!res.ok) throw new Error(out.error);
  } catch (e) {
    $('lights').hidden = true; rewinding = null;
    $('exo-msg').textContent = e.message; $('exorcise').disabled = false; return;
  }
  rewinding.start = Date.now();
  $('lights-wren').src = '/art/wren/rest.webp';
  $('lights-big').textContent = 'Lights out.';
  $('lights-msg').textContent = `The computer is restoring checkpoint ${out.checkpoint}: “the house before the haunting”.`;
  const timer = setInterval(async () => {
    $('lights-time').textContent = `${((Date.now() - rewinding.start) / 1000).toFixed(1)} s`;
    try {
      const h = await (await fetch('/api/health', { cache: 'no-store' })).json();
      if (h.bootedAt && h.bootedAt !== rewinding.from) {
        clearInterval(timer);
        $('lights').classList.add('back');
        $('lights-wren').src = '/art/wren/smug.webp';
        $('lights-big').textContent = 'Something is still here.';
        $('lights-msg').textContent = `The disk was rewound and the computer restarted in ${((Date.now() - rewinding.start) / 1000).toFixed(1)} s. Every note is gone. Wren is not.`;
        setTimeout(() => { $('lights').hidden = true; rewinding = null; lastSeen = new Map(); $('exorcise').disabled = false; refresh(); loadNights(); }, 3200);
      }
    } catch {}
  }, 500);
}

$('open-diary').onclick = async () => {
  const { where, link, diary } = await (await fetch('/api/diary')).json();
  if (link) { $('diary-link').href = `${link}/commits/main`; $('diary-link').hidden = false; }
  $('diary-where').textContent = `Stored in ${where}. An exorcism cannot reach it.`;
  $('diary-text').innerHTML = (diary || 'The diary is empty.').split('\n').filter((l) => l.trim() && !l.startsWith('#') && !/^Kept in the attic/.test(l))
    .reverse().map((l) => `<p>${escape(l.replace(/^- /, '')).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')}</p>`).join('');
  $('diary-dialog').showModal();
};

let resizeT;
window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(refresh, 120); });
refresh(); loadNights();
setInterval(refresh, 3000);
