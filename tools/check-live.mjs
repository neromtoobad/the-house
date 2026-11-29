// Checks the README's claims against the live Sprite and prints PASS/FAIL for each.
// Read-only: it never leaves a note or exorcises. `--save` writes the run to evidence/.
//   node tools/check-live.mjs [base-url] [--save]
import fs from 'node:fs';

const BASE = process.argv.find((a) => a.startsWith('http')) || 'https://the-house-b2ero.sprites.app';
const results = [];
const get = async (p) => {
  const res = await fetch(BASE + p, { signal: AbortSignal.timeout(60000) });
  const type = res.headers.get('content-type') || '';
  return { status: res.status, body: type.includes('json') ? await res.json() : await res.text() };
};
const check = (claim, ok, detail) => { results.push({ claim, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${claim}${detail ? `  (${detail})` : ''}`); };

const house = (await get('/api/house')).body;
const objects = house.rooms.reduce((n, r) => n + r.objects.length, 0);
check('The floor plan is read from real folders and files', house.rooms.length >= 8 && objects > 0, `${house.rooms.length} rooms, ${objects} objects`);

const disk = (await get('/api/disk')).body;
check('/api/disk lists the same files as plain paths', disk.split('\n').filter((l) => l.includes('.txt')).length === objects, `${objects} files`);

// Watch the ghost for up to 75 s (visiting keeps it awake).
let acted = null;
for (let i = 0; i < 25 && !acted; i++) {
  const ev = (await get('/api/house')).body.ghost.events;
  acted = ev.slice().reverse().find((e) => e.model && e.proof);
  if (!acted) await new Promise((r) => setTimeout(r, 3000));
}
check('The ghost acts through a model reached via a Sprites connector', acted, acted && `${acted.model}: ${acted.proof}`);

const nights = (await get('/api/nights')).body;
const clean = nights.checkpoints.find((c) => c.comment === 'the house before the haunting');
check('A real Sprite checkpoint named "the house before the haunting" exists', clean, clean && `${clean.id} at ${clean.created}`);

const diary = (await get('/api/diary')).body;
check('The diary lives in a GitHub repo via the Sprites GitHub connector', /GitHub repo .* Sprites GitHub connector/.test(diary.where), diary.where);
const exo = diary.diary.split('\n').filter((l) => /Exorcism #\d+/.test(l));
check('The diary records exorcisms the ghost survived', exo.length > 0, `${exo.length} entries, attic count ${house.ghost.attic.exorcisms}`);

const latest = nights.nights.at(-1);
if (latest) {
  const past = (await get(`/api/house?at=${latest}`)).body;
  check('A past night can be walked through, read back from the attic', past.rooms?.length >= 8, `${latest}, by ${past.night?.by || 'anonymous'}, rewound to ${past.night?.rewoundTo}`);
} else check('A past night can be walked through, read back from the attic', false, 'no exorcism yet');

const bad = await get('/api/house?at=../attic');
check('Bad night ids are refused', bad.status === 400, `HTTP ${bad.status}`);

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} pass`);
if (process.argv.includes('--save')) {
  const file = `evidence/live-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
  fs.mkdirSync('evidence', { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ base: BASE, at: new Date().toISOString(), results, checkpoints: nights.checkpoints, nights: nights.nights }, null, 2) + '\n');
  console.log(`saved ${file}`);
}
process.exit(failed ? 1 : 0);
