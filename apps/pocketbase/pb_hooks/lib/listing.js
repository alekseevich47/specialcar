"use strict";

const { TITLE_MAX, DESCRIPTION_MAX, PHOTOS_MAX, PRICE_TYPES, KINDS } = require("./constants");
const { charLength, normalizeText } = require("./text");
const { sha256Hex } = require("./crypto");
const { moderateText } = require("./moderation");

function contentHash(authorId, categorySlug, title, description) {
  const base = [
    authorId,
    categorySlug,
    normalizeText(title),
    normalizeText(description),
  ].join("|");
  return sha256Hex(base);
}

function validateListingInput(input, categories) {
  const errors = [];
  if (KINDS.indexOf(input.kind) === -1) errors.push("kind");
  if (!input.category || categories.indexOf(input.category) === -1) errors.push("category");
  const title = String(input.title || "").trim();
  const description = String(input.description || "").trim();
  if (!title || charLength(title) > TITLE_MAX) errors.push("title");
  if (!description || charLength(description) > DESCRIPTION_MAX) errors.push("description");
  const city = String(input.city || "").trim();
  if (!city || charLength(city) > 80) errors.push("city");
  if (PRICE_TYPES.indexOf(input.priceType) === -1) errors.push("priceType");
  const price = input.priceType === "negotiable" ? 0 : Number(input.price);
  if (input.priceType !== "negotiable" && (!Number.isFinite(price) || price < 0 || price > 1000000000)) {
    errors.push("price");
  }
  const photos = Number(input.photoCount) || 0;
  if (photos < 0 || photos > PHOTOS_MAX) errors.push("photos");
  if (input.kind === "service") {
    const radius = Number(input.radiusKm);
    if (!Number.isFinite(radius) || radius < 0 || radius > 2000) errors.push("radiusKm");
  }
  if (input.lat != null && input.lat !== "") {
    const lat = Number(input.lat);
    const lng = Number(input.lng);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      errors.push("geo");
    }
  }
  return { ok: errors.length === 0, errors, title, description, city, price: input.priceType === "negotiable" ? 0 : price };
}

function listingModeration(input, stopWords, freshAccount) {
  const blob = [input.title, input.description, input.city, JSON.stringify(input.params || {})].join("\n");
  const mod = moderateText(blob, stopWords);
  if (!mod.ok) return { ok: false, code: "contacts_forbidden", reasons: mod.reasons };
  if (freshAccount || mod.stopWords.length) {
    return { ok: true, status: "moderation", note: freshAccount ? "new_account" : "stop_word" };
  }
  return { ok: true, status: "active", note: "" };
}

const SIGNIFICANT = ["title", "description", "category", "price", "priceType", "city", "params", "photos"];

function significantChange(prev, next) {
  for (let i = 0; i < SIGNIFICANT.length; i++) {
    const key = SIGNIFICANT[i];
    if (JSON.stringify(prev[key] == null ? "" : prev[key]) !== JSON.stringify(next[key] == null ? "" : next[key])) {
      return true;
    }
  }
  return false;
}

function encodeCursor(created, id) {
  return encodeURIComponent(String(created) + "|" + String(id));
}

function decodeCursor(cursor) {
  if (!cursor) return null;
  let raw = "";
  try {
    raw = decodeURIComponent(String(cursor));
  } catch (err) {
    return null;
  }
  const sep = raw.lastIndexOf("|");
  if (sep <= 0) return null;
  const created = raw.slice(0, sep);
  const id = raw.slice(sep + 1);
  if (!/^[a-z0-9]{15}$/.test(id) || !created) return null;
  return { created, id };
}

module.exports = {
  contentHash,
  validateListingInput,
  listingModeration,
  significantChange,
  encodeCursor,
  decodeCursor,
};
