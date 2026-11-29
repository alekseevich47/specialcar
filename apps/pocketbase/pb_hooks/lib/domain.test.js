"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const nodeCrypto = require("node:crypto");

const { sha256Hex, hmacSha256, utf8Bytes, toHex } = require("./crypto");
const { validateInitData, consumeReplay } = require("./initdata");
const { moderateText, detectImage, hasPhone } = require("./moderation");
const { evaluatePublish, serviceVisible } = require("./quota");
const { evaluateContact, contactLink } = require("./contact");
const { evaluateDealCreate, evaluateDealDecision } = require("./deals");
const { evaluateReview, weightedRating, bonusAmount } = require("./reviews");
const { findRingMembers } = require("./rings");
const { contentHash, validateListingInput, listingModeration, decodeCursor, encodeCursor } = require("./listing");
const { evaluatePaymentEvent, subscriptionRange } = require("./payments");
const { createLimiter } = require("./ratelimit");
const { phoneHash, anonymizeUser } = require("./account");
const { CUSTOMER_WINDOW_MS, TRIAL_MS } = require("./constants");

const DAY = 24 * 60 * 60 * 1000;

function signInitData(token, fields) {
  const keys = Object.keys(fields).sort();
  const launch = keys.map((k) => k + "=" + fields[k]).join("\n");
  const secret = nodeCrypto.createHmac("sha256", "WebAppData").update(token).digest();
  const hash = nodeCrypto.createHmac("sha256", secret).update(launch).digest("hex");
  const parts = keys.map((k) => k + "=" + encodeURIComponent(fields[k]));
  parts.push("hash=" + hash);
  return parts.join("&");
}

test("sha256 matches node", () => {
  assert.equal(sha256Hex("СпецТехника"), nodeCrypto.createHash("sha256").update("СпецТехника").digest("hex"));
  const msg = utf8Bytes("WebAppData");
  const key = utf8Bytes("123:token");
  assert.equal(toHex(hmacSha256(key, msg)), nodeCrypto.createHmac("sha256", key).update(msg).digest("hex"));
});

test("initData accepts a fresh telegram or max payload and rejects tampering, expiry and replay", () => {
  const token = "123456:telegram-bot-token";
  const now = 1_800_000_000;
  const user = JSON.stringify({ id: 42, first_name: "Иван", username: "ivan_petrov", language_code: "ru" });
  const raw = signInitData(token, { auth_date: String(now - 10), query_id: "q1", user });
  const ok = validateInitData(raw, token, now);
  assert.equal(ok.ok, true);
  assert.equal(ok.externalId, "42");
  assert.equal(ok.username, "ivan_petrov");
  assert.equal(ok.name, "Иван");

  const tampered = raw.replace("ivan_petrov", "hacker");
  assert.equal(validateInitData(tampered, token, now).code, "bad_signature");
  assert.equal(validateInitData(raw, "other-token-value", now).code, "bad_signature");

  const stale = signInitData(token, { auth_date: String(now - 3601), query_id: "q2", user });
  assert.equal(validateInitData(stale, token, now).code, "auth_date_expired");

  const dup = raw + "&user=" + encodeURIComponent(user);
  assert.equal(validateInitData(dup, token, now).code, "duplicate_field");

  const store = new Map();
  assert.equal(consumeReplay(store, ok.replayKey, now * 1000, 3600_000), true);
  assert.equal(consumeReplay(store, ok.replayKey, now * 1000 + 10, 3600_000), false);
});

test("moderation rejects phones, spaced phones, number-words, links and mentions", () => {
  assert.equal(moderateText("Нужен экскаватор в Казани").ok, true);
  assert.equal(moderateText("Звоните 8 999 123-45-67").ok, false);
  assert.equal(hasPhone("восемь девять девять девять один два три четыре пять шесть"), true);
  assert.equal(moderateText("пишите @ivan_petrov").reasons.includes("link_or_mention"), true);
  assert.equal(moderateText("сайт example.ru").ok, false);
  assert.equal(moderateText("t . me / spec").ok, false);
  const stopped = moderateText("обычная работа", ["казино"]);
  assert.equal(stopped.ok, true);
  assert.deepEqual(moderateText("это казино", ["казино"]).stopWords, ["казино"]);
});

test("image signatures", () => {
  assert.equal(detectImage(Uint8Array.from([0xff, 0xd8, 0xff, 0x00, 0, 0, 0, 0, 0, 0, 0, 0])).mime, "image/jpeg");
  assert.equal(detectImage(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0])).mime, "image/png");
  const webp = Array.from("RIFF----WEBP", (c) => c.charCodeAt(0));
  assert.equal(detectImage(Uint8Array.from(webp)).mime, "image/webp");
  assert.equal(detectImage(Uint8Array.from([0x47, 0x49, 0x46, 0, 0, 0, 0, 0, 0, 0, 0, 0])).ok, false);
});

test("customer quota spends bonus slots before the rolling 30-day allowance", () => {
  const now = Date.UTC(2026, 10, 29);
  const base = { id: "u1", created: now - 10 * DAY, is_banned: false, bonus_slots: 0, last_customer_publish_at: "" };
  assert.equal(evaluatePublish({ kind: "order", now, user: base, lastCreateAt: 0 }).touchMonthly, true);
  const recent = Object.assign({}, base, { last_customer_publish_at: new Date(now - 2 * DAY).toISOString() });
  assert.equal(evaluatePublish({ kind: "order", now, user: recent, lastCreateAt: 0 }).code, "quota_exceeded");
  const withBonus = Object.assign({}, recent, { bonus_slots: 2 });
  const spent = evaluatePublish({ kind: "order", now, user: withBonus, lastCreateAt: 0 });
  assert.equal(spent.ok, true);
  assert.equal(spent.consumeBonus, 1);
  assert.equal(spent.touchMonthly, false);
  const old = Object.assign({}, base, { last_customer_publish_at: new Date(now - CUSTOMER_WINDOW_MS - 1000).toISOString() });
  assert.equal(evaluatePublish({ kind: "order", now, user: old, lastCreateAt: 0 }).ok, true);
  assert.equal(evaluatePublish({ kind: "order", now, user: base, lastCreateAt: now - 1000 }).code, "cooldown");
});

test("executor trial and subscription gate publishing and feed visibility", () => {
  const now = Date.now();
  const user = {
    id: "u2",
    created: new Date(now - 2 * DAY).toISOString(),
    trial_until: new Date(now + TRIAL_MS).toISOString(),
    subscription_until: "",
    bonus_slots: 0,
    is_banned: false,
  };
  assert.equal(evaluatePublish({ kind: "service", now, user, activeServiceCount: 9, lastCreateAt: 0 }).ok, true);
  assert.equal(evaluatePublish({ kind: "service", now, user, activeServiceCount: 10, lastCreateAt: 0 }).code, "active_limit");
  const expired = Object.assign({}, user, { trial_until: new Date(now - 1000).toISOString() });
  assert.equal(evaluatePublish({ kind: "service", now, user: expired, activeServiceCount: 0, lastCreateAt: 0 }).code, "subscription_required");
  assert.equal(serviceVisible(expired, now), false);
  const paying = Object.assign({}, expired, { subscription_until: new Date(now + DAY).toISOString() });
  assert.equal(serviceVisible(paying, now), true);
});

test("contact click is unique, skips the author, and caps the day", () => {
  const now = Date.now();
  const from = { id: "a", created: new Date(now - 2 * DAY).toISOString(), is_banned: false };
  const listing = { id: "l", author: "b", status: "active", feed_hidden: false };
  assert.equal(evaluateContact({ now, fromUser: from, listing, blocked: false, existing: false, contactsToday: 0 }).increment, true);
  assert.equal(evaluateContact({ now, fromUser: from, listing, blocked: false, existing: true, contactsToday: 0 }).increment, false);
  assert.equal(evaluateContact({ now, fromUser: { id: "b", created: from.created }, listing, existing: false, contactsToday: 0 }).code, "self_contact");
  const baby = { id: "c", created: new Date(now - 10 * 60 * 1000).toISOString() };
  assert.equal(evaluateContact({ now, fromUser: baby, listing, existing: false, contactsToday: 0 }).code, "account_too_new");
  assert.equal(evaluateContact({ now, fromUser: from, listing, existing: false, contactsToday: 30 }).code, "contact_limit");
  assert.deepEqual(contactLink("tg", { username: "ivan" }), { url: "https://t.me/ivan", fallback: false });
  assert.equal(contactLink("tg", { username: "" }).fallback, true);
  assert.equal(contactLink("max", { username: "ivan" }).url, "https://max.ru/ivan");
});

test("deal can be completed only with someone who pressed write", () => {
  const listing = { author: "owner", status: "active" };
  assert.equal(evaluateDealCreate({ listing, ownerId: "owner", counterpartyId: "cp", hasContact: true, existingOpen: false }).ok, true);
  assert.equal(evaluateDealCreate({ listing, ownerId: "owner", counterpartyId: "cp", hasContact: false, existingOpen: false }).code, "no_contact");
  assert.equal(evaluateDealCreate({ listing, ownerId: "other", counterpartyId: "cp", hasContact: true, existingOpen: false }).code, "forbidden");
  const deal = { owner: "owner", counterparty: "cp", status: "pending" };
  assert.equal(evaluateDealDecision({ deal, actorId: "cp" }, "confirm").listingStatus, "completed");
  assert.equal(evaluateDealDecision({ deal, actorId: "owner" }, "confirm").code, "forbidden");
  assert.equal(evaluateDealDecision({ deal, actorId: "cp" }, "decline").listingStatus, "active");
});

test("review bonuses, caps, pair cooldown and weighted rating", () => {
  const now = Date.now();
  const old = new Date(now - 40 * DAY).toISOString();
  const author = { id: "owner", created: old, is_verified: false, is_banned: false };
  const target = { id: "cp", created: old, is_verified: true };
  const deal = { status: "confirmed", owner: "owner", counterparty: "cp" };
  const base = {
    now, author, target, deal, listingKind: "order", rating: 5,
    text: "Работа выполнена аккуратно и в срок, технику вернули чистой.",
    photoCount: 0, existing: false, pairRecent: false, bonusesInWindow: 0, inRing: false, stopWords: [],
  };
  assert.equal(bonusAmount(base.text, 0), 1);
  const short = evaluateReview(base);
  assert.equal(short.ok, true);
  assert.equal(short.bonusNow, 0);
  assert.equal(short.bonusLater, 1);
  assert.equal(short.role, "as_customer");

  const longText = "Очень подробный отзыв о смене. ".repeat(8);
  const extended = evaluateReview(Object.assign({}, base, {
    author: Object.assign({}, author, { is_verified: true }),
    text: longText,
    photoCount: 1,
  }));
  assert.equal(extended.bonusNow, 2);
  assert.equal(evaluateReview(Object.assign({}, base, { bonusesInWindow: 4 })).bonusLater, 0);
  assert.equal(evaluateReview(Object.assign({}, base, { pairRecent: true })).code, "pair_cooldown");
  assert.equal(evaluateReview(Object.assign({}, base, { inRing: true })).status, "moderation");
  assert.equal(evaluateReview(Object.assign({}, base, { text: "коротко" })).code, "review_too_short");
  const young = Object.assign({}, author, { created: new Date(now - 2 * DAY).toISOString() });
  assert.equal(evaluateReview(Object.assign({}, base, { author: young })).code, "account_too_new");

  const rating = weightedRating([
    { status: "published", rating: 5, weight: 1 },
    { status: "published", rating: 3, weight: 0.6 },
    { status: "moderation", rating: 1, weight: 1 },
  ]);
  assert.equal(rating.count, 2);
  assert.equal(rating.avg, 4.3);
});

test("mutual review triangle is a ring, a single pair is not", () => {
  const pair = findRingMembers([["a", "b"], ["b", "a"]]);
  assert.deepEqual(pair, []);
  const ring = findRingMembers([
    ["a", "b"], ["b", "a"],
    ["b", "c"], ["c", "b"],
    ["c", "a"], ["a", "c"],
  ]).sort();
  assert.deepEqual(ring, ["a", "b", "c"]);
});

test("duplicate listing hash ignores case and extra spaces", () => {
  const a = contentHash("u", "excavators", "  Экскаватор  JCB ", "Смена\nв городе");
  const b = contentHash("u", "excavators", "экскаватор jcb", "смена в городе");
  assert.equal(a, b);
  const cats = ["excavators"];
  const bad = validateListingInput({
    kind: "order", category: "excavators", title: "", description: "x".repeat(20),
    city: "Казань", priceType: "fixed", price: -1, photoCount: 0,
  }, cats);
  assert.equal(bad.ok, false);
  const good = validateListingInput({
    kind: "service", category: "excavators", title: "JCB 3CX", description: "Исправный экскаватор-погрузчик",
    city: "Казань", priceType: "shift", price: 18000, photoCount: 2, radiusKm: 50,
  }, cats);
  assert.equal(good.ok, true);
  assert.equal(listingModeration(good, [], true).status, "moderation");
  assert.equal(listingModeration(Object.assign({}, good, { title: "звони 89991234567" }), [], false).ok, false);
  const cursor = encodeCursor("2026-11-29 12:00:00.000Z", "abcdefghijklmno");
  assert.equal(decodeCursor(cursor).id, "abcdefghijklmno");
});

test("payment webhook is idempotent and rejects a mismatched amount", () => {
  const now = Date.UTC(2026, 0, 15);
  const payment = { user: "u", provider: "yookassa", amount_minor: 49000, currency: "RUB", plan: "m1", status: "pending" };
  const event = { provider: "yookassa", userId: "u", amountMinor: 49000, currency: "RUB", status: "succeeded", now, currentUntil: 0 };
  const applied = evaluatePaymentEvent(payment, event);
  assert.equal(applied.next, "succeeded");
  const again = evaluatePaymentEvent(Object.assign({}, payment, { status: "succeeded" }), event);
  assert.equal(again.duplicate, true);
  assert.equal(evaluatePaymentEvent(payment, Object.assign({}, event, { amountMinor: 100 })).code, "amount");
  const range = subscriptionRange(now + DAY, now, "m3");
  assert.ok(range.to > range.from);
});

test("rate limit and phone hash", () => {
  let now = 0;
  const limiter = createLimiter(() => now);
  assert.equal(limiter.hit("u", 2, 1000).ok, true);
  now = 10;
  assert.equal(limiter.hit("u", 2, 1000).ok, true);
  now = 20;
  assert.equal(limiter.hit("u", 2, 1000).ok, false);
  now = 2000;
  assert.equal(limiter.hit("u", 2, 1000).ok, true);
  assert.equal(phoneHash("+7 (999) 111-22-33", "salt"), phoneHash("89991112233", "salt"));
  assert.equal(phoneHash("+7 (999) 111-22-33", "salt") === phoneHash("89991112233", "other"), false);
  const anon = anonymizeUser({ phone_hash: "abc" }, "2026-11-29T00:00:00Z");
  assert.equal(anon.name, "");
  assert.equal(anon.phone_hash, "abc");
  assert.equal(anon.deleted_at, "2026-11-29T00:00:00Z");
});
