/**
 * Walks auth → listing → contact → deal → review against a running PocketBase.
 * Requires ALLOW_DEV_AUTH=1 and a superuser from PB_ADMIN_EMAIL / PB_ADMIN_PASSWORD.
 */
const base = process.env.PB_URL || "http://127.0.0.1:8090";

async function call(path, opts = {}) {
  const response = await fetch(base + path, opts);
  const text = await response.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { status: response.status, body };
}

function authHeaders(token) {
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

const customer = await call("/api/auth/messenger", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ platform: "tg", devLogin: "customer", devMature: true }),
});
const executor = await call("/api/auth/messenger", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ platform: "tg", devLogin: "executor", devMature: true }),
});
if (!customer.body?.token || !executor.body?.token) {
  console.error("dev auth failed", customer.status, executor.status);
  process.exit(1);
}

const created = await call("/api/listings", {
  method: "POST",
  headers: authHeaders(customer.body.token),
  body: JSON.stringify({
    kind: "order",
    category: "excavators",
    title: `Котлован ${Date.now()}`,
    description: "Копка котлована под фундамент, одна смена, грунт суглинок.",
    city: "Новосибирск",
    priceType: "negotiable",
    price: 0,
  }),
});
if (created.status !== 201) {
  console.error("create failed", created.status, created.body);
  process.exit(1);
}

let listingId = created.body.id;
if (created.body.status === "moderation") {
  const su = await call("/api/collections/_superusers/auth-with-password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      identity: process.env.PB_ADMIN_EMAIL,
      password: process.env.PB_ADMIN_PASSWORD,
    }),
  });
  const moderated = await call(`/api/admin/listings/${listingId}/moderate`, {
    method: "POST",
    headers: authHeaders(su.body.token),
    body: JSON.stringify({ status: "active" }),
  });
  if (moderated.status !== 200) {
    console.error("moderate failed", moderated.body);
    process.exit(1);
  }
}

const contact = await call(`/api/listings/${listingId}/contact`, {
  method: "POST",
  headers: authHeaders(executor.body.token),
});
const deal = await call("/api/deals", {
  method: "POST",
  headers: authHeaders(customer.body.token),
  body: JSON.stringify({ listingId, counterpartyId: executor.body.user.id }),
});
const confirmed = await call(`/api/deals/${deal.body.id}/confirm`, {
  method: "POST",
  headers: authHeaders(executor.body.token),
});
const review = await call("/api/reviews", {
  method: "POST",
  headers: authHeaders(customer.body.token),
  body: JSON.stringify({
    dealId: deal.body.id,
    rating: 5,
    text: "Экскаватор приехал вовремя, котлован выкопали ровно и без простоев на площадке.",
  }),
});
const closed = await call("/api/collections/listings/records");
console.log(JSON.stringify({
  create: created.status,
  contact: contact.body,
  deal: deal.status,
  confirmed: confirmed.body,
  review: review.body,
  directCollection: closed.status,
}, null, 2));
if (contact.status !== 200 || deal.status !== 201 || confirmed.status !== 200 || review.status !== 201 || closed.status !== 403) {
  process.exit(1);
}
