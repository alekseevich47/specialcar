"use strict";

const { CONTACT_MIN_ACCOUNT_MS, CONTACTS_PER_DAY, NEW_ACCOUNT_CONTACTS_PER_DAY } = require("./constants");
const { ms, isNewAccount } = require("./quota");

function evaluateContact(input) {
  const now = input.now;
  const from = input.fromUser;
  if (!from || from.is_banned || from.deleted_at) return { ok: false, code: "banned" };
  if (!input.listing || input.listing.status !== "active" || input.listing.feed_hidden) {
    return { ok: false, code: "not_found" };
  }
  if (input.listing.author === from.id) return { ok: false, code: "self_contact" };
  if (input.blocked) return { ok: false, code: "blocked" };
  if (now - ms(from.created) < CONTACT_MIN_ACCOUNT_MS) {
    return { ok: false, code: "account_too_new" };
  }
  if (input.existing) return { ok: true, increment: false, already: true };
  const cap = isNewAccount(from, now) ? NEW_ACCOUNT_CONTACTS_PER_DAY : CONTACTS_PER_DAY;
  if ((Number(input.contactsToday) || 0) >= cap) return { ok: false, code: "contact_limit" };
  return { ok: true, increment: true, already: false };
}

function contactLink(platform, user) {
  const username = String(user.username || "").replace(/^@/, "");
  if (platform === "tg") {
    if (username) return { url: "https://t.me/" + username, fallback: false };
    return { url: "", fallback: true };
  }
  if (platform === "max") {
    if (username) return { url: "https://max.ru/" + username, fallback: false };
    return { url: "", fallback: true };
  }
  return { url: "", fallback: true };
}

module.exports = { evaluateContact, contactLink };
