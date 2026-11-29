import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

// No network mind in tests: the gateway points nowhere, so the ghost uses its plain words.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ghost-'));
process.env.HOUSE_DIR = path.join(dir, 'house');
process.env.ATTIC_DIR = path.join(dir, 'attic');
process.env.SPRITES_GATEWAY = 'http://127.0.0.1:9';
execFileSync('bash', ['scripts/build-house.sh', process.env.HOUSE_DIR]);
fs.mkdirSync(process.env.ATTIC_DIR, { recursive: true });
// What the server writes to the attic right before it rewinds the disk:
fs.writeFileSync(path.join(process.env.ATTIC_DIR, 'attic.json'), JSON.stringify({
  exorcisms: 1, wakes: 4, hidden: [{ name: 'music-box.txt', room: 'upstairs/nursery' }],
  pending: { checkpoint: 'v3', by: 'tester', at: new Date().toISOString() },
}));

const ghost = await import('../lib/ghost.js');

test('waking after an exorcism counts it and leaves a true note', async () => {
  await ghost.wake();
  const attic = JSON.parse(fs.readFileSync(path.join(process.env.ATTIC_DIR, 'attic.json'), 'utf8'));
  assert.equal(attic.exorcisms, 2);
  assert.equal(attic.pending, null);
  assert.equal(attic.wakes, 5);
  const note = fs.readFileSync(path.join(process.env.HOUSE_DIR, 'foyer/you-did-it-again-2.txt'), 'utf8');
  assert.match(note, /2nd time/);
  const diary = fs.readFileSync(path.join(process.env.ATTIC_DIR, 'diary.md'), 'utf8');
  assert.match(diary, /Exorcism #2 by tester/);
  assert.match(diary, /music-box\.txt/);
  const s = ghost.state();
  assert.equal(s.attic.exorcisms, 2);
  assert.ok(s.events.some((e) => e.kind === 'return'));
});

test('starting an exorcism copies the whole house up to the attic as a past night', async () => {
  const attic = await import('../lib/attic.js');
  fs.writeFileSync(path.join(process.env.HOUSE_DIR, 'kitchen/note-from-tester-zz.txt'), 'hello');
  await ghost.markExorcism('v3', 'tester');
  assert.deepEqual(await attic.listNights(), ['night-3']);
  const night = await attic.readNight('night-3');
  assert.equal(night.by, 'tester');
  assert.equal(night.rewoundTo, 'v3');
  const kitchen = night.rooms.find((r) => r.room === 'kitchen');
  assert.ok(kitchen.objects.some((o) => o.name === 'note-from-tester-zz.txt' && o.text === 'hello'));
  await assert.rejects(attic.readNight('../attic'), /bad night id/);
  await ghost.clearExorcism();
});
