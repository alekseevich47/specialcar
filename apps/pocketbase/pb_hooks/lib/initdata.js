"use strict";

const { utf8Bytes, hmacSha256, toHex, timingSafeEqual, sha256Hex } = require("./crypto");
const { AUTH_MAX_AGE_SEC } = require("./constants");

/**
 * Telegram and MAX use the same two-step HMAC:
 * secret = HMAC_SHA256(key="WebAppData", msg=botToken)
 * hash = hex(HMAC_SHA256(key=secret, msg=sorted key=value joined by \n))
 * Each key must appear exactly once. Values are URL-decoded once.
 */
function parseInitPairs(raw) {
  if (typeof raw !== "string" || raw.length < 16 || raw.length > 8192) {
    return { ok: false, code: "invalid_init_data" };
  }
  const parts = raw.split("&");
  const map = Object.create(null);
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const eq = part.indexOf("=");
    if (eq <= 0) return { ok: false, code: "invalid_init_data" };
    const key = part.slice(0, eq);
    if (!/^[A-Za-z0-9_]+$/.test(key)) return { ok: false, code: "invalid_init_data" };
    if (Object.prototype.hasOwnProperty.call(map, key)) {
      return { ok: false, code: "duplicate_field" };
    }
    let value = part.slice(eq + 1).replace(/\+/g, "%20");
    try {
      value = decodeURIComponent(value);
    } catch (err) {
      return { ok: false, code: "invalid_init_data" };
    }
    map[key] = value;
  }
  if (!Object.prototype.hasOwnProperty.call(map, "hash")) {
    return { ok: false, code: "invalid_init_data" };
  }
  return { ok: true, map };
}

function launchParams(map) {
  const keys = Object.keys(map).filter((k) => k !== "hash").sort();
  return keys.map((k) => k + "=" + map[k]).join("\n");
}

function validateInitData(raw, botToken, nowSec, maxAgeSec) {
  if (typeof botToken !== "string" || botToken.length < 8) {
    return { ok: false, code: "server_misconfigured" };
  }
  const parsed = parseInitPairs(raw);
  if (!parsed.ok) return parsed;
  const map = parsed.map;
  const authDate = Number(map.auth_date);
  if (!Number.isFinite(authDate) || authDate <= 0) {
    return { ok: false, code: "invalid_auth_date" };
  }
  const age = nowSec - authDate;
  const windowSec = maxAgeSec == null ? AUTH_MAX_AGE_SEC : maxAgeSec;
  if (age > windowSec || age < -60) {
    return { ok: false, code: "auth_date_expired" };
  }
  const secret = hmacSha256(utf8Bytes("WebAppData"), utf8Bytes(botToken));
  const expected = toHex(hmacSha256(secret, utf8Bytes(launchParams(map))));
  const received = String(map.hash).toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(received) || !timingSafeEqual(expected, received)) {
    return { ok: false, code: "bad_signature" };
  }
  let user = null;
  if (map.user) {
    try {
      user = JSON.parse(map.user);
    } catch (err) {
      return { ok: false, code: "invalid_user" };
    }
  }
  const externalId = user && (user.id != null ? user.id : user.user_id);
  if (externalId == null || String(externalId).length === 0) {
    return { ok: false, code: "invalid_user" };
  }
  return {
    ok: true,
    externalId: String(externalId),
    username: user.username ? String(user.username).replace(/^@/, "") : "",
    name: [user.first_name, user.last_name].filter(Boolean).join(" ").trim() || user.name || "",
    language: user.language_code || "",
    photoUrl: user.photo_url || "",
    authDate,
    replayKey: sha256Hex(raw),
  };
}

function consumeReplay(store, key, nowMs, ttlMs) {
  const until = store.get(key) || 0;
  if (until > nowMs) return false;
  store.set(key, nowMs + ttlMs);
  return true;
}

module.exports = { parseInitPairs, launchParams, validateInitData, consumeReplay };
