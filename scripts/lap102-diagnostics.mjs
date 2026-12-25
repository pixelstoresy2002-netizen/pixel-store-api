/** Extract only machine-readable error identifiers; never include messages or values. */
export function sanitizedFailure(error, stage, operation = 'unknown') {
  const prismaCodes = new Set(), sqlstates = new Set(), fields = new Set(), categories = new Set();
  const seen = new Set();
  const visit = (value, depth = 0) => {
    if (!value || typeof value !== 'object' || seen.has(value) || depth > 8) return;
    seen.add(value);
    const message = typeof value.message === 'string' ? value.message : '';
    if (/transaction.*(?:expired|already closed)|(?:expired|already closed).*transaction/iu.test(message)) categories.add('transaction-expired');
    if (/transaction.*not found/iu.test(message)) categories.add('transaction-not-found');
    if (/timeout|timed out/iu.test(message)) categories.add('timeout');
    if (/deadlock detected/iu.test(message)) categories.add('deadlock');
    for (const key of ['code', 'originalCode', 'sqlState', 'sqlstate']) {
      const code = value[key];
      if (typeof code !== 'string') continue;
      if (/^P\d{4}$/u.test(code)) prismaCodes.add(code);
      else if (/^[0-9A-Z]{5}$/u.test(code) && /\d/u.test(code)) sqlstates.add(code);
    }
    const candidate = value.constraint;
    if (candidate && typeof candidate === 'object' && Array.isArray(candidate.fields)) {
      for (const field of candidate.fields) if (typeof field === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,63}$/u.test(field)) fields.add(field);
    }
    for (const key of ['cause', 'meta', 'driverAdapterError', 'originalError', 'error']) visit(value[key], depth + 1);
  };
  visit(error);
  const mismatch = typeof error?.lap102Mismatch === 'string' && /^[a-zA-Z0-9,:-]{1,200}$/u.test(error.lap102Mismatch) ? error.lap102Mismatch : null;
  return { phase: 'content-transaction-failed', stage: /^[a-z0-9:-]{1,100}$/u.test(stage) ? stage : 'unknown', operation: /^[a-zA-Z0-9_:]{1,100}$/u.test(operation) ? operation : 'unknown', mismatch, prismaCodes: [...prismaCodes], sqlstates: [...sqlstates], constraintFields: [...fields], categories: [...categories] };
}

/** Observe delegate/method names only; query arguments and values are never recorded. */
export function traceTransaction(tx, observe) {
  const delegates = new Set(['product', 'productVariant', 'productImage', 'productAttribute', 'attributeDefinition', 'attributeValue', 'managedMedia', 'category', 'brand', 'offer', 'homepageBanner', 'siteSettings', 'useCaseTag', 'laptopSpecs']);
  return new Proxy(tx, { get(target, key, receiver) {
    const value = Reflect.get(target, key, receiver);
    if (typeof key !== 'string' || !delegates.has(key) || !value || typeof value !== 'object') return value;
    return new Proxy(value, { get(delegate, method, inner) {
      const fn = Reflect.get(delegate, method, inner);
      if (typeof method !== 'string' || typeof fn !== 'function' || !/^[A-Za-z][A-Za-z0-9]{0,63}$/u.test(method)) return fn;
      return (...args) => { observe(`${key}:${method}`); return Reflect.apply(fn, delegate, args); };
    } });
  } });
}
