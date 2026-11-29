"use strict";

const { normalizeText } = require("./text");

const NUMBER_WORDS = {
  "ноль": "0", "нуль": "0", "один": "1", "одна": "1", "два": "2", "две": "2",
  "три": "3", "четыре": "4", "пять": "5", "шесть": "6", "семь": "7",
  "восемь": "8", "девять": "9",
  "zero": "0", "one": "1", "two": "2", "three": "3", "four": "4",
  "five": "5", "six": "6", "seven": "7", "eight": "8", "nine": "9",
};

function foldConfusables(value) {
  return String(value || "")
    .replace(/[\u0410\u0412\u0415\u041a\u041c\u041d\u041e\u0420\u0421\u0422\u0425]/g, (ch) => ({
      "\u0410": "a", "\u0412": "b", "\u0415": "e", "\u041a": "k", "\u041c": "m",
      "\u041d": "h", "\u041e": "o", "\u0420": "p", "\u0421": "c", "\u0422": "t", "\u0425": "x",
    }[ch] || ch))
    .replace(/[\u0430\u0435\u043e\u0440\u0441\u0443\u0445]/g, (ch) => ({
      "\u0430": "a", "\u0435": "e", "\u043e": "o", "\u0440": "p", "\u0441": "c", "\u0443": "y", "\u0445": "x",
    }[ch] || ch));
}

function wordsToDigits(value) {
  return normalizeText(value).replace(/[a-zа-я]+/g, (word) => NUMBER_WORDS[word] || word);
}

function hasPhone(value) {
  const folded = wordsToDigits(value);
  const compact = folded.replace(/[^\d]+/g, "");
  if (/(?:7|8)\d{10}/.test(compact) || /9\d{9}/.test(compact)) return true;
  const spaced = folded.match(/(?:\d[\s().\-–—]{0,3}){10,16}/g) || [];
  return spaced.some((chunk) => chunk.replace(/\D/g, "").length >= 10);
}

function hasLinkOrMention(value) {
  const raw = String(value || "");
  const folded = foldConfusables(normalizeText(raw)).replace(/\s+/g, "");
  if (/@[a-z0-9_]{3,}/i.test(raw) || /@[a-z0-9_]{3,}/.test(folded)) return true;
  if (/https?:\/\//i.test(raw) || /https?:\/\//.test(folded)) return true;
  if (/(^|[\s(])(t\.me|max\.ru|www\.)/i.test(raw)) return true;
  if (/(telegram|t\.me|max\.ru|www\.|https?:)/.test(folded)) return true;
  if (/[a-z0-9-]+\.(ru|com|net|org|io|me|su|рф)/i.test(folded)) return true;
  return false;
}

function hasStopWord(value, stopWords) {
  const text = normalizeText(value);
  const list = Array.isArray(stopWords) ? stopWords : [];
  const hits = [];
  for (let i = 0; i < list.length; i++) {
    const word = normalizeText(list[i]);
    if (word && text.indexOf(word) !== -1) hits.push(word);
  }
  return hits;
}

/**
 * Phones, links and @mentions are rejected.
 * Stop-words are not rejected here: the caller sends the listing to manual moderation.
 */
function moderateText(value, stopWords) {
  const reasons = [];
  if (hasPhone(value)) reasons.push("phone");
  if (hasLinkOrMention(value)) reasons.push("link_or_mention");
  const stops = hasStopWord(value, stopWords);
  return {
    ok: reasons.length === 0,
    reasons,
    stopWords: stops,
  };
}

function detectImage(bytes) {
  if (!bytes || bytes.length < 12) return { ok: false, mime: "" };
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ok: true, mime: "image/jpeg" };
  }
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { ok: true, mime: "image/png" };
  }
  const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const webp = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (riff === "RIFF" && webp === "WEBP") return { ok: true, mime: "image/webp" };
  return { ok: false, mime: "" };
}

module.exports = { moderateText, hasPhone, hasLinkOrMention, hasStopWord, detectImage, foldConfusables };
