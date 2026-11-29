// Real Sprite checkpoints, driven from inside the Sprite with `sprite-env`.
// The exorcism is `sprite-env checkpoints restore <clean>`: the whole disk rewinds
// and the Sprite restarts. Past nights are not read from here (this Sprite does not
// mount old checkpoints); the ghost copies each night to the attic instead.
import { execFile } from 'node:child_process';

export const CLEAN_COMMENT = 'the house before the haunting';

function run(args, timeout = 60000) {
  return new Promise((resolve, reject) => {
    execFile('sprite-env', args, { timeout, maxBuffer: 4 << 20 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(`sprite-env ${args.join(' ')}: ${stderr || err.message}`));
      resolve(stdout);
    });
  });
}

function parse(out) {
  const t = out.trim();
  try { return JSON.parse(t); } catch {}
  // NDJSON or table output: keep lines that parse
  return t.split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

export async function listCheckpoints() {
  const out = parse(await run(['checkpoints', 'list']));
  const arr = Array.isArray(out) ? out : out.checkpoints || out.items || [];
  return arr.filter((c) => c.id !== 'Current').map((c) => ({ id: c.id || c.version || c.name, comment: c.comment || '', created: c.create_time || c.created_at || c.created || '' }));
}

export async function cleanCheckpoint() {
  const all = await listCheckpoints();
  const hit = all.find((c) => c.comment === CLEAN_COMMENT);
  if (!hit) throw new Error(`no checkpoint with comment "${CLEAN_COMMENT}" (run scripts/seed.sh)`);
  return hit.id;
}

export async function createCheckpoint(comment) {
  return run(['checkpoints', 'create', '--comment', comment], 120000);
}

// Fire and forget: the restore restarts the Sprite, so this process dies with it.
export async function restore(id) {
  return run(['checkpoints', 'restore', id], 120000);
}
