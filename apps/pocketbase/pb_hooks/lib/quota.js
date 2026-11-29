"use strict";

const { CUSTOMER_WINDOW_MS, MAX_ACTIVE_SERVICE, NEW_ACCOUNT_MS, CREATE_COOLDOWN_MS, NEW_ACCOUNT_CREATE_COOLDOWN_MS } = require("./constants");

function ms(value) {
  if (!value) return 0;
  if (typeof value === "number") return value;
  const normalized = String(value).trim().replace(" ", "T");
  const t = Date.parse(normalized);
  return Number.isFinite(t) ? t : 0;
}

function isNewAccount(user, now) {
  return now - ms(user.created) < NEW_ACCOUNT_MS;
}

/**
 * Bonus slots are spent before the monthly customer allowance.
 * Executor trial is a single window stored on the user; the caller decides
 * whether this registration is allowed to receive it.
 */
function evaluatePublish(input) {
  const now = input.now;
  const user = input.user;
  if (!user || user.is_banned || user.deleted_at) return { ok: false, code: "banned" };
  const fresh = isNewAccount(user, now);
  const cooldown = fresh ? NEW_ACCOUNT_CREATE_COOLDOWN_MS : CREATE_COOLDOWN_MS;
  if (input.lastCreateAt && now - ms(input.lastCreateAt) < cooldown) {
    return { ok: false, code: "cooldown" };
  }
  if (input.kind === "order") {
    const slots = Number(user.bonus_slots) || 0;
    if (slots > 0) {
      return { ok: true, consumeBonus: 1, touchMonthly: false, manual: fresh };
    }
    const last = ms(user.last_customer_publish_at);
    if (!last || now - last >= CUSTOMER_WINDOW_MS) {
      return { ok: true, consumeBonus: 0, touchMonthly: true, manual: fresh };
    }
    return { ok: false, code: "quota_exceeded" };
  }
  if (input.kind === "service") {
    const trial = ms(user.trial_until) > now;
    const sub = ms(user.subscription_until) > now;
    if (!trial && !sub) return { ok: false, code: "subscription_required" };
    if ((Number(input.activeServiceCount) || 0) >= MAX_ACTIVE_SERVICE) {
      return { ok: false, code: "active_limit" };
    }
    return { ok: true, consumeBonus: 0, touchMonthly: false, manual: fresh };
  }
  return { ok: false, code: "validation" };
}

function serviceVisible(user, now) {
  if (!user || user.is_banned || user.deleted_at) return false;
  return ms(user.trial_until) > now || ms(user.subscription_until) > now;
}

function trialEnd(createdMs) {
  return new Date(createdMs + require("./constants").TRIAL_MS).toISOString();
}

module.exports = { evaluatePublish, serviceVisible, isNewAccount, trialEnd, ms };
