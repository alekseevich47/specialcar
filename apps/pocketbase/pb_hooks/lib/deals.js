"use strict";

function evaluateDealCreate(input) {
  const listing = input.listing;
  if (!listing) return { ok: false, code: "not_found" };
  if (listing.author !== input.ownerId) return { ok: false, code: "forbidden" };
  if (listing.status !== "active" && listing.status !== "in_progress") {
    return { ok: false, code: "bad_status" };
  }
  if (!input.counterpartyId || input.counterpartyId === input.ownerId) {
    return { ok: false, code: "validation" };
  }
  if (!input.hasContact) return { ok: false, code: "no_contact" };
  if (input.existingOpen) return { ok: false, code: "deal_exists" };
  return { ok: true, nextStatus: "in_progress" };
}

function evaluateDealDecision(input, decision) {
  const deal = input.deal;
  if (!deal) return { ok: false, code: "not_found" };
  if (deal.counterparty !== input.actorId) return { ok: false, code: "forbidden" };
  if (deal.status !== "pending") return { ok: false, code: "bad_status" };
  if (decision === "confirm") {
    return { ok: true, dealStatus: "confirmed", listingStatus: "completed" };
  }
  if (decision === "decline") {
    return { ok: true, dealStatus: "declined", listingStatus: "active" };
  }
  return { ok: false, code: "validation" };
}

module.exports = { evaluateDealCreate, evaluateDealDecision };
