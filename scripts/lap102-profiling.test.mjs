import assert from 'node:assert/strict';
import test from 'node:test';
import { createQueryProfiler } from './lap102-profiling.mjs';

test('query profiling retains only bounded operation, stage, counts and duration', () => {
  const profiler = createQueryProfiler();
  profiler.setStage('existing-product:2');
  profiler.query({ query: 'SELECT private_customer_value FROM secret_table', duration: 12 });
  profiler.query({ query: 'SELECT another_value', duration: 3 });
  assert.deepEqual(profiler.snapshot(), [{ stage: 'existing-product:2', operation: 'SELECT', count: 2, durationMs: 15, maxMs: 12 }]);
  assert.equal(JSON.stringify(profiler.snapshot()).includes('private'), false);
});
