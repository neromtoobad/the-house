import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'house-'));
process.env.HOUSE_DIR = path.join(dir, 'house');
execFileSync('bash', ['scripts/build-house.sh', process.env.HOUSE_DIR]);
const house = await import('../lib/house.js');

test('rooms come from real folders', () => {
  const rooms = house.readHouse().map((r) => r.room);
  assert.ok(rooms.includes('kitchen'));
  assert.ok(rooms.includes('upstairs/nursery'));
});

test('moving an object really moves the file', () => {
  house.moveObject('kitchen/teacup.txt', 'cellar');
  assert.ok(fs.existsSync(path.join(process.env.HOUSE_DIR, 'cellar/teacup.txt')));
  assert.ok(!fs.existsSync(path.join(process.env.HOUSE_DIR, 'kitchen/teacup.txt')));
});

test('the ghost cannot leave the house', () => {
  assert.throws(() => house.moveObject('../../etc/passwd', 'cellar'), /outside the house/);
  assert.throws(() => house.writeObject('../', 'x', 'y'), /outside the house/);
  assert.throws(() => house.moveObject('cellar/jar-of-plums.txt', '/tmp'), /outside the house|no room/);
});

test('names are cleaned and must be short', () => {
  assert.equal(house.safeName('Hello There'), 'hello-there.txt');
  assert.throws(() => house.safeName('../evil'), /bad object name|refused/);
  assert.throws(() => house.safeName('x'.repeat(60)), /bad object name/);
});

test('cannot overwrite by moving onto an existing object', () => {
  house.writeObject('foyer', 'teacup', 'a second teacup');
  assert.throws(() => house.moveObject('cellar/teacup.txt', 'foyer'), /already has/);
});
