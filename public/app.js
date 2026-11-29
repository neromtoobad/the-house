// The page only draws what /api/house reads off the real disk.
const $ = (id) => document.getElementById(id);
const AREAS = {
  'upstairs/nursery': 'nursery', 'upstairs/bedroom': 'bedroom',
  parlour: 'parlour', foyer: 'foyer', 'dining-room': 'dining',
  library: 'library', kitchen: 'kitchen', cellar: 'cellar',
};
const FLOORS = [['floor2', 'Upstairs'], ['floor1', 'Ground floor'], ['floor0', 'Below']];

let at = null;            // null = tonight; else checkpoint id
let lastSeen = new Map(); // path -> mtime, to make changed objects shiver
let bootedAt = null;
let rewinding = null;

const label = (room) => room.split('/').pop().replace(/-/g, ' ');
const pretty = (name) => name.replace(/\.txt$/, '').replace(/-/g, ' ');
const ago = (t) => {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return new Date(t).toLocaleString();
};

function drawPlan(data) {
  const plan = $('plan');
  plan.innerHTML = '';
  for (const [area, text] of FLOORS) {
    const d = document.createElement('div');
    d.className = 'floor-label'; d.style.gridArea = area; d.textContent = text;
    plan.append(d);
  }
  const extras = [];
  for (const r of data.rooms) {
    const el = document.createElement('div');
    el.className = 'room';
    el.dataset.room = r.room;
    if (AREAS[r.room]) el.style.gridArea = AREAS[r.room]; else extras.push(el);
    if (!at && data.ghost?.room === r.room) el.classList.add('here');
    el.innerHTML = `<h3>${label(r.room)} <small>~/house/${r.room}/</small></h3><div class="objects"></div>`;
    const box = el.querySelector('.objects');
    for (const o of r.objects) {
      const b = document.createElement('button');
      const p = `${r.room}/${o.name}`;
      b.className = 'obj';
      if (o.name.startsWith('note-from-')) b.classList.add('note', 'visitor');
      else if (/— Wren\s*$/.test(o.text)) b.classList.add('note');
      const prev = lastSeen.get(p);
      if (!at && prev !== undefined && prev !== o.mtime) b.classList.add('fresh');
      if (!at && prev === undefined && lastSeen.size) b.classList.add('fresh');
      b.textContent = b.classList.contains('note') ? o.text.split('\n')[0].slice(0, 48) + (o.text.length > 48 ? '…' : '') : pretty(o.name);
      b.title = `~/house/${p}`;
      b.onclick = () => { $('obj-path').textContent = `~/house/${p}  ·  ${o.bytes} bytes`; $('obj-text').textContent = o.text; $('obj-dialog').showModal(); };
      box.append(b);
    }
    plan.append(el);
  }
  if (extras.length) { const wrap = document.createElement('div'); wrap.style.gridArea = 'extra'; wrap.style.display = 'grid'; wrap.style.gridTemplateColumns = 'repeat(auto-fill,minmax(200px,1fr))'; extras.forEach((e) => wrap.append(e)); plan.append(wrap); }
  if (!at) { lastSeen = new Map(data.rooms.flatMap((r) => r.objects.map((o) => [`${r.room}/${o.name}`, o.mtime]))); }

  // room picker for notes
  const sel = $('note-room');
  const keep = sel.value;
  sel.innerHTML = data.rooms.map((r) => `<option value="${r.room}">${label(r.room)}</option>`).join('');
  if (keep) sel.value = keep;
  placeGhost(data.ghost?.room);
}

function placeGhost(room) {
  const g = $('ghost');
  const el = document.querySelector(`.room[data-room="${CSS.escape(room || '')}"]`);
  if (!el) return;
  const wrap = document.querySelector('.plan-wrap').getBoundingClientRect();
  const r = el.getBoundingClientRect();
  g.style.left = `${r.left - wrap.left + r.width - 66}px`;
  g.style.top = `${r.top - wrap.top + 30}px`;
}

function drawFeed(events) {
  $('feed').innerHTML = events.slice().reverse().map((e) => `
    <li class="k-${e.kind}">
      <span class="when">${ago(e.t)}${e.model ? ` · ${e.model}` : ''}</span><br>
      ${e.thought ? `<span class="thought">“${escape(e.thought)}”</span>` : ''}
      ${escape(e.text)}
      ${e.proof ? `<code class="proof">$ ${escape(e.proof)}</code>` : ''}
    </li>`).join('') || '<li class="hint">Nothing yet. The ghost moves while someone is in the house.</li>';
}

function drawStats(g) {
  $('s-where').textContent = g ? `${g.name}, in the ${label(g.room)}` : '–';
  $('s-exo').textContent = g?.attic ? g.attic.exorcisms : '–';
  $('s-wakes').textContent = g?.attic ? g.attic.wakes : '–';
  $('s-attic').textContent = g?.attic ? (g.attic.hidden.length ? g.attic.hidden.map(pretty).join(', ') : 'nothing yet') : '–';
}

const escape = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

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
  const walk = nights.slice().reverse().map((id) => `<li><button data-id="${escape(id)}"><span class="id">${escape(id)}</span>the house as it was just before exorcism #${escape(id.split('-')[1])}</button></li>`).join('');
  ul.innerHTML = walk || '<li class="hint">No exorcisms yet, so no past nights. The first one will be saved here.</li>';
  ul.querySelectorAll('button[data-id]').forEach((b) => b.onclick = () => visit(b.dataset.id, b.textContent));
  $('checkpoints').textContent = checkpoints.length
    ? `Sprite checkpoints on this machine: ${checkpoints.map((c) => `${c.id} (${c.comment || 'automatic'})`).join(', ')}.`
    : '';
}

function visit(id, text) {
  at = id;
  document.body.classList.add('past');
  $('pastbar').hidden = false;
  $('past-label').textContent = `You are walking through ${id}: ${text.replace(id, '').trim()}. Read back from the attic on GitHub. Read-only.`;
  refresh();
}
$('back-to-now').onclick = () => { at = null; document.body.classList.remove('past'); $('pastbar').hidden = true; refresh(); };

$('note-form').onsubmit = async (ev) => {
  ev.preventDefault();
  const res = await fetch('/api/note', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ room: $('note-room').value, name: $('note-name').value, text: $('note-text').value }) });
  const out = await res.json();
  $('note-msg').textContent = res.ok ? `Left it as ${out.file}. The ghost will find it.` : out.error;
  if (res.ok) $('note-text').value = '';
  refresh();
};

$('exorcise').onclick = async () => {
  if (!confirm('Exorcise the house? This rewinds the whole disk of this computer to before the haunting, and restarts it.')) return;
  $('exorcise').disabled = true;
  const res = await fetch('/api/exorcise', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: $('note-name').value }) });
  const out = await res.json();
  if (!res.ok) { $('exo-msg').textContent = out.error; $('exorcise').disabled = false; return; }
  rewinding = { from: bootedAt, start: Date.now() };
  $('lights').hidden = false;
  $('lights-msg').textContent = `The computer is restoring checkpoint ${out.checkpoint}: “the house before the haunting”.`;
  const timer = setInterval(async () => {
    $('lights-time').textContent = `${((Date.now() - rewinding.start) / 1000).toFixed(1)} s`;
    try {
      const h = await (await fetch('/api/health', { cache: 'no-store' })).json();
      if (h.bootedAt && h.bootedAt !== rewinding.from) {
        clearInterval(timer);
        $('lights-msg').textContent = `The disk was rewound and the computer restarted in ${((Date.now() - rewinding.start) / 1000).toFixed(1)} s. Something is still here.`;
        setTimeout(() => { $('lights').hidden = true; rewinding = null; lastSeen = new Map(); $('exorcise').disabled = false; refresh(); loadNights(); }, 2200);
      }
    } catch {}
  }, 500);
};

$('open-diary').onclick = async () => {
  const { where, link, diary } = await (await fetch('/api/diary')).json();
  if (link) { $('diary-link').href = `${link}/commits/main`; $('diary-link').hidden = false; }
  $('diary-where').textContent = `Stored in ${where}. An exorcism cannot reach it.`;
  $('diary-text').innerHTML = (diary || 'The diary is empty.').split('\n').filter((l) => l.trim() && !l.startsWith('#')).map((l) => `<p>${escape(l.replace(/^- /, '')).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')}</p>`).join('');
  $('diary-dialog').showModal();
};

window.addEventListener('resize', () => refresh());
refresh(); loadNights();
setInterval(refresh, 3000);
