"use strict";

function createLimiter(nowFn) {
  const buckets = new Map();
  function hit(key, limit, windowMs, now) {
    const ts = now == null ? nowFn() : now;
    const prev = buckets.get(key) || [];
    const fresh = [];
    for (let i = 0; i < prev.length; i++) {
      if (ts - prev[i] < windowMs) fresh.push(prev[i]);
    }
    if (fresh.length >= limit) {
      buckets.set(key, fresh);
      return { ok: false, retryAfterMs: windowMs - (ts - fresh[0]) };
    }
    fresh.push(ts);
    buckets.set(key, fresh);
    return { ok: true, remaining: limit - fresh.length };
  }
  function reset() {
    buckets.clear();
  }
  return { hit, reset };
}

module.exports = { createLimiter };
