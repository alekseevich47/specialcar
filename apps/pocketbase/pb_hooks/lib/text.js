"use strict";

function normalizeText(value) {
  return String(value || "")
    .replace(/\u0451/g, "\u0435")
    .replace(/\u0401/g, "\u0435")
    .toLowerCase()
    .replace(/[\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function charLength(value) {
  return Array.from(String(value || "")).length;
}

function digitsOnly(value) {
  return String(value || "").replace(/\D+/g, "");
}

module.exports = { normalizeText, charLength, digitsOnly };
