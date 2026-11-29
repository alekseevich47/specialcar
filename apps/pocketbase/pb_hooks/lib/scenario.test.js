"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { evaluatePublish } = require("./quota");
const { evaluateContact } = require("./contact");
const { evaluateDealCreate, evaluateDealDecision } = require("./deals");
const { evaluateReview } = require("./reviews");
const { validateListingInput, listingModeration, contentHash } = require("./listing");

/**
 * In-memory walk of the business path:
 * create order → write button → complete → review → bonus slot.
 * Persistence is a stand-in for the PocketBase hooks, which call the same rules.
 */
test("scenario: order, contact, deal, review, bonus", () => {
  const now = Date.UTC(2026, 10, 1);
  const day = 24 * 60 * 60 * 1000;
  const customer = {
    id: "customer0000001",
    created: new Date(now - 40 * day).toISOString(),
    bonus_slots: 0,
    last_customer_publish_at: "",
    is_banned: false,
    is_verified: false,
  };
  const executor = {
    id: "executor0000001",
    created: new Date(now - 40 * day).toISOString(),
    is_banned: false,
    is_verified: true,
  };

  const input = {
    kind: "order",
    category: "excavators",
    title: "Нужен экскаватор на котлован",
    description: "Копка котлована под фундамент, одна смена, грунт суглинок.",
    city: "Новосибирск",
    priceType: "negotiable",
    price: 0,
    photoCount: 1,
  };
  const validated = validateListingInput(input, ["excavators"]);
  assert.equal(validated.ok, true);
  const mod = listingModeration(validated, [], false);
  assert.equal(mod.status, "active");
  const quota = evaluatePublish({ kind: "order", now, user: customer, lastCreateAt: 0 });
  assert.equal(quota.touchMonthly, true);
  customer.last_customer_publish_at = new Date(now).toISOString();

  const listing = {
    id: "listing00000001",
    author: customer.id,
    kind: "order",
    status: "active",
    feed_hidden: false,
    contentHash: contentHash(customer.id, "excavators", validated.title, validated.description),
    contactCount: 0,
  };

  const second = evaluatePublish({ kind: "order", now: now + day, user: customer, lastCreateAt: now });
  assert.equal(second.code, "quota_exceeded");

  const click = evaluateContact({
    now: now + 2 * day,
    fromUser: executor,
    listing,
    blocked: false,
    existing: false,
    contactsToday: 0,
  });
  assert.equal(click.increment, true);
  listing.contactCount = 1;
  const again = evaluateContact({
    now: now + 2 * day + 1000,
    fromUser: executor,
    listing,
    blocked: false,
    existing: true,
    contactsToday: 1,
  });
  assert.equal(again.increment, false);

  const opened = evaluateDealCreate({
    listing,
    ownerId: customer.id,
    counterpartyId: executor.id,
    hasContact: true,
    existingOpen: false,
  });
  assert.equal(opened.nextStatus, "in_progress");
  const deal = { status: "pending", owner: customer.id, counterparty: executor.id };
  const confirmed = evaluateDealDecision({ deal, actorId: executor.id }, "confirm");
  assert.equal(confirmed.dealStatus, "confirmed");
  deal.status = confirmed.dealStatus;

  const review = evaluateReview({
    now: now + 3 * day,
    author: customer,
    target: executor,
    deal,
    listingKind: "order",
    rating: 5,
    text: "Экскаватор приехал вовремя, котлован выкопали ровно и без простоев на площадке. Кромки ровные, грунт вывезли, технику сдали чистой, оператор работал аккуратно весь день.",
    photoCount: 2,
    existing: false,
    pairRecent: false,
    bonusesInWindow: 0,
    inRing: false,
    stopWords: [],
  });
  assert.equal(review.ok, true);
  assert.equal(review.bonusLater, 2);
  customer.bonus_slots += review.bonusLater;
  const afterBonus = evaluatePublish({
    kind: "order",
    now: now + 4 * day,
    user: customer,
    lastCreateAt: now + 3 * day,
  });
  assert.equal(afterBonus.ok, true);
  assert.equal(afterBonus.consumeBonus, 1);
});
