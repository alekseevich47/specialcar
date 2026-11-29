/// <reference path="../pb_data/types.d.ts" />

const constants = require(`${__hooks}/lib/constants.js`);
const { validateInitData, consumeReplay } = require(`${__hooks}/lib/initdata.js`);
const { sha256Hex, timingSafeEqual } = require(`${__hooks}/lib/crypto.js`);
const { evaluatePublish, serviceVisible, ms, isNewAccount } = require(`${__hooks}/lib/quota.js`);
const { evaluateContact, contactLink } = require(`${__hooks}/lib/contact.js`);
const { evaluateDealCreate, evaluateDealDecision } = require(`${__hooks}/lib/deals.js`);
const { evaluateReview, weightedRating, pairWindowStart, bonusWindowStart } = require(`${__hooks}/lib/reviews.js`);
const { findRingMembers } = require(`${__hooks}/lib/rings.js`);
const { contentHash, validateListingInput, listingModeration, significantChange, encodeCursor, decodeCursor } = require(`${__hooks}/lib/listing.js`);
const { evaluatePaymentEvent } = require(`${__hooks}/lib/payments.js`);
const { moderateText, detectImage } = require(`${__hooks}/lib/moderation.js`);
const { createLimiter } = require(`${__hooks}/lib/ratelimit.js`);
const { phoneHash, anonymizeUser } = require(`${__hooks}/lib/account.js`);
const { publicUser, meUser } = require(`${__hooks}/lib/dto.js`);
const { normalizeText, charLength } = require(`${__hooks}/lib/text.js`);

function unwrap(value) {
  if (value == null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    const items = [];
    for (let i = 0; i < value.length; i++) items.push(unwrap(value[i]));
    return items;
  }
  let json = "";
  try { json = JSON.stringify(value); } catch (err) { return value; }
  if (!json || json.charAt(0) === "{" || json.charAt(0) === "[") return value;
  try { return JSON.parse(json); } catch (err) { return value; }
}

function g(record, name) {
  return unwrap(record.get(name));
}

const limiter = createLimiter(() => Date.now());
const replayMemory = new Map();
const handlers = Object.create(null);
const routeList = [];

function route(httpMethod, path, handler) {
  const key = httpMethod + " " + path;
  handlers[key] = handler;
  routeList.push({ method: httpMethod, path: path, key: key });
}

function __stDispatch(key, e) {
  try {
    if (key === "cron:maintenance") return runMaintenance();
    if (key === "cron:reminders") return runReminders();
    if (key === "cron:rings") return runRings();
    if (key === "cron:backup") return runBackup();
    return handlers[key](e);
  } catch (err) {
    const message = err && err.message ? String(err.message).slice(0, 240) : "error";
    console.log(String(key) + " failed: " + message);
    if (e && e.json) return e.json(500, { error: { code: "internal" } });
  }
};

function fail(e, status, code, details) {
  const body = { error: { code: code } };
  if (details) body.error.details = details;
  return e.json(status, body);
}

function env(name) {
  return $os.getenv(name) || "";
}

function header(e, name) {
  const headers = e.requestInfo().headers || {};
  const want = name.toLowerCase();
  const keys = Object.keys(headers);
  for (let i = 0; i < keys.length; i++) {
    if (String(keys[i]).toLowerCase() === want) return String(headers[keys[i]] || "");
  }
  return "";
}

function clientHash(e) {
  return sha256Hex((env("IP_HASH_SALT") || "dev-ip-salt") + "|" + (e.realIP() || ""));
}

function guardLimit(e, key, limit, windowMs) {
  const hit = limiter.hit(key, limit, windowMs, Date.now());
  if (!hit.ok) return false;
  return true;
}

function userRecord(e) {
  const auth = e.auth;
  if (!auth) return null;
  let name = "";
  try { name = auth.collection().name; } catch (err) { return null; }
  if (name !== "users") return null;
  return auth;
}

function requireUser(e) {
  const user = userRecord(e);
  if (!user) return { error: [401, "auth_required"] };
  if (!guardLimit(e, "g:" + user.id, constants.GLOBAL_PER_MIN, 60 * 1000)) {
    return { error: [429, "rate_limited"] };
  }
  if (g(user, "is_banned") === true || g(user, "deleted_at")) return { error: [403, "banned"] };
  return { user: user };
}

function requireSuperuser(e) {
  if (!e.hasSuperuserAuth()) return { error: [401, "auth_required"] };
  if (!guardLimit(e, "admin:" + clientHash(e), 60, 60 * 1000)) return { error: [429, "rate_limited"] };
  return { ok: true };
}

function plainUser(rec) {
  return {
    id: rec.id,
    platform: g(rec, "platform") || "",
    name: g(rec, "name") || "",
    username: g(rec, "username") || "",
    avatar: fileUrls("users", rec, "avatar")[0] || "",
    city: g(rec, "city") || "",
    about: g(rec, "about") || "",
    rating_avg: g(rec, "rating_avg") || 0,
    rating_count: g(rec, "rating_count") || 0,
    completed_count: g(rec, "completed_count") || 0,
    is_verified: Boolean(g(rec, "is_verified")),
    bonus_slots: g(rec, "bonus_slots") || 0,
    trial_until: g(rec, "trial_until") || "",
    subscription_until: g(rec, "subscription_until") || "",
    consent_at: g(rec, "consent_at") || "",
    lang: g(rec, "lang") || "ru",
    theme: g(rec, "theme") || "system",
    settings: g(rec, "settings") || {},
    created: g(rec, "created") || "",
    is_banned: Boolean(g(rec, "is_banned")),
    deleted_at: g(rec, "deleted_at") || "",
    manual_review: Boolean(g(rec, "manual_review")),
    last_customer_publish_at: g(rec, "last_customer_publish_at") || "",
  };
}

function fileUrls(collection, rec, field) {
  const value = g(rec, field);
  const names = Array.isArray(value) ? value : (value ? [value] : []);
  const urls = [];
  for (let i = 0; i < names.length; i++) {
    if (names[i]) urls.push("/api/media/" + collection + "/" + rec.id + "/" + names[i]);
  }
  return urls;
}

function listingDto(rec, authorPlain, mine) {
  return {
    id: rec.id,
    kind: g(rec, "kind"),
    category: categorySlug(g(rec, "category")),
    title: g(rec, "title") || "",
    description: g(rec, "description") || "",
    city: g(rec, "city") || "",
    lat: g(rec, "lat") || 0,
    lng: g(rec, "lng") || 0,
    radiusKm: g(rec, "radius_km") || 0,
    priceType: g(rec, "price_type"),
    price: g(rec, "price") || 0,
    params: g(rec, "params") || {},
    deadline: g(rec, "deadline") || "",
    status: g(rec, "status"),
    photos: fileUrls("listings", rec, "photos"),
    viewsCount: mine ? (g(rec, "views_count") || 0) : (g(rec, "views_count") || 0),
    contactCount: mine ? (g(rec, "contact_count") || 0) : undefined,
    created: g(rec, "created"),
    expiresAt: g(rec, "expires_at") || "",
    author: authorPlain ? publicUser(authorPlain) : null,
  };
}

function categorySlug(id) {
  if (!id) return "";
  try {
    return $app.findRecordById("categories", id).get("slug") || "";
  } catch (err) {
    return "";
  }
}

function categoryId(slug) {
  const rows = $app.findRecordsByFilter("categories", "slug = {:slug} && is_active = true", "", 1, 0, { slug: slug });
  return rows.length ? rows[0].id : "";
}

function loadSettings() {
  const rows = $app.findRecordsByFilter("settings", "id != ''", "-created", 1, 0);
  if (!rows.length) return { plans: {}, stopWords: [], flags: {} };
  return {
    plans: g(rows[0], "plans") || {},
    stopWords: g(rows[0], "stop_words") || [],
    flags: g(rows[0], "flags") || {},
  };
}

function audit(actor, action, meta, ip) {
  const col = $app.findCollectionByNameOrId("audit_log");
  const rec = new Record(col);
  rec.set("actor", actor || "");
  rec.set("action", action);
  rec.set("meta", meta || {});
  rec.set("ip_hash", ip || "");
  $app.save(rec);
}

function notify(user, text) {
  const url = env("BOT_INTERNAL_URL");
  const token = env("BOT_INTERNAL_TOKEN");
  if (!url || !token || !user) return;
  try {
    $http.send({
      url: url.replace(/\/$/, "") + "/notify",
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Internal-Token": token },
      body: JSON.stringify({
        platform: g(user, "platform"),
        externalId: g(user, "external_id"),
        text: String(text || "").slice(0, 1000),
      }),
      timeout: 5,
    });
  } catch (err) {
    console.log("notify failed");
  }
}

function basicAuth(user, pass) {
  const raw = String(user) + ":" + String(pass);
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  for (let i = 0; i < raw.length; i += 3) {
    const b0 = raw.charCodeAt(i);
    const b1 = i + 1 < raw.length ? raw.charCodeAt(i + 1) : 0;
    const b2 = i + 2 < raw.length ? raw.charCodeAt(i + 2) : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += alphabet[(triple >> 18) & 63];
    out += alphabet[(triple >> 12) & 63];
    out += i + 1 < raw.length ? alphabet[(triple >> 6) & 63] : "=";
    out += i + 2 < raw.length ? alphabet[triple & 63] : "=";
  }
  return out;
}

function reencode(bytes) {
  const required = env("REENCODE_REQUIRED") !== "0";
  const script = env("REENCODE_SCRIPT");
  if (!script) {
    if (required) return { ok: false };
    return { ok: true, bytes: bytes, name: "photo.jpg" };
  }
  const id = $security.randomString(16);
  const dir = $os.tempDir();
  const input = dir + "/st-in-" + id;
  const output = dir + "/st-out-" + id + ".jpg";
  try {
    $os.writeFile(input, bytes, 384);
    const cmd = $os.cmd("node", script, input, output);
    cmd.output();
    const cleaned = toBytes($os.readFile(output));
    $os.remove(input);
    $os.remove(output);
    if (!cleaned || cleaned.length < 12) return { ok: false };
    return { ok: true, bytes: cleaned, name: $security.randomString(20) + ".jpg" };
  } catch (err) {
    try { $os.remove(input); } catch (e) { /* noop */ }
    try { $os.remove(output); } catch (e) { /* noop */ }
    if (!required) return { ok: true, bytes: bytes, name: $security.randomString(20) + ".jpg" };
    return { ok: false };
  }
}

function takePhotos(e, maxCount) {
  let uploaded = [];
  try {
    uploaded = e.findUploadedFiles("photos") || [];
  } catch (err) {
    uploaded = [];
  }
  if (uploaded.length > maxCount) return { ok: false, code: "photos" };
  const files = [];
  for (let i = 0; i < uploaded.length; i++) {
    const file = uploaded[i];
    if (!file || file.size <= 0 || file.size > constants.PHOTO_MAX_BYTES) return { ok: false, code: "photos" };
    const opened = file.reader.open();
    const bytes = toBytes(opened, constants.PHOTO_MAX_BYTES + 1);
    if (opened.close) opened.close();
    if (!detectImage(bytes).ok) return { ok: false, code: "photos" };
    const cleaned = reencode(bytes);
    if (!cleaned.ok) return { ok: false, code: "photos" };
    files.push($filesystem.fileFromBytes(cleaned.bytes, cleaned.name));
  }
  return { ok: true, files: files };
}

function bodyOf(e) {
  return e.requestInfo().body || {};
}

function asObject(value) {
  if (!value) return {};
  if (typeof value === "string") {
    try { return JSON.parse(value); } catch (err) { return null; }
  }
  return value;
}

function idOk(value) {
  return /^[a-z0-9]{15}$/.test(String(value || ""));
}

function quotaFor(user) {
  const now = Date.now();
  const plain = plainUser(user);
  const active = $app.findRecordsByFilter(
    "listings",
    "author = {:id} && kind = 'service' && (status = 'active' || status = 'in_progress' || status = 'moderation')",
    "",
    constants.MAX_ACTIVE_SERVICE + 1,
    0,
    { id: user.id },
  ).length;
  const decision = evaluatePublish({
    kind: "order",
    now: now,
    user: plain,
    lastCreateAt: ms(g(user, "last_create_at")),
  });
  const service = evaluatePublish({
    kind: "service",
    now: now,
    user: plain,
    activeServiceCount: active,
    lastCreateAt: 0,
  });
  return {
    bonusSlots: plain.bonus_slots,
    customerCanPublish: Boolean(decision.ok),
    customerReason: decision.ok ? "" : decision.code,
    serviceCanPublish: Boolean(service.ok),
    serviceReason: service.ok ? "" : service.code,
    activeServices: active,
    activeServiceLimit: constants.MAX_ACTIVE_SERVICE,
    trialUntil: plain.trial_until,
    subscriptionUntil: plain.subscription_until,
  };
}

function blockedIds(userId) {
  const rows = $app.findRecordsByFilter("blocks", "user = {:id}", "", 200, 0, { id: userId });
  const ids = [];
  for (let i = 0; i < rows.length; i++) ids.push(g(rows[i], "blocked_user"));
  return ids;
}

function isBlocked(userId, otherId) {
  const rows = $app.findRecordsByFilter(
    "blocks",
    "(user = {:a} && blocked_user = {:b}) || (user = {:b} && blocked_user = {:a})",
    "",
    1,
    0,
    { a: userId, b: otherId },
  );
  return rows.length > 0;
}

function shareLinks(id) {
  const tg = env("TG_BOT_USERNAME");
  const max = env("MAX_BOT_USERNAME");
  return {
    tg: tg ? "https://t.me/" + tg + "?startapp=listing_" + id : "",
    max: max ? "https://max.ru/" + max + "?startapp=listing_" + id : "",
  };
}

route("POST", "/api/auth/messenger", (e) => {
  if (!guardLimit(e, "auth:" + clientHash(e), constants.AUTH_PER_MIN, 60 * 1000)) return fail(e, 429, "rate_limited");
  const body = bodyOf(e);
  const platform = body.platform === "max" ? "max" : (body.platform === "tg" ? "tg" : "");
  if (!platform) return fail(e, 400, "validation");
  const dev = env("ALLOW_DEV_AUTH") === "1" && (body.devLogin === "customer" || body.devLogin === "executor");
  let identity;
  if (dev) {
    identity = {
      ok: true,
      externalId: "dev-" + body.devLogin,
      username: body.devLogin,
      name: body.devLogin === "customer" ? "Тестовый заказчик" : "Тестовый исполнитель",
      language: "ru",
      replayKey: "dev-" + body.devLogin,
    };
  } else {
    const token = platform === "max" ? env("MAX_BOT_TOKEN") : env("TG_BOT_TOKEN");
    identity = validateInitData(body.initData, token, Math.floor(Date.now() / 1000));
    if (!identity.ok) return fail(e, 401, identity.code);
    if (!consumeReplay(replayMemory, identity.replayKey, Date.now(), constants.AUTH_MAX_AGE_SEC * 1000)) {
      return fail(e, 401, "replay");
    }
    const existingReplay = $app.findRecordsByFilter("auth_replays", "hash = {:h}", "", 1, 0, { h: identity.replayKey });
    if (existingReplay.length && ms(g(existingReplay[0], "expires_at")) > Date.now()) {
      return fail(e, 401, "replay");
    }
  }

  let rows = $app.findRecordsByFilter("users", "platform = {:p} && external_id = {:id}", "", 1, 0, { p: platform, id: identity.externalId });
  let user = rows.length ? rows[0] : null;
  let created = false;
  if (!user) {
    const col = $app.findCollectionByNameOrId("users");
    user = new Record(col);
    user.setEmail(platform + "_" + identity.externalId + "@users.internal");
    user.setPassword($security.randomString(40));
    user.set("emailVisibility", false);
    user.setVerified(true);
    user.set("platform", platform);
    user.set("external_id", identity.externalId);
    user.set("bonus_slots", 0);
    user.set("rating_avg", 0);
    user.set("rating_count", 0);
    user.set("completed_count", 0);
    user.set("lang", identity.language === "en" ? "en" : "ru");
    user.set("theme", "system");
    user.set("trial_until", new Date(Date.now() + constants.TRIAL_MS).toISOString());
    user.set("settings", {
      notifications: { newListings: false, dealReminders: true, subscription: true },
      hiddenCategories: [],
      defaultCity: "",
      specialization: "",
    });
    created = true;
  }
  if (!dev) {
    user.set("username", String(identity.username || "").slice(0, 64));
    if (!g(user, "name")) user.set("name", String(identity.name || "").slice(0, 120));
  } else if (created) {
    user.set("username", identity.username);
    user.set("name", identity.name);
  }
  if (g(user, "deleted_at")) user.set("deleted_at", "");
  user.refreshTokenKey();
  $app.save(user);
  if (dev && body.devMature && created) {
    const past = new Date(Date.now() - 40 * 24 * 3600 * 1000).toISOString().replace("T", " ");
    $app.db().newQuery("UPDATE users SET created = {:c} WHERE id = {:id}").bind({ c: past, id: user.id }).execute();
    user = $app.findRecordById("users", user.id);
  }
  if (!dev) {
    const replayCol = $app.findCollectionByNameOrId("auth_replays");
    const replay = new Record(replayCol);
    replay.set("hash", identity.replayKey);
    replay.set("expires_at", new Date(Date.now() + constants.AUTH_MAX_AGE_SEC * 1000).toISOString());
    try { $app.save(replay); } catch (err) { return fail(e, 401, "replay"); }
  }
  audit(user.id, created ? "auth.register" : "auth.login", { platform: platform }, clientHash(e));
  const fresh = $app.findRecordById("users", user.id);
  return e.json(200, { token: fresh.newAuthToken(), user: meUser(plainUser(fresh), quotaFor(fresh)) });
});

route("GET", "/api/categories", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const rows = $app.findRecordsByFilter("categories", "is_active = true", "sort", 50, 0);
  const items = [];
  for (let i = 0; i < rows.length; i++) {
    items.push({ slug: g(rows[i], "slug"), title: g(rows[i], "title"), icon: g(rows[i], "icon"), sort: g(rows[i], "sort") || 0 });
  }
  return e.json(200, { items: items });
});

route("GET", "/api/search/suggest", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  if (!guardLimit(e, "suggest:" + gate.user.id, constants.SUGGEST_PER_MIN, 60 * 1000)) return fail(e, 429, "rate_limited");
  const q = normalizeText(e.requestInfo().query.q || "").slice(0, 80);
  const categories = [];
  const catRows = $app.findRecordsByFilter("categories", "is_active = true", "sort", 50, 0);
  for (let i = 0; i < catRows.length; i++) {
    const title = normalizeText(g(catRows[i], "title"));
    if (!q || title.indexOf(q) !== -1) {
      categories.push({ slug: g(catRows[i], "slug"), title: g(catRows[i], "title") });
    }
  }
  const popular = [];
  const popFilter = q ? "query_norm ~ {:q}" : "count > 0";
  const popRows = $app.findRecordsByFilter("search_queries", popFilter, "-count", 6, 0, { q: q });
  for (let i = 0; i < popRows.length; i++) popular.push(g(popRows[i], "query_norm"));
  const recent = [];
  const recentRows = $app.findRecordsByFilter("user_recent_queries", "user = {:id}", "-created", 8, 0, { id: gate.user.id });
  for (let i = 0; i < recentRows.length; i++) {
    const query = g(recentRows[i], "query");
    if (!q || normalizeText(query).indexOf(q) !== -1) recent.push(query);
  }
  return e.json(200, { categories: categories.slice(0, 6), popular: popular, recent: recent.slice(0, 5) });
});

function rememberQuery(userId, query) {
  const norm = normalizeText(query).slice(0, 120);
  if (norm.length < 2) return;
  const found = $app.findRecordsByFilter("search_queries", "query_norm = {:q}", "", 1, 0, { q: norm });
  if (found.length) {
    found[0].set("count", (g(found[0], "count") || 0) + 1);
    found[0].set("last_at", new Date().toISOString());
    $app.save(found[0]);
  } else {
    const rec = new Record($app.findCollectionByNameOrId("search_queries"));
    rec.set("query_norm", norm);
    rec.set("count", 1);
    rec.set("last_at", new Date().toISOString());
    $app.save(rec);
  }
  const rec = new Record($app.findCollectionByNameOrId("user_recent_queries"));
  rec.set("user", userId);
  rec.set("query", norm);
  $app.save(rec);
}

route("GET", "/api/listings", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const query = e.requestInfo().query || {};
  const q = String(query.q || "").trim().slice(0, 80);
  const kind = query.kind === "order" || query.kind === "service" ? query.kind : "";
  const category = String(query.category || "").slice(0, 40);
  const city = String(query.city || "").trim().slice(0, 80);
  const sort = query.sort === "price_asc" || query.sort === "price_desc" ? query.sort : "new";
  const parts = ["status = 'active'", "feed_hidden = false"];
  const params = {};
  if (kind) { parts.push("kind = {:kind}"); params.kind = kind; }
  if (category) { parts.push("category.slug = {:cat}"); params.cat = category; }
  if (city) { parts.push("city ~ {:city}"); params.city = city; }
  if (q) { parts.push("search_text ~ {:q}"); params.q = normalizeText(q); }
  const hidden = (g(gate.user, "settings") || {}).hiddenCategories || [];
  for (let i = 0; i < hidden.length && i < 20; i++) {
    parts.push("category.slug != {:h" + i + "}");
    params["h" + i] = String(hidden[i]).slice(0, 40);
  }
  const blocked = blockedIds(gate.user.id);
  for (let i = 0; i < blocked.length && i < 50; i++) {
    parts.push("author != {:b" + i + "}");
    params["b" + i] = blocked[i];
  }
  const cursor = decodeCursor(query.cursor || "");
  let sortExpr = "-created,-id";
  if (cursor && sort === "new") {
    parts.push("(created < {:cc} || (created = {:cc} && id < {:cid}))");
    params.cc = cursor.created;
    params.cid = cursor.id;
  }
  if (sort === "price_asc") sortExpr = "price,id";
  if (sort === "price_desc") sortExpr = "-price,-id";
  const rows = $app.findRecordsByFilter("listings", parts.join(" && "), sortExpr, 21, 0, params);
  const items = [];
  for (let i = 0; i < rows.length && i < 20; i++) {
    let author = null;
    try { author = plainUser($app.findRecordById("users", g(rows[i], "author"))); } catch (err) { author = null; }
    const dto = listingDto(rows[i], author, false);
    delete dto.contactCount;
    delete dto.lat;
    delete dto.lng;
    delete dto.params;
    items.push(dto);
  }
  let nextCursor = "";
  if (rows.length > 20 && sort === "new") nextCursor = encodeCursor(g(rows[19], "created"), rows[19].id);
  if (q) rememberQuery(gate.user.id, q);
  return e.json(200, { items: items, nextCursor: nextCursor });
});

route("GET", "/api/listings/{id}", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const id = e.request.pathValue("id");
  if (!idOk(id)) return fail(e, 404, "not_found");
  let rec;
  try { rec = $app.findRecordById("listings", id); } catch (err) { return fail(e, 404, "not_found"); }
  const mine = g(rec, "author") === gate.user.id;
  if (!mine && (g(rec, "status") !== "active" || g(rec, "feed_hidden"))) return fail(e, 404, "not_found");
  if (!mine && isBlocked(gate.user.id, g(rec, "author"))) return fail(e, 404, "not_found");
  if (!mine) registerView(rec, gate.user);
  let author = null;
  try { author = plainUser($app.findRecordById("users", g(rec, "author"))); } catch (err) { author = null; }
  const dto = listingDto(rec, author, mine);
  if (!mine) delete dto.contactCount;
  dto.share = shareLinks(rec.id);
  return e.json(200, dto);
});

function registerView(rec, viewer) {
  if (g(rec, "author") === viewer.id) return;
  const day = new Date().toISOString().slice(0, 10);
  const existing = $app.findRecordsByFilter(
    "listing_views",
    "listing = {:l} && viewer = {:v} && day = {:d}",
    "",
    1,
    0,
    { l: rec.id, v: viewer.id, d: day },
  );
  if (existing.length) return;
  const row = new Record($app.findCollectionByNameOrId("listing_views"));
  row.set("listing", rec.id);
  row.set("viewer", viewer.id);
  row.set("day", day);
  try {
    $app.save(row);
  } catch (err) {
    return;
  }
  rec.set("views_count", (g(rec, "views_count") || 0) + 1);
  $app.save(rec);
}

function listingPayload(body, photoCount) {
  const params = asObject(body.params);
  return {
    kind: body.kind,
    category: body.category,
    title: body.title,
    description: body.description,
    city: body.city,
    priceType: body.priceType || body.price_type,
    price: body.price,
    photoCount: photoCount,
    radiusKm: body.radiusKm == null ? body.radius_km : body.radiusKm,
    lat: body.lat,
    lng: body.lng,
    params: params,
  };
}

route("POST", "/api/listings", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  if (!guardLimit(e, "create:" + gate.user.id, 5, 60 * 1000)) return fail(e, 429, "rate_limited");
  const body = bodyOf(e);
  const photos = takePhotos(e, constants.PHOTOS_MAX);
  if (!photos.ok) return fail(e, 400, photos.code);
  const slugs = [];
  const cats = $app.findRecordsByFilter("categories", "is_active = true", "", 50, 0);
  for (let i = 0; i < cats.length; i++) slugs.push(g(cats[i], "slug"));
  const input = listingPayload(body, photos.files.length);
  const validated = validateListingInput(input, slugs);
  if (!validated.ok || input.params == null) return fail(e, 400, "validation", validated.errors);
  const plain = plainUser(gate.user);
  const active = $app.findRecordsByFilter(
    "listings",
    "author = {:id} && kind = 'service' && (status = 'active' || status = 'in_progress' || status = 'moderation')",
    "",
    11,
    0,
    { id: gate.user.id },
  ).length;
  const decision = evaluatePublish({
    kind: input.kind,
    now: Date.now(),
    user: plain,
    activeServiceCount: active,
    lastCreateAt: ms(g(gate.user, "last_create_at")),
  });
  if (!decision.ok) return fail(e, decision.code === "subscription_required" || decision.code === "quota_exceeded" ? 402 : 400, decision.code);
  const hash = contentHash(gate.user.id, input.category, validated.title, validated.description);
  const dup = $app.findRecordsByFilter(
    "listings",
    "author = {:id} && content_hash = {:h} && status != 'rejected'",
    "",
    1,
    0,
    { id: gate.user.id, h: hash },
  );
  if (dup.length) return fail(e, 409, "duplicate");
  const mod = listingModeration(validated, loadSettings().stopWords, isNewAccount(plain, Date.now()) || Boolean(g(gate.user, "manual_review")));
  if (!mod.ok) return fail(e, 400, mod.code);
  const rec = new Record($app.findCollectionByNameOrId("listings"));
  rec.set("author", gate.user.id);
  rec.set("kind", input.kind);
  rec.set("category", categoryId(input.category));
  rec.set("title", validated.title);
  rec.set("description", validated.description);
  rec.set("city", validated.city);
  rec.set("price_type", input.priceType);
  rec.set("price", validated.price);
  rec.set("radius_km", input.kind === "service" ? Number(input.radiusKm) : 0);
  if (input.lat !== "" && input.lat != null) rec.set("lat", Number(input.lat));
  if (input.lng !== "" && input.lng != null) rec.set("lng", Number(input.lng));
  rec.set("params", input.params || {});
  if (body.deadline) rec.set("deadline", body.deadline);
  rec.set("status", mod.status);
  rec.set("moderation_note", mod.note || "");
  rec.set("views_count", 0);
  rec.set("contact_count", 0);
  rec.set("content_hash", hash);
  rec.set("search_text", normalizeText([validated.title, validated.description, validated.city, input.category].join(" ")).slice(0, 4000));
  rec.set("feed_hidden", false);
  rec.set("expires_at", new Date(Date.now() + constants.LISTING_TTL_MS).toISOString());
  if (photos.files.length) rec.set("photos", photos.files);
  if (decision.consumeBonus) gate.user.set("bonus_slots", Math.max(0, (g(gate.user, "bonus_slots") || 0) - 1));
  if (decision.touchMonthly) gate.user.set("last_customer_publish_at", new Date().toISOString());
  gate.user.set("last_create_at", new Date().toISOString());
  $app.save(rec);
  $app.save(gate.user);
  audit(gate.user.id, "listing.create", { id: rec.id, status: mod.status, kind: input.kind }, clientHash(e));
  return e.json(201, listingDto(rec, plain, true));
});

route("PATCH", "/api/listings/{id}", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const id = e.request.pathValue("id");
  if (!idOk(id)) return fail(e, 404, "not_found");
  let rec;
  try { rec = $app.findRecordById("listings", id); } catch (err) { return fail(e, 404, "not_found"); }
  if (g(rec, "author") !== gate.user.id) return fail(e, 403, "forbidden");
  if (g(rec, "status") === "completed" || g(rec, "status") === "rejected") return fail(e, 400, "bad_status");
  const body = bodyOf(e);
  const photos = takePhotos(e, constants.PHOTOS_MAX);
  if (!photos.ok) return fail(e, 400, photos.code);
  const currentPhotos = g(rec, "photos");
  const photoCount = photos.files.length ? photos.files.length : (Array.isArray(currentPhotos) ? currentPhotos.length : (currentPhotos ? 1 : 0));
  const slugs = [];
  const cats = $app.findRecordsByFilter("categories", "is_active = true", "", 50, 0);
  for (let i = 0; i < cats.length; i++) slugs.push(g(cats[i], "slug"));
  const nextInput = listingPayload({
    kind: g(rec, "kind"),
    category: body.category || categorySlug(g(rec, "category")),
    title: body.title == null ? g(rec, "title") : body.title,
    description: body.description == null ? g(rec, "description") : body.description,
    city: body.city == null ? g(rec, "city") : body.city,
    priceType: body.priceType || g(rec, "price_type"),
    price: body.price == null ? g(rec, "price") : body.price,
    radiusKm: body.radiusKm == null ? g(rec, "radius_km") : body.radiusKm,
    lat: body.lat == null ? g(rec, "lat") : body.lat,
    lng: body.lng == null ? g(rec, "lng") : body.lng,
    params: body.params == null ? g(rec, "params") : body.params,
  }, photoCount);
  const validated = validateListingInput(nextInput, slugs);
  if (!validated.ok || nextInput.params == null) return fail(e, 400, "validation", validated.errors);
  const prev = {
    title: g(rec, "title"),
    description: g(rec, "description"),
    category: categorySlug(g(rec, "category")),
    price: g(rec, "price"),
    priceType: g(rec, "price_type"),
    city: g(rec, "city"),
    params: g(rec, "params") || {},
    photos: photoCount,
  };
  const next = {
    title: validated.title,
    description: validated.description,
    category: nextInput.category,
    price: validated.price,
    priceType: nextInput.priceType,
    city: validated.city,
    params: nextInput.params || {},
    photos: photos.files.length ? photos.files.length : prev.photos,
  };
  if (significantChange(prev, next) || photos.files.length) {
    const mod = listingModeration(validated, loadSettings().stopWords, isNewAccount(plainUser(gate.user), Date.now()));
    if (!mod.ok) return fail(e, 400, mod.code);
    rec.set("status", mod.status);
    rec.set("moderation_note", mod.note || "");
  }
  rec.set("category", categoryId(nextInput.category));
  rec.set("title", validated.title);
  rec.set("description", validated.description);
  rec.set("city", validated.city);
  rec.set("price_type", nextInput.priceType);
  rec.set("price", validated.price);
  rec.set("radius_km", nextInput.kind === "service" ? Number(nextInput.radiusKm) : 0);
  rec.set("params", nextInput.params || {});
  rec.set("content_hash", contentHash(gate.user.id, nextInput.category, validated.title, validated.description));
  rec.set("search_text", normalizeText([validated.title, validated.description, validated.city].join(" ")).slice(0, 4000));
  if (photos.files.length) rec.set("photos", photos.files);
  $app.save(rec);
  audit(gate.user.id, "listing.update", { id: rec.id, status: g(rec, "status") }, clientHash(e));
  return e.json(200, listingDto(rec, plainUser(gate.user), true));
});

route("POST", "/api/listings/{id}/archive", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const rec = ownListing(e, gate.user.id);
  if (rec.error) return fail(e, rec.error[0], rec.error[1]);
  rec.row.set("status", "archived");
  rec.row.set("feed_hidden", true);
  $app.save(rec.row);
  audit(gate.user.id, "listing.archive", { id: rec.row.id }, clientHash(e));
  return e.json(200, { ok: true });
});

route("POST", "/api/listings/{id}/renew", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const rec = ownListing(e, gate.user.id);
  if (rec.error) return fail(e, rec.error[0], rec.error[1]);
  if (g(rec.row, "kind") === "service" && !serviceVisible(plainUser(gate.user), Date.now())) {
    return fail(e, 402, "subscription_required");
  }
  if (g(rec.row, "status") !== "active" && g(rec.row, "status") !== "expired") return fail(e, 400, "bad_status");
  rec.row.set("status", "active");
  rec.row.set("feed_hidden", false);
  rec.row.set("expires_at", new Date(Date.now() + constants.LISTING_TTL_MS).toISOString());
  $app.save(rec.row);
  audit(gate.user.id, "listing.renew", { id: rec.row.id }, clientHash(e));
  return e.json(200, { ok: true, expiresAt: g(rec.row, "expires_at") });
});

route("DELETE", "/api/listings/{id}", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const rec = ownListing(e, gate.user.id);
  if (rec.error) return fail(e, rec.error[0], rec.error[1]);
  const deals = $app.findRecordsByFilter("deals", "listing = {:id}", "", 1, 0, { id: rec.row.id });
  if (deals.length) return fail(e, 409, "has_deals");
  $app.delete(rec.row);
  audit(gate.user.id, "listing.delete", { id: rec.row.id }, clientHash(e));
  return e.json(200, { ok: true });
});

function ownListing(e, userId) {
  const id = e.request.pathValue("id");
  if (!idOk(id)) return { error: [404, "not_found"] };
  let row;
  try { row = $app.findRecordById("listings", id); } catch (err) { return { error: [404, "not_found"] }; }
  if (g(row, "author") !== userId) return { error: [403, "forbidden"] };
  return { row: row };
}

route("POST", "/api/listings/{id}/contact", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  if (!guardLimit(e, "contact:" + gate.user.id, 10, 60 * 1000)) return fail(e, 429, "rate_limited");
  const id = e.request.pathValue("id");
  if (!idOk(id)) return fail(e, 404, "not_found");
  let listing;
  try { listing = $app.findRecordById("listings", id); } catch (err) { return fail(e, 404, "not_found"); }
  let author;
  try { author = $app.findRecordById("users", g(listing, "author")); } catch (err) { return fail(e, 404, "not_found"); }
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const contactsToday = $app.findRecordsByFilter("contacts", "from_user = {:id} && created >= {:from}", "", 40, 0, {
    id: gate.user.id,
    from: today.toISOString(),
  }).length;
  const existing = $app.findRecordsByFilter("contacts", "listing = {:l} && from_user = {:u}", "", 1, 0, { l: listing.id, u: gate.user.id });
  const decision = evaluateContact({
    now: Date.now(),
    fromUser: plainUser(gate.user),
    listing: { id: listing.id, author: g(listing, "author"), status: g(listing, "status"), feed_hidden: Boolean(g(listing, "feed_hidden")) },
    blocked: isBlocked(gate.user.id, author.id),
    existing: existing.length > 0,
    contactsToday: contactsToday,
  });
  if (!decision.ok) return fail(e, decision.code === "not_found" ? 404 : 400, decision.code);
  if (decision.increment) {
    const row = new Record($app.findCollectionByNameOrId("contacts"));
    row.set("listing", listing.id);
    row.set("from_user", gate.user.id);
    row.set("to_user", author.id);
    try {
      $app.save(row);
    } catch (err) {
      decision.increment = false;
    }
    if (decision.increment) {
      listing.set("contact_count", (g(listing, "contact_count") || 0) + 1);
      $app.save(listing);
      const who = g(gate.user, "name") || g(gate.user, "username") || "Пользователь";
      notify(author, who + " интересуется заявкой «" + g(listing, "title") + "».");
      if (!g(author, "username")) {
        notify(author, "Укажите username в мессенджере, чтобы с вами можно было связаться напрямую.");
      }
    }
  }
  const link = contactLink(g(author, "platform"), { username: g(author, "username") });
  audit(gate.user.id, "listing.contact", { listing: listing.id, increment: Boolean(decision.increment) }, clientHash(e));
  return e.json(200, { url: link.url, fallback: link.fallback, already: Boolean(decision.already) });
});

route("GET", "/api/me/listings", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const tab = e.requestInfo().query.tab || "all";
  let filter = "author = {:id}";
  if (tab === "active") filter += " && (status = 'active' || status = 'moderation')";
  if (tab === "progress") filter += " && status = 'in_progress'";
  if (tab === "done") filter += " && (status = 'completed' || status = 'archived' || status = 'expired')";
  const rows = $app.findRecordsByFilter("listings", filter, "-created", 50, 0, { id: gate.user.id });
  const items = [];
  for (let i = 0; i < rows.length; i++) items.push(listingDto(rows[i], plainUser(gate.user), true));
  return e.json(200, { items: items });
});

route("GET", "/api/me/listings/{id}/contacts", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const owned = ownListing(e, gate.user.id);
  if (owned.error) return fail(e, owned.error[0], owned.error[1]);
  const rows = $app.findRecordsByFilter("contacts", "listing = {:id}", "-created", 100, 0, { id: owned.row.id });
  const items = [];
  for (let i = 0; i < rows.length; i++) {
    try {
      items.push(publicUser(plainUser($app.findRecordById("users", g(rows[i], "from_user")))));
    } catch (err) { /* skip */ }
  }
  return e.json(200, { items: items });
});

route("GET", "/api/me", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  return e.json(200, meUser(plainUser(gate.user), quotaFor(gate.user)));
});

route("GET", "/api/me/quota", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  return e.json(200, quotaFor(gate.user));
});

route("POST", "/api/me/consent", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  gate.user.set("consent_at", new Date().toISOString());
  $app.save(gate.user);
  audit(gate.user.id, "user.consent", {}, clientHash(e));
  return e.json(200, { ok: true });
});

route("PATCH", "/api/me", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const body = bodyOf(e);
  if (body.name != null) {
    const name = String(body.name).trim();
    if (!name || charLength(name) > 120) return fail(e, 400, "validation");
    gate.user.set("name", name);
  }
  if (body.city != null) gate.user.set("city", String(body.city).trim().slice(0, 80));
  if (body.about != null) {
    const about = String(body.about).trim();
    if (charLength(about) > constants.ABOUT_MAX) return fail(e, 400, "validation");
    const mod = moderateText(about, loadSettings().stopWords);
    if (!mod.ok) return fail(e, 400, "contacts_forbidden");
    gate.user.set("about", about);
  }
  const settings = g(gate.user, "settings") || {};
  if (body.specialization != null) settings.specialization = String(body.specialization).trim().slice(0, 120);
  gate.user.set("settings", settings);
  if (body.phone) {
    const hash = phoneHash(body.phone, env("PHONE_HASH_SALT") || "dev-phone-salt");
    if (!hash) return fail(e, 400, "validation");
    const others = $app.findRecordsByFilter("users", "phone_hash = {:h} && id != {:id}", "", 5, 0, { h: hash, id: gate.user.id });
    gate.user.set("phone", String(body.phone).replace(/\D+/g, "").slice(0, 16));
    gate.user.set("phone_hash", hash);
    if (others.length) {
      let earliest = ms(g(gate.user, "trial_until"));
      for (let i = 0; i < others.length; i++) {
        const t = ms(g(others[i], "trial_until"));
        if (t && (!earliest || t < earliest)) earliest = t;
      }
      if (earliest) gate.user.set("trial_until", new Date(earliest).toISOString());
    }
  }
  const avatar = e.findUploadedFiles("avatar") || [];
  if (avatar.length) {
    const photos = takePhotos({ findUploadedFiles: () => avatar, requestInfo: () => e.requestInfo() }, 1);
    if (!photos.ok) return fail(e, 400, "photos");
    if (photos.files.length) gate.user.set("avatar", photos.files[0]);
  }
  $app.save(gate.user);
  audit(gate.user.id, "user.update", {}, clientHash(e));
  return e.json(200, meUser(plainUser(gate.user), quotaFor(gate.user)));
});

route("GET", "/api/me/settings", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const settings = g(gate.user, "settings") || {};
  return e.json(200, { lang: g(gate.user, "lang") || "ru", theme: g(gate.user, "theme") || "system", settings: settings });
});

route("PATCH", "/api/me/settings", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const body = bodyOf(e);
  if (body.lang === "ru" || body.lang === "en") gate.user.set("lang", body.lang);
  if (body.theme === "system" || body.theme === "light" || body.theme === "dark") gate.user.set("theme", body.theme);
  const settings = g(gate.user, "settings") || {};
  if (body.notifications) settings.notifications = body.notifications;
  if (Array.isArray(body.hiddenCategories)) settings.hiddenCategories = body.hiddenCategories.slice(0, 20);
  if (body.defaultCity != null) settings.defaultCity = String(body.defaultCity).trim().slice(0, 80);
  gate.user.set("settings", settings);
  $app.save(gate.user);
  return e.json(200, { ok: true });
});

route("DELETE", "/api/me", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const listings = $app.findRecordsByFilter("listings", "author = {:id}", "", 200, 0, { id: gate.user.id });
  for (let i = 0; i < listings.length; i++) {
    const deals = $app.findRecordsByFilter("deals", "listing = {:id}", "", 1, 0, { id: listings[i].id });
    if (!deals.length) $app.delete(listings[i]);
    else {
      listings[i].set("status", "archived");
      listings[i].set("feed_hidden", true);
      listings[i].set("title", "Удалено");
      listings[i].set("description", "Объявление удалено");
      listings[i].set("photos", []);
      $app.save(listings[i]);
    }
  }
  const anon = anonymizeUser({ phone_hash: g(gate.user, "phone_hash") }, new Date().toISOString());
  const keys = Object.keys(anon);
  for (let i = 0; i < keys.length; i++) gate.user.set(keys[i], anon[keys[i]]);
  gate.user.set("avatar", null);
  gate.user.refreshTokenKey();
  $app.save(gate.user);
  audit(gate.user.id, "user.delete", {}, clientHash(e));
  return e.json(200, { ok: true });
});

route("POST", "/api/deals", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const body = bodyOf(e);
  if (!idOk(body.listingId) || !idOk(body.counterpartyId)) return fail(e, 400, "validation");
  let listing;
  try { listing = $app.findRecordById("listings", body.listingId); } catch (err) { return fail(e, 404, "not_found"); }
  const contact = $app.findRecordsByFilter("contacts", "listing = {:l} && from_user = {:u}", "", 1, 0, { l: listing.id, u: body.counterpartyId });
  const open = $app.findRecordsByFilter("deals", "listing = {:l} && status != 'declined'", "", 1, 0, { l: listing.id });
  const decision = evaluateDealCreate({
    listing: { author: g(listing, "author"), status: g(listing, "status") },
    ownerId: gate.user.id,
    counterpartyId: body.counterpartyId,
    hasContact: contact.length > 0,
    existingOpen: open.length > 0,
  });
  if (!decision.ok) return fail(e, 400, decision.code);
  const deal = new Record($app.findCollectionByNameOrId("deals"));
  deal.set("listing", listing.id);
  deal.set("owner", gate.user.id);
  deal.set("counterparty", body.counterpartyId);
  deal.set("status", "pending");
  $app.save(deal);
  listing.set("status", "in_progress");
  $app.save(listing);
  try {
    notify($app.findRecordById("users", body.counterpartyId), "Заявку «" + g(listing, "title") + "» отметили выполненной. Подтвердите сделку в приложении.");
  } catch (err) { /* noop */ }
  audit(gate.user.id, "deal.create", { id: deal.id }, clientHash(e));
  return e.json(201, { id: deal.id, status: "pending" });
});

function actDeal(e, decisionName) {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const id = e.request.pathValue("id");
  if (!idOk(id)) return fail(e, 404, "not_found");
  let deal;
  try { deal = $app.findRecordById("deals", id); } catch (err) { return fail(e, 404, "not_found"); }
  const decision = evaluateDealDecision({
    deal: { owner: g(deal, "owner"), counterparty: g(deal, "counterparty"), status: g(deal, "status") },
    actorId: gate.user.id,
  }, decisionName);
  if (!decision.ok) return fail(e, 400, decision.code);
  deal.set("status", decision.dealStatus);
  if (decision.dealStatus === "confirmed") deal.set("confirmed_at", new Date().toISOString());
  $app.save(deal);
  const listing = $app.findRecordById("listings", g(deal, "listing"));
  listing.set("status", decision.listingStatus);
  $app.save(listing);
  if (decision.dealStatus === "confirmed") {
    const owner = $app.findRecordById("users", g(deal, "owner"));
    owner.set("completed_count", (g(owner, "completed_count") || 0) + 1);
    $app.save(owner);
    const other = $app.findRecordById("users", g(deal, "counterparty"));
    other.set("completed_count", (g(other, "completed_count") || 0) + 1);
    $app.save(other);
  }
  audit(gate.user.id, "deal." + decisionName, { id: deal.id }, clientHash(e));
  return e.json(200, { id: deal.id, status: g(deal, "status") });
}

route("POST", "/api/deals/{id}/confirm", (e) => actDeal(e, "confirm"));
route("POST", "/api/deals/{id}/decline", (e) => actDeal(e, "decline"));

route("GET", "/api/me/deals", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const rows = $app.findRecordsByFilter("deals", "owner = {:id} || counterparty = {:id}", "-created", 50, 0, { id: gate.user.id });
  const items = [];
  for (let i = 0; i < rows.length; i++) {
    let title = "";
    try { title = $app.findRecordById("listings", g(rows[i], "listing")).get("title"); } catch (err) { title = ""; }
    items.push({
      id: rows[i].id,
      listingId: g(rows[i], "listing"),
      title: title,
      status: g(rows[i], "status"),
      ownerId: g(rows[i], "owner"),
      counterpartyId: g(rows[i], "counterparty"),
      mine: g(rows[i], "counterparty") === gate.user.id ? "counterparty" : "owner",
    });
  }
  return e.json(200, { items: items });
});

route("POST", "/api/reviews", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  if (!guardLimit(e, "review:" + gate.user.id, 10, 60 * 60 * 1000)) return fail(e, 429, "rate_limited");
  const body = bodyOf(e);
  if (!idOk(body.dealId)) return fail(e, 400, "validation");
  let deal;
  try { deal = $app.findRecordById("deals", body.dealId); } catch (err) { return fail(e, 404, "not_found"); }
  const targetId = g(deal, "owner") === gate.user.id ? g(deal, "counterparty") : g(deal, "owner");
  let target;
  try { target = $app.findRecordById("users", targetId); } catch (err) { return fail(e, 404, "not_found"); }
  let listing;
  try { listing = $app.findRecordById("listings", g(deal, "listing")); } catch (err) { return fail(e, 404, "not_found"); }
  const photos = takePhotos(e, 4);
  if (!photos.ok) return fail(e, 400, photos.code);
  const existing = $app.findRecordsByFilter("reviews", "deal = {:d} && author = {:a}", "", 1, 0, { d: deal.id, a: gate.user.id });
  const pairFrom = new Date(pairWindowStart(Date.now())).toISOString();
  const pair = $app.findRecordsByFilter(
    "reviews",
    "created >= {:from} && ((author = {:a} && target = {:b}) || (author = {:b} && target = {:a}))",
    "",
    1,
    0,
    { from: pairFrom, a: gate.user.id, b: target.id },
  );
  const bonusFrom = new Date(bonusWindowStart(Date.now())).toISOString();
  const bonusRows = $app.findRecordsByFilter("reviews", "author = {:a} && created >= {:from} && bonus_granted > 0", "", 20, 0, { a: gate.user.id, from: bonusFrom });
  let bonuses = 0;
  for (let i = 0; i < bonusRows.length; i++) bonuses += g(bonusRows[i], "bonus_granted") || 0;
  const edges = [];
  const recentReviews = $app.findRecordsByFilter("reviews", "created >= {:from}", "", 300, 0, { from: new Date(Date.now() - 90 * 24 * 3600 * 1000).toISOString() });
  for (let i = 0; i < recentReviews.length; i++) edges.push([g(recentReviews[i], "author"), g(recentReviews[i], "target")]);
  edges.push([gate.user.id, target.id]);
  const ring = findRingMembers(edges);
  const inRing = ring.indexOf(gate.user.id) !== -1 && ring.indexOf(target.id) !== -1;
  const decision = evaluateReview({
    now: Date.now(),
    author: plainUser(gate.user),
    target: plainUser(target),
    deal: { status: g(deal, "status"), owner: g(deal, "owner"), counterparty: g(deal, "counterparty") },
    listingKind: g(listing, "kind"),
    rating: Number(body.rating),
    text: body.text,
    photoCount: photos.files.length,
    existing: existing.length > 0,
    pairRecent: pair.length > 0,
    bonusesInWindow: bonuses,
    inRing: inRing,
    stopWords: loadSettings().stopWords,
  });
  if (!decision.ok) return fail(e, 400, decision.code);
  const review = new Record($app.findCollectionByNameOrId("reviews"));
  review.set("deal", deal.id);
  review.set("author", gate.user.id);
  review.set("target", target.id);
  review.set("role", decision.role);
  review.set("rating", decision.rating);
  review.set("text", decision.text);
  review.set("status", decision.status);
  review.set("weight", decision.weight);
  review.set("bonus_granted", decision.bonusNow);
  if (decision.bonusEligibleAt) review.set("bonus_eligible_at", decision.bonusEligibleAt);
  if (photos.files.length) review.set("photos", photos.files);
  $app.save(review);
  if (decision.bonusNow) {
    gate.user.set("bonus_slots", (g(gate.user, "bonus_slots") || 0) + decision.bonusNow);
    $app.save(gate.user);
  }
  if (inRing) {
    gate.user.set("manual_review", true);
    target.set("manual_review", true);
    $app.save(gate.user);
    $app.save(target);
    audit(gate.user.id, "fraud.ring", { target: target.id }, clientHash(e));
  }
  recalcRating(target.id);
  audit(gate.user.id, "review.create", { id: review.id, bonus: decision.bonusNow, later: decision.bonusLater }, clientHash(e));
  return e.json(201, { id: review.id, status: decision.status, bonusGranted: decision.bonusNow, bonusPending: decision.bonusLater });
});

function recalcRating(userId) {
  const rows = $app.findRecordsByFilter("reviews", "target = {:id}", "", 500, 0, { id: userId });
  const shaped = [];
  for (let i = 0; i < rows.length; i++) {
    shaped.push({ status: g(rows[i], "status"), rating: g(rows[i], "rating"), weight: g(rows[i], "weight") });
  }
  const rating = weightedRating(shaped);
  const user = $app.findRecordById("users", userId);
  user.set("rating_avg", rating.avg);
  user.set("rating_count", rating.count);
  $app.save(user);
}

route("GET", "/api/users/{id}", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const id = e.request.pathValue("id");
  if (!idOk(id)) return fail(e, 404, "not_found");
  let user;
  try { user = $app.findRecordById("users", id); } catch (err) { return fail(e, 404, "not_found"); }
  if (g(user, "deleted_at") && user.id !== gate.user.id) return fail(e, 404, "not_found");
  return e.json(200, publicUser(plainUser(user)));
});

route("GET", "/api/users/{id}/reviews", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const id = e.request.pathValue("id");
  if (!idOk(id)) return fail(e, 404, "not_found");
  const role = e.requestInfo().query.role;
  let filter = "target = {:id} && status = 'published'";
  const params = { id: id };
  if (role === "as_customer" || role === "as_executor") {
    filter += " && role = {:role}";
    params.role = role;
  }
  const rows = $app.findRecordsByFilter("reviews", filter, "-created", 50, 0, params);
  const items = [];
  for (let i = 0; i < rows.length; i++) {
    let author = null;
    try { author = publicUser(plainUser($app.findRecordById("users", g(rows[i], "author")))); } catch (err) { author = null; }
    items.push({
      id: rows[i].id,
      rating: g(rows[i], "rating"),
      text: g(rows[i], "text"),
      role: g(rows[i], "role"),
      photos: fileUrls("reviews", rows[i], "photos"),
      created: g(rows[i], "created"),
      author: author,
    });
  }
  return e.json(200, { items: items });
});

route("GET", "/api/users/{id}/completed", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const id = e.request.pathValue("id");
  const role = e.requestInfo().query.role === "as_executor" ? "as_executor" : "as_customer";
  const rows = $app.findRecordsByFilter("deals", "status = 'confirmed' && (owner = {:id} || counterparty = {:id})", "-confirmed_at", 50, 0, { id: id });
  const items = [];
  for (let i = 0; i < rows.length; i++) {
    let listing;
    try { listing = $app.findRecordById("listings", g(rows[i], "listing")); } catch (err) { continue; }
    const executor = g(listing, "kind") === "service" ? g(rows[i], "owner") === id : g(rows[i], "counterparty") === id;
    if (role === "as_executor" && !executor) continue;
    if (role === "as_customer" && executor) continue;
    items.push({ id: listing.id, title: g(listing, "title"), city: g(listing, "city"), kind: g(listing, "kind") });
  }
  return e.json(200, { items: items });
});

route("POST", "/api/reports", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const today = $app.findRecordsByFilter("reports", "reporter = {:id} && created >= {:from}", "", constants.REPORTS_PER_DAY, 0, { id: gate.user.id, from: since });
  if (today.length >= constants.REPORTS_PER_DAY) return fail(e, 429, "rate_limited");
  const body = bodyOf(e);
  const targetType = body.targetType;
  if (["listing", "user", "review"].indexOf(targetType) === -1 || !idOk(body.targetId)) return fail(e, 400, "validation");
  const reason = String(body.reason || "").trim();
  if (charLength(reason) < 3 || charLength(reason) > 500) return fail(e, 400, "validation");
  const rec = new Record($app.findCollectionByNameOrId("reports"));
  rec.set("reporter", gate.user.id);
  rec.set("target_type", targetType);
  rec.set("target_id", body.targetId);
  rec.set("reason", reason);
  rec.set("status", "open");
  $app.save(rec);
  if (targetType === "listing") {
    const open = $app.findRecordsByFilter("reports", "target_type = 'listing' && target_id = {:id} && status = 'open'", "", 10, 0, { id: body.targetId });
    if (open.length >= constants.REPORTS_AUTOHIDE) {
      try {
        const listing = $app.findRecordById("listings", body.targetId);
        listing.set("status", "moderation");
        listing.set("feed_hidden", true);
        listing.set("moderation_note", "reports");
        $app.save(listing);
      } catch (err) { /* missing */ }
    }
  }
  audit(gate.user.id, "report.create", { targetType: targetType, targetId: body.targetId }, clientHash(e));
  return e.json(201, { ok: true });
});

route("POST", "/api/blocks", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const id = bodyOf(e).userId;
  if (!idOk(id) || id === gate.user.id) return fail(e, 400, "validation");
  const existing = $app.findRecordsByFilter("blocks", "user = {:u} && blocked_user = {:b}", "", 1, 0, { u: gate.user.id, b: id });
  if (!existing.length) {
    const rec = new Record($app.findCollectionByNameOrId("blocks"));
    rec.set("user", gate.user.id);
    rec.set("blocked_user", id);
    $app.save(rec);
  }
  audit(gate.user.id, "user.block", { userId: id }, clientHash(e));
  return e.json(200, { ok: true });
});

route("GET", "/api/me/blocks", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const rows = $app.findRecordsByFilter("blocks", "user = {:id}", "-created", 100, 0, { id: gate.user.id });
  const items = [];
  for (let i = 0; i < rows.length; i++) {
    try { items.push(publicUser(plainUser($app.findRecordById("users", g(rows[i], "blocked_user"))))); } catch (err) { /* skip */ }
  }
  return e.json(200, { items: items });
});

route("DELETE", "/api/blocks/{id}", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const id = e.request.pathValue("id");
  if (!idOk(id)) return fail(e, 404, "not_found");
  const rows = $app.findRecordsByFilter("blocks", "user = {:u} && blocked_user = {:b}", "", 1, 0, { u: gate.user.id, b: id });
  if (rows.length) $app.delete(rows[0]);
  return e.json(200, { ok: true });
});

route("POST", "/api/subscription/checkout", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  if (!guardLimit(e, "pay:" + gate.user.id, 5, 60 * 1000)) return fail(e, 429, "rate_limited");
  const body = bodyOf(e);
  const plan = body.plan;
  const provider = body.provider === "stars" ? "stars" : (body.provider === "yookassa" ? "yookassa" : "");
  const plans = loadSettings().plans || {};
  if (!provider || !plans[plan]) return fail(e, 400, "validation");
  const amount = provider === "stars" ? Number(plans[plan].stars) : Number(plans[plan].rubMinor);
  const currency = provider === "stars" ? "XTR" : "RUB";
  if (!amount) return fail(e, 400, "validation");
  const payment = new Record($app.findCollectionByNameOrId("payments"));
  payment.set("user", gate.user.id);
  payment.set("plan", plan);
  payment.set("amount_minor", amount);
  payment.set("currency", currency);
  payment.set("provider", provider);
  payment.set("provider_payment_id", "local_" + $security.randomString(24));
  payment.set("status", "pending");
  $app.save(payment);
  if (provider === "yookassa") {
    const shop = env("YOOKASSA_SHOP_ID");
    const secret = env("YOOKASSA_SECRET_KEY");
    if (!shop || !secret) return fail(e, 500, "server_misconfigured");
    const res = $http.send({
      url: "https://api.yookassa.ru/v3/payments",
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Basic " + basicAuth(shop, secret),
        "Idempotence-Key": payment.id,
      },
      body: JSON.stringify({
        amount: { value: (amount / 100).toFixed(2), currency: "RUB" },
        capture: true,
        confirmation: { type: "redirect", return_url: (env("APP_URL") || "") + "/settings/subscription" },
        description: "Подписка СпецТехника " + plan,
        metadata: { payment_id: payment.id, user_id: gate.user.id },
      }),
      timeout: 20,
    });
    if (!res.json || !res.json.id) {
      payment.set("status", "failed");
      $app.save(payment);
      return fail(e, 502, "payment_failed");
    }
    payment.set("provider_payment_id", res.json.id);
    $app.save(payment);
    audit(gate.user.id, "payment.checkout", { id: payment.id, provider: provider }, clientHash(e));
    return e.json(200, { paymentId: payment.id, url: res.json.confirmation && res.json.confirmation.confirmation_url });
  }
  const tg = env("TG_BOT_TOKEN");
  if (!tg) return fail(e, 500, "server_misconfigured");
  const res = $http.send({
    url: "https://api.telegram.org/bot" + tg + "/createInvoiceLink",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: "Подписка СпецТехника",
      description: plans[plan].title || plan,
      payload: payment.id,
      currency: "XTR",
      prices: [{ label: plans[plan].title || plan, amount: amount }],
    }),
    timeout: 20,
  });
  if (!res.json || !res.json.ok) {
    payment.set("status", "failed");
    $app.save(payment);
    return fail(e, 502, "payment_failed");
  }
  audit(gate.user.id, "payment.checkout", { id: payment.id, provider: provider }, clientHash(e));
  return e.json(200, { paymentId: payment.id, url: res.json.result });
});

function applySucceeded(payment, event) {
  const user = $app.findRecordById("users", g(payment, "user"));
  const decision = evaluatePaymentEvent({
    user: g(payment, "user"),
    provider: g(payment, "provider"),
    amount_minor: g(payment, "amount_minor"),
    currency: g(payment, "currency"),
    plan: g(payment, "plan"),
    status: g(payment, "status"),
  }, {
    provider: event.provider,
    userId: g(payment, "user"),
    amountMinor: event.amountMinor,
    currency: event.currency,
    status: event.status,
    now: Date.now(),
    currentUntil: ms(g(user, "subscription_until")),
  });
  if (!decision.ok) return decision;
  if (decision.duplicate) return decision;
  if (decision.next === "succeeded") {
    payment.set("status", "succeeded");
    payment.set("period_from", new Date(decision.range.from).toISOString());
    payment.set("period_to", new Date(decision.range.to).toISOString());
    user.set("subscription_until", new Date(decision.range.to).toISOString());
    $app.save(payment);
    $app.save(user);
    const listings = $app.findRecordsByFilter("listings", "author = {:id} && kind = 'service' && status = 'active'", "", 50, 0, { id: user.id });
    for (let i = 0; i < listings.length; i++) {
      listings[i].set("feed_hidden", false);
      $app.save(listings[i]);
    }
    notify(user, "Подписка продлена до " + new Date(decision.range.to).toISOString().slice(0, 10) + ".");
    audit(user.id, "payment.succeeded", { id: payment.id }, "");
  } else {
    payment.set("status", decision.next);
    $app.save(payment);
  }
  return decision;
}

route("POST", "/api/webhooks/payments", (e) => {
  const body = bodyOf(e);
  const object = body.object || body;
  const providerId = object.id;
  if (!providerId) return fail(e, 400, "validation");
  const shop = env("YOOKASSA_SHOP_ID");
  const secret = env("YOOKASSA_SECRET_KEY");
  if (!shop || !secret) return fail(e, 500, "server_misconfigured");
  const res = $http.send({
    url: "https://api.yookassa.ru/v3/payments/" + encodeURIComponent(providerId),
    method: "GET",
    headers: { "Authorization": "Basic " + basicAuth(shop, secret) },
    timeout: 20,
  });
  const paymentInfo = res.json || {};
  if (!paymentInfo.id) return fail(e, 401, "bad_signature");
  const rows = $app.findRecordsByFilter("payments", "provider_payment_id = {:id}", "", 1, 0, { id: paymentInfo.id });
  if (!rows.length) return fail(e, 404, "not_found");
  const meta = paymentInfo.metadata || {};
  if (String(meta.user_id || "") !== g(rows[0], "user")) return fail(e, 400, "user");
  const amountMinor = Math.round(Number(paymentInfo.amount && paymentInfo.amount.value) * 100);
  applySucceeded(rows[0], {
    provider: "yookassa",
    amountMinor: amountMinor,
    currency: paymentInfo.amount && paymentInfo.amount.currency,
    status: paymentInfo.status === "succeeded" ? "succeeded" : paymentInfo.status,
  });
  return e.json(200, { ok: true });
});

route("POST", "/api/webhooks/tg", (e) => {
  const secret = env("TG_WEBHOOK_SECRET");
  if (!secret || !timingSafeEqual(header(e, "X-Telegram-Bot-Api-Secret-Token"), secret)) return fail(e, 401, "bad_signature");
  const body = bodyOf(e);
  if (body.pre_checkout_query) {
    const token = env("TG_BOT_TOKEN");
    if (token) {
      $http.send({
        url: "https://api.telegram.org/bot" + token + "/answerPreCheckoutQuery",
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pre_checkout_query_id: body.pre_checkout_query.id, ok: true }),
        timeout: 10,
      });
    }
    return e.json(200, { ok: true });
  }
  const success = body.message && body.message.successful_payment;
  if (!success) return e.json(200, { ok: true });
  const rows = $app.findRecordsByFilter("payments", "id = {:id}", "", 1, 0, { id: success.invoice_payload });
  if (!rows.length) return e.json(200, { ok: true });
  applySucceeded(rows[0], {
    provider: "stars",
    amountMinor: Number(success.total_amount),
    currency: success.currency,
    status: "succeeded",
  });
  return e.json(200, { ok: true });
});

route("POST", "/api/webhooks/max", (e) => {
  const secret = env("MAX_WEBHOOK_SECRET");
  if (!secret || !timingSafeEqual(header(e, "X-Max-Bot-Api-Secret"), secret)) return fail(e, 401, "bad_signature");
  audit("", "webhook.max", { type: bodyOf(e).update_type || "" }, clientHash(e));
  return e.json(200, { ok: true });
});

route("GET", "/api/media/{collection}/{id}/{name}", (e) => {
  const gate = requireUser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const collection = e.request.pathValue("collection");
  const id = e.request.pathValue("id");
  const name = e.request.pathValue("name");
  if (["listings", "users", "reviews"].indexOf(collection) === -1 || !idOk(id) || !/^[A-Za-z0-9_.-]+$/.test(name)) {
    return fail(e, 404, "not_found");
  }
  let rec;
  try { rec = $app.findRecordById(collection, id); } catch (err) { return fail(e, 404, "not_found"); }
  const value = g(rec, collection === "users" ? "avatar" : "photos");
  const names = Array.isArray(value) ? value : [value];
  if (names.indexOf(name) === -1) return fail(e, 404, "not_found");
  const fsys = $app.newFilesystem();
  try {
    const reader = fsys.getReader(rec.baseFilesPath() + "/" + name);
    const bytes = toBytes(reader);
    if (reader.close) reader.close();
    const detected = detectImage(bytes);
    return e.blob(200, detected.mime || "application/octet-stream", bytes);
  } finally {
    fsys.close();
  }
});

route("GET", "/api/admin/moderation", (e) => {
  const gate = requireSuperuser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const rows = $app.findRecordsByFilter("listings", "status = 'moderation'", "created", 50, 0);
  const items = [];
  for (let i = 0; i < rows.length; i++) items.push(listingDto(rows[i], null, true));
  return e.json(200, { items: items });
});

route("POST", "/api/admin/listings/{id}/moderate", (e) => {
  const gate = requireSuperuser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const id = e.request.pathValue("id");
  const body = bodyOf(e);
  if (!idOk(id) || (body.status !== "active" && body.status !== "rejected")) return fail(e, 400, "validation");
  const rec = $app.findRecordById("listings", id);
  rec.set("status", body.status);
  rec.set("feed_hidden", body.status !== "active");
  rec.set("moderation_note", String(body.note || "").slice(0, 300));
  $app.save(rec);
  audit("superuser", "listing.moderate", { id: id, status: body.status }, clientHash(e));
  return e.json(200, { ok: true });
});

route("POST", "/api/admin/users/{id}/ban", (e) => {
  const gate = requireSuperuser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const user = $app.findRecordById("users", e.request.pathValue("id"));
  const body = bodyOf(e);
  user.set("is_banned", Boolean(body.banned));
  user.set("ban_reason", String(body.reason || "").slice(0, 300));
  if (body.manualReview != null) user.set("manual_review", Boolean(body.manualReview));
  $app.save(user);
  audit("superuser", "user.ban", { id: user.id, banned: Boolean(body.banned) }, clientHash(e));
  return e.json(200, { ok: true });
});

route("POST", "/api/admin/users/{id}/bonus", (e) => {
  const gate = requireSuperuser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const user = $app.findRecordById("users", e.request.pathValue("id"));
  const delta = Number(bodyOf(e).delta);
  if (!Number.isInteger(delta) || delta < -10 || delta > 10) return fail(e, 400, "validation");
  user.set("bonus_slots", Math.max(0, (g(user, "bonus_slots") || 0) + delta));
  $app.save(user);
  audit("superuser", "user.bonus", { id: user.id, delta: delta }, clientHash(e));
  return e.json(200, { bonusSlots: g(user, "bonus_slots") });
});

route("GET", "/api/admin/reports", (e) => {
  const gate = requireSuperuser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const rows = $app.findRecordsByFilter("reports", "status = 'open'", "created", 50, 0);
  const items = [];
  for (let i = 0; i < rows.length; i++) {
    items.push({
      id: rows[i].id,
      targetType: g(rows[i], "target_type"),
      targetId: g(rows[i], "target_id"),
      reason: g(rows[i], "reason"),
      created: g(rows[i], "created"),
    });
  }
  return e.json(200, { items: items });
});

route("GET", "/api/admin/audit", (e) => {
  const gate = requireSuperuser(e);
  if (gate.error) return fail(e, gate.error[0], gate.error[1]);
  const rows = $app.findRecordsByFilter("audit_log", "id != ''", "-created", 50, 0);
  const items = [];
  for (let i = 0; i < rows.length; i++) {
    items.push({ id: rows[i].id, actor: g(rows[i], "actor"), action: g(rows[i], "action"), meta: g(rows[i], "meta"), created: g(rows[i], "created") });
  }
  return e.json(200, { items: items });
});

function grantDueBonuses() {
  const now = new Date().toISOString();
  const rows = $app.findRecordsByFilter(
    "reviews",
    "status = 'published' && bonus_granted = 0 && bonus_eligible_at != '' && bonus_eligible_at <= {:now}",
    "",
    100,
    0,
    { now: now },
  );
  for (let i = 0; i < rows.length; i++) {
    const text = g(rows[i], "text") || "";
    const photos = g(rows[i], "photos");
    const count = Array.isArray(photos) ? photos.length : (photos ? 1 : 0);
    const { bonusAmount } = require(`${__hooks}/lib/reviews.js`);
    const amount = bonusAmount(text, count);
    if (!amount) {
      rows[i].set("bonus_eligible_at", "");
      $app.save(rows[i]);
      continue;
    }
    const author = $app.findRecordById("users", g(rows[i], "author"));
    const since = new Date(bonusWindowStart(Date.now())).toISOString();
    const prior = $app.findRecordsByFilter("reviews", "author = {:a} && created >= {:from} && bonus_granted > 0", "", 20, 0, { a: author.id, from: since });
    let sum = 0;
    for (let j = 0; j < prior.length; j++) sum += g(prior[j], "bonus_granted") || 0;
    if (sum >= constants.BONUS_CAP_30D || g(author, "manual_review")) {
      rows[i].set("bonus_eligible_at", "");
      $app.save(rows[i]);
      continue;
    }
    rows[i].set("bonus_granted", amount);
    rows[i].set("bonus_eligible_at", "");
    author.set("bonus_slots", (g(author, "bonus_slots") || 0) + amount);
    $app.save(rows[i]);
    $app.save(author);
    audit(author.id, "bonus.grant", { review: rows[i].id, amount: amount }, "");
  }
}

function runMaintenance() {
  const nowIso = new Date().toISOString();
  const expired = $app.findRecordsByFilter("listings", "status = 'active' && expires_at != '' && expires_at <= {:now}", "", 200, 0, { now: nowIso });
  for (let i = 0; i < expired.length; i++) {
    expired[i].set("status", "expired");
    expired[i].set("feed_hidden", true);
    $app.save(expired[i]);
  }
  const services = $app.findRecordsByFilter("listings", "kind = 'service' && status = 'active'", "", 200, 0);
  for (let i = 0; i < services.length; i++) {
    try {
      const author = $app.findRecordById("users", g(services[i], "author"));
      const visible = serviceVisible(plainUser(author), Date.now());
      if (Boolean(g(services[i], "feed_hidden")) === visible) {
        services[i].set("feed_hidden", !visible);
        $app.save(services[i]);
      }
    } catch (err) { /* skip */ }
  }
  grantDueBonuses();
  const oldViews = $app.findRecordsByFilter("listing_views", "created <= {:old}", "", 200, 0, {
    old: new Date(Date.now() - constants.VIEWS_RETENTION_MS).toISOString(),
  });
  for (let i = 0; i < oldViews.length; i++) $app.delete(oldViews[i]);
  const oldReplay = $app.findRecordsByFilter("auth_replays", "expires_at <= {:now}", "", 200, 0, { now: nowIso });
  for (let i = 0; i < oldReplay.length; i++) $app.delete(oldReplay[i]);
}

function runReminders() {
    const users = $app.findRecordsByFilter("users", "deleted_at = '' && is_banned = false", "", 200, 0);
    const now = Date.now();
    for (let i = 0; i < users.length; i++) {
      const settings = g(users[i], "settings") || {};
      if (settings.notifications && settings.notifications.subscription === false) continue;
      const marks = settings.marks || {};
      const trial = ms(g(users[i], "trial_until"));
      const sub = ms(g(users[i], "subscription_until"));
      const soon = 3 * 24 * 3600 * 1000;
      if (trial && trial > now && trial - now < soon && !marks.trial3) {
        notify(users[i], "Пробный период исполнителя заканчивается через несколько дней.");
        marks.trial3 = true;
      }
      if (sub && sub > now && sub - now < soon && !marks.sub3) {
        notify(users[i], "Подписка заканчивается через 3 дня.");
        marks.sub3 = true;
      }
      if (sub && sub <= now && sub > now - 24 * 3600 * 1000 && !marks.sub0) {
        notify(users[i], "Подписка закончилась. Заявки исполнителя скрыты из выдачи.");
        marks.sub0 = true;
      }
      settings.marks = marks;
      users[i].set("settings", settings);
      $app.save(users[i]);
    }
    const pending = $app.findRecordsByFilter("deals", "status = 'pending'", "", 100, 0);
    for (let i = 0; i < pending.length; i++) {
      if (Date.now() - ms(g(pending[i], "created")) < 3 * 24 * 3600 * 1000) continue;
      try {
        notify($app.findRecordById("users", g(pending[i], "counterparty")), "Напоминание: подтвердите сделку или отклоните её.");
      } catch (err) { /* skip */ }
    }
}

function runRings() {
    const rows = $app.findRecordsByFilter("reviews", "created >= {:from}", "", 500, 0, {
      from: new Date(Date.now() - 90 * 24 * 3600 * 1000).toISOString(),
    });
    const edges = [];
    for (let i = 0; i < rows.length; i++) edges.push([g(rows[i], "author"), g(rows[i], "target")]);
    const members = findRingMembers(edges);
    for (let i = 0; i < members.length; i++) {
      try {
        const user = $app.findRecordById("users", members[i]);
        if (!g(user, "manual_review")) {
          user.set("manual_review", true);
          $app.save(user);
          audit(user.id, "fraud.ring_cron", {}, "");
        }
      } catch (err) { /* skip */ }
    }
    const burst = $app.findRecordsByFilter("contacts", "created >= {:from}", "", 400, 0, {
      from: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
    });
    const counts = {};
    for (let i = 0; i < burst.length; i++) {
      const id = g(burst[i], "from_user");
      counts[id] = (counts[id] || 0) + 1;
    }
    const ids = Object.keys(counts);
    for (let i = 0; i < ids.length; i++) {
      if (counts[ids[i]] >= 15) audit(ids[i], "fraud.contact_burst", { count: counts[ids[i]] }, "");
    }
}

function runBackup() {
  const script = env("BACKUP_SCRIPT");
  if (!script) return;
  $os.cmd("sh", script).output();
}

module.exports = { routeList: routeList, dispatch: __stDispatch };
