/** Aggregates safe query type, stage, count and duration; never records SQL or parameters. */
export function createQueryProfiler() {
  let stage = 'outside-transaction', stageStarted = performance.now();
  const entries = new Map(), stages = new Map();
  return {
    setStage(value) { const now = performance.now(); stages.set(stage, (stages.get(stage) ?? 0) + now - stageStarted); stage = /^[a-z0-9:-]{1,100}$/u.test(value) ? value : 'unknown'; stageStarted = now; },
    query(event) {
      const operation = /^\s*(SELECT|INSERT|UPDATE|DELETE|WITH|BEGIN|COMMIT|ROLLBACK|SET)\b/iu.exec(event.query)?.[1]?.toUpperCase() ?? 'OTHER';
      const key = `${stage}|${operation}`, entry = entries.get(key) ?? { stage, operation, count: 0, durationMs: 0, maxMs: 0 };
      const duration = Number.isFinite(event.duration) && event.duration >= 0 ? event.duration : 0;
      entry.count++; entry.durationMs += duration; entry.maxMs = Math.max(entry.maxMs, duration); entries.set(key, entry);
    },
    snapshot() { return [...entries.values()].map((entry) => ({ ...entry })); },
    stageDurations() { const result = new Map(stages); result.set(stage, (result.get(stage) ?? 0) + performance.now() - stageStarted); return [...result].map(([name, elapsedMs]) => ({ stage: name, elapsedMs: Math.round(elapsedMs) })); },
  };
}
