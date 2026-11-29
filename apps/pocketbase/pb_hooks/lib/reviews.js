"use strict";

const {
  REVIEW_MIN_CHARS,
  REVIEW_EXT_CHARS,
  REVIEW_MIN_ACCOUNT_MS,
  PAIR_WINDOW_MS,
  BONUS_CAP_30D,
  BONUS_DELAY_MS,
  CUSTOMER_WINDOW_MS,
  RATING_WEIGHT_FULL,
  RATING_WEIGHT_NEW,
  RATING_FULL_AGE_MS,
} = require("./constants");
const { charLength } = require("./text");
const { ms } = require("./quota");
const { moderateText } = require("./moderation");

function reviewWeight(user, now) {
  if (!user) return 0;
  const age = now - ms(user.created);
  if (user.is_verified || age >= RATING_FULL_AGE_MS) return RATING_WEIGHT_FULL;
  if (age >= REVIEW_MIN_ACCOUNT_MS) return RATING_WEIGHT_NEW;
  return 0;
}

function bonusAmount(text, photoCount) {
  const len = charLength(String(text || "").trim());
  if (len >= REVIEW_EXT_CHARS && photoCount >= 1) return 2;
  if (len >= REVIEW_MIN_CHARS) return 1;
  return 0;
}

function evaluateReview(input) {
  const deal = input.deal;
  const author = input.author;
  const target = input.target;
  const now = input.now;
  if (!deal || deal.status !== "confirmed") return { ok: false, code: "deal_not_confirmed" };
  if (!author || author.is_banned) return { ok: false, code: "banned" };
  if (author.id !== deal.owner && author.id !== deal.counterparty) {
    return { ok: false, code: "forbidden" };
  }
  if (!target || target.id === author.id) return { ok: false, code: "self_review" };
  if (target.id !== deal.owner && target.id !== deal.counterparty) {
    return { ok: false, code: "forbidden" };
  }
  if (input.existing) return { ok: false, code: "duplicate_review" };
  if (now - ms(author.created) < REVIEW_MIN_ACCOUNT_MS || now - ms(target.created) < REVIEW_MIN_ACCOUNT_MS) {
    return { ok: false, code: "account_too_new" };
  }
  const rating = Number(input.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return { ok: false, code: "validation" };
  }
  const text = String(input.text || "").trim();
  if (charLength(text) < REVIEW_MIN_CHARS) return { ok: false, code: "review_too_short" };
  const mod = moderateText(text + " " + (input.extra || ""), input.stopWords || []);
  if (!mod.ok) return { ok: false, code: "contacts_forbidden" };
  if (input.pairRecent) return { ok: false, code: "pair_cooldown" };

  let status = "published";
  let grant = bonusAmount(text, Number(input.photoCount) || 0);
  const reasons = [];
  if (mod.stopWords.length) {
    status = "moderation";
    grant = 0;
    reasons.push("stop_word");
  }
  if (input.inRing || author.manual_review || target.manual_review) {
    status = "moderation";
    grant = 0;
    reasons.push("ring_or_manual");
  }
  const role = author.id === deal.owner
    ? (input.listingKind === "service" ? "as_customer" : "as_customer")
    : "as_executor";
  // Owner of an order is the customer. Owner of a service listing is the executor.
  const authorRole = author.id === deal.owner
    ? (input.listingKind === "service" ? "as_executor" : "as_customer")
    : (input.listingKind === "service" ? "as_customer" : "as_executor");

  if (grant > 0 && (Number(input.bonusesInWindow) || 0) >= BONUS_CAP_30D) {
    grant = 0;
    reasons.push("bonus_cap");
  }
  const trusted = Boolean(author.is_verified);
  const bonusNow = status === "published" && grant > 0 && trusted ? grant : 0;
  const bonusLater = status === "published" && grant > 0 && !trusted ? grant : 0;
  return {
    ok: true,
    status,
    rating,
    text,
    role: authorRole,
    weight: reviewWeight(author, now),
    bonusNow,
    bonusLater,
    bonusEligibleAt: bonusLater ? new Date(now + BONUS_DELAY_MS).toISOString() : "",
    reasons,
    unusedRole: role,
  };
}

function weightedRating(rows) {
  let sum = 0;
  let weight = 0;
  let count = 0;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.status !== "published") continue;
    const w = Number(row.weight) || 0;
    if (w <= 0) continue;
    sum += Number(row.rating) * w;
    weight += w;
    count++;
  }
  if (count === 0 || weight === 0) return { avg: 0, count: 0 };
  return { avg: Math.round((sum / weight) * 10) / 10, count };
}

function pairWindowStart(now) {
  return now - PAIR_WINDOW_MS;
}

function bonusWindowStart(now) {
  return now - CUSTOMER_WINDOW_MS;
}

module.exports = { evaluateReview, reviewWeight, bonusAmount, weightedRating, pairWindowStart, bonusWindowStart };
