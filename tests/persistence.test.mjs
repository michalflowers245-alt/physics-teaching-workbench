import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

test('concurrent writes all succeed with an intact disk snapshot and previous backup', async () => {
  const testDirectory = await mkdtemp(join(tmpdir(), 'physics-save-test-'));
  const child = spawn(process.execPath, [fileURLToPath(new URL('../local-server.mjs', import.meta.url))], {
    cwd: testDirectory, env: { ...process.env, PORT: '4186' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    await Promise.race([once(child.stdout, 'data'), once(child, 'exit').then(() => { throw new Error('Test server failed to start'); })]);
    const post = state => fetch('http://127.0.0.1:4186/api/panel-state', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ state }),
    });
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => post({ active: 'scores', testIndex: i, payload: '测试'.repeat(10000) })));
    assert.ok(results.every(r => r.status === 200));
    const final = await post({ active: 'scores', testIndex: 100, ai: { key: 'synthetic-test-key' } });
    assert.equal(final.status, 200);
    const disk = JSON.parse(await readFile(join(testDirectory, 'data/panel-state.json'), 'utf8'));
    const previous = JSON.parse(await readFile(join(testDirectory, 'data/panel-state.previous.json'), 'utf8'));
    assert.equal(disk.state.testIndex, 100);
    assert.equal(disk.state.ai.key, '');
    assert.ok(previous.state.testIndex >= 0 && previous.state.testIndex < 20);
  } finally {
    child.kill('SIGTERM'); await once(child, 'exit');
    await rm(testDirectory, { recursive: true });
  }
});
