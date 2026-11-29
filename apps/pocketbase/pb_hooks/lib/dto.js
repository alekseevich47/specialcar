"use strict";

function publicUser(user, rating) {
  return {
    id: user.id,
    name: user.name || "",
    username: user.username || "",
    avatar: user.avatar || "",
    city: user.city || "",
    about: user.about || "",
    ratingAvg: rating ? rating.avg : Number(user.rating_avg) || 0,
    ratingCount: rating ? rating.count : Number(user.rating_count) || 0,
    completedCount: Number(user.completed_count) || 0,
    isVerified: Boolean(user.is_verified),
    created: user.created,
  };
}

function meUser(user, quota) {
  return Object.assign(publicUser(user), {
    platform: user.platform,
    lang: user.lang || "ru",
    theme: user.theme || "system",
    bonusSlots: Number(user.bonus_slots) || 0,
    trialUntil: user.trial_until || "",
    subscriptionUntil: user.subscription_until || "",
    consentAt: user.consent_at || "",
    settings: user.settings || {},
    quota: quota || null,
  });
}

function listingCard(row) {
  return {
    id: row.id,
    kind: row.kind,
    category: row.categorySlug || row.category,
    title: row.title,
    description: row.description || "",
    city: row.city,
    priceType: row.price_type,
    price: Number(row.price) || 0,
    status: row.status,
    photos: row.photos || [],
    viewsCount: Number(row.views_count) || 0,
    contactCount: Number(row.contact_count) || 0,
    created: row.created,
    expiresAt: row.expires_at || "",
    author: row.authorPublic || null,
  };
}

module.exports = { publicUser, meUser, listingCard };
