"use strict";

const { sha256Hex } = require("./crypto");

function phoneHash(phone, salt) {
  const digits = String(phone || "").replace(/\D+/g, "");
  if (digits.length < 10) return "";
  const normalized = digits.length === 11 && (digits[0] === "8" || digits[0] === "7")
    ? "7" + digits.slice(1)
    : digits;
  return sha256Hex(String(salt || "") + "|" + normalized);
}

function anonymizeUser(user, nowIso) {
  return {
    name: "",
    username: "",
    avatar: "",
    city: "",
    about: "",
    phone: "",
    phone_hash: user.phone_hash || "",
    emailVisibility: false,
    deleted_at: nowIso,
    consent_at: "",
    settings: {},
  };
}

module.exports = { phoneHash, anonymizeUser };
