"use strict";

const { PLANS } = require("./constants");

function addMonths(fromMs, months) {
  const date = new Date(fromMs);
  const day = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() + months);
  if (date.getUTCDate() < day) date.setUTCDate(0);
  return date.getTime();
}

function subscriptionRange(currentUntil, now, plan) {
  const spec = PLANS[plan];
  if (!spec) return null;
  const start = currentUntil && currentUntil > now ? currentUntil : now;
  return { from: start, to: addMonths(start, spec.months) };
}

/**
 * A provider event is applied only when amount, currency and user match the
 * pending row. A repeated delivery of the same succeeded payment is a no-op.
 */
function evaluatePaymentEvent(payment, event) {
  if (!payment) return { ok: false, code: "not_found" };
  if (payment.provider !== event.provider) return { ok: false, code: "provider" };
  if (String(payment.user) !== String(event.userId)) return { ok: false, code: "user" };
  if (Number(payment.amount_minor) !== Number(event.amountMinor)) return { ok: false, code: "amount" };
  if (payment.currency !== event.currency) return { ok: false, code: "currency" };
  if (payment.status === "succeeded") return { ok: true, duplicate: true };
  if (event.status !== "succeeded") return { ok: true, duplicate: false, next: event.status === "canceled" ? "canceled" : "failed" };
  const range = subscriptionRange(event.currentUntil || 0, event.now, payment.plan);
  if (!range) return { ok: false, code: "plan" };
  return { ok: true, duplicate: false, next: "succeeded", range };
}

module.exports = { addMonths, subscriptionRange, evaluatePaymentEvent };
