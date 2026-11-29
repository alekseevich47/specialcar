/// <reference path="../pb_data/types.d.ts" />

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  users.listRule = null;
  users.viewRule = '@request.auth.id != ""';
  users.createRule = null;
  users.updateRule = null;
  users.deleteRule = null;
  users.passwordAuth.enabled = false;
  users.authToken.duration = 86400;
  const avatar = users.fields.getByName("avatar");
  avatar.mimeTypes = ["image/jpeg", "image/png", "image/webp"];
  avatar.maxSize = 5242880;
  avatar.thumbs = ["80x80", "200x200"];
  users.fields.getByName("name").max = 120;

  users.fields.add(new SelectField({ name: "platform", required: true, maxSelect: 1, values: ["tg", "max"] }));
  users.fields.add(new TextField({ name: "external_id", required: true, max: 64, hidden: true }));
  users.fields.add(new TextField({ name: "username", max: 64 }));
  users.fields.add(new TextField({ name: "city", max: 80 }));
  users.fields.add(new TextField({ name: "about", max: 500 }));
  users.fields.add(new TextField({ name: "phone", hidden: true, max: 32 }));
  users.fields.add(new TextField({ name: "phone_hash", hidden: true, max: 64 }));
  users.fields.add(new NumberField({ name: "rating_avg", min: 0, max: 5 }));
  users.fields.add(new NumberField({ name: "rating_count", onlyInt: true, min: 0 }));
  users.fields.add(new NumberField({ name: "completed_count", onlyInt: true, min: 0 }));
  users.fields.add(new NumberField({ name: "bonus_slots", onlyInt: true, min: 0, hidden: true }));
  users.fields.add(new DateField({ name: "last_customer_publish_at", hidden: true }));
  users.fields.add(new DateField({ name: "trial_until", hidden: true }));
  users.fields.add(new DateField({ name: "subscription_until", hidden: true }));
  users.fields.add(new BoolField({ name: "is_verified" }));
  users.fields.add(new BoolField({ name: "is_banned", hidden: true }));
  users.fields.add(new TextField({ name: "ban_reason", hidden: true, max: 300 }));
  users.fields.add(new TextField({ name: "lang", max: 8 }));
  users.fields.add(new TextField({ name: "theme", max: 16 }));
  users.fields.add(new JSONField({ name: "settings", hidden: true, maxSize: 200000 }));
  users.fields.add(new DateField({ name: "consent_at", hidden: true }));
  users.fields.add(new DateField({ name: "deleted_at", hidden: true }));
  users.fields.add(new BoolField({ name: "manual_review", hidden: true }));
  users.fields.add(new DateField({ name: "last_create_at", hidden: true }));
  users.indexes.push("CREATE UNIQUE INDEX idx_users_platform_ext ON users (platform, external_id)");
  users.indexes.push("CREATE INDEX idx_users_phone_hash ON users (phone_hash)");
  app.save(users);

  function collection(name, fields, indexes) {
    const col = new Collection({
      name: name,
      type: "base",
      listRule: null,
      viewRule: null,
      createRule: null,
      updateRule: null,
      deleteRule: null,
    });
    for (let i = 0; i < fields.length; i++) col.fields.add(fields[i]);
    col.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
    col.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));
    const list = indexes || [];
    for (let i = 0; i < list.length; i++) col.indexes.push(list[i]);
    app.save(col);
    return app.findCollectionByNameOrId(name);
  }

  const categories = collection("categories", [
    new TextField({ name: "slug", required: true, max: 40 }),
    new TextField({ name: "title", required: true, max: 80 }),
    new TextField({ name: "icon", max: 40 }),
    new NumberField({ name: "sort", onlyInt: true }),
    new BoolField({ name: "is_active" }),
  ], ["CREATE UNIQUE INDEX idx_categories_slug ON categories (slug)"]);

  const listings = collection("listings", [
    new RelationField({ name: "author", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true }),
    new SelectField({ name: "kind", required: true, maxSelect: 1, values: ["order", "service"] }),
    new RelationField({ name: "category", required: true, collectionId: categories.id, maxSelect: 1 }),
    new TextField({ name: "title", required: true, max: 80 }),
    new TextField({ name: "description", required: true, max: 2000 }),
    new FileField({ name: "photos", maxSelect: 8, maxSize: 5242880, mimeTypes: ["image/jpeg", "image/png", "image/webp"], thumbs: ["200x200", "800x0"] }),
    new TextField({ name: "city", required: true, max: 80 }),
    new NumberField({ name: "lat" }),
    new NumberField({ name: "lng" }),
    new NumberField({ name: "radius_km", min: 0 }),
    new SelectField({ name: "price_type", required: true, maxSelect: 1, values: ["fixed", "hour", "shift", "m3", "km", "negotiable"] }),
    new NumberField({ name: "price", min: 0 }),
    new JSONField({ name: "params", maxSize: 200000 }),
    new DateField({ name: "deadline" }),
    new SelectField({ name: "status", required: true, maxSelect: 1, values: ["draft", "moderation", "active", "in_progress", "completed", "archived", "rejected", "expired"] }),
    new NumberField({ name: "views_count", onlyInt: true, min: 0 }),
    new NumberField({ name: "contact_count", onlyInt: true, min: 0 }),
    new DateField({ name: "expires_at" }),
    new TextField({ name: "moderation_note", hidden: true, max: 500 }),
    new TextField({ name: "search_text", hidden: true, max: 4000 }),
    new TextField({ name: "content_hash", hidden: true, max: 64 }),
    new BoolField({ name: "feed_hidden" }),
  ], [
    "CREATE INDEX idx_listings_feed ON listings (status, feed_hidden, kind, created)",
    "CREATE INDEX idx_listings_author ON listings (author, status)",
    "CREATE INDEX idx_listings_hash ON listings (author, content_hash)",
  ]);

  collection("listing_views", [
    new RelationField({ name: "listing", required: true, collectionId: listings.id, maxSelect: 1, cascadeDelete: true }),
    new RelationField({ name: "viewer", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true }),
    new TextField({ name: "day", required: true, max: 10 }),
  ], ["CREATE UNIQUE INDEX idx_views_dedup ON listing_views (listing, viewer, day)"]);

  collection("contacts", [
    new RelationField({ name: "listing", required: true, collectionId: listings.id, maxSelect: 1, cascadeDelete: true }),
    new RelationField({ name: "from_user", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true }),
    new RelationField({ name: "to_user", required: true, collectionId: users.id, maxSelect: 1 }),
  ], ["CREATE UNIQUE INDEX idx_contacts_dedup ON contacts (listing, from_user)"]);

  const deals = collection("deals", [
    new RelationField({ name: "listing", required: true, collectionId: listings.id, maxSelect: 1, cascadeDelete: false }),
    new RelationField({ name: "owner", required: true, collectionId: users.id, maxSelect: 1 }),
    new RelationField({ name: "counterparty", required: true, collectionId: users.id, maxSelect: 1 }),
    new SelectField({ name: "status", required: true, maxSelect: 1, values: ["pending", "confirmed", "declined"] }),
    new DateField({ name: "confirmed_at" }),
  ], ["CREATE INDEX idx_deals_listing ON deals (listing, status)"]);

  collection("reviews", [
    new RelationField({ name: "deal", required: true, collectionId: deals.id, maxSelect: 1, cascadeDelete: true }),
    new RelationField({ name: "author", required: true, collectionId: users.id, maxSelect: 1 }),
    new RelationField({ name: "target", required: true, collectionId: users.id, maxSelect: 1 }),
    new SelectField({ name: "role", required: true, maxSelect: 1, values: ["as_customer", "as_executor"] }),
    new NumberField({ name: "rating", required: true, onlyInt: true, min: 1, max: 5 }),
    new TextField({ name: "text", required: true, max: 2000 }),
    new FileField({ name: "photos", maxSelect: 4, maxSize: 5242880, mimeTypes: ["image/jpeg", "image/png", "image/webp"] }),
    new SelectField({ name: "status", required: true, maxSelect: 1, values: ["published", "hidden", "moderation"] }),
    new NumberField({ name: "bonus_granted", onlyInt: true, min: 0, max: 2 }),
    new NumberField({ name: "weight", min: 0, max: 1 }),
    new DateField({ name: "bonus_eligible_at" }),
  ], [
    "CREATE UNIQUE INDEX idx_reviews_once ON reviews (deal, author)",
    "CREATE INDEX idx_reviews_target ON reviews (target, status)",
  ]);

  collection("search_queries", [
    new TextField({ name: "query_norm", required: true, max: 120 }),
    new NumberField({ name: "count", onlyInt: true, min: 0 }),
    new DateField({ name: "last_at" }),
  ], ["CREATE UNIQUE INDEX idx_search_norm ON search_queries (query_norm)"]);

  collection("user_recent_queries", [
    new RelationField({ name: "user", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true }),
    new TextField({ name: "query", required: true, max: 120 }),
  ]);

  collection("payments", [
    new RelationField({ name: "user", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true }),
    new SelectField({ name: "plan", required: true, maxSelect: 1, values: ["m1", "m3", "m12"] }),
    new NumberField({ name: "amount_minor", required: true, onlyInt: true, min: 1 }),
    new TextField({ name: "currency", required: true, max: 8 }),
    new SelectField({ name: "provider", required: true, maxSelect: 1, values: ["yookassa", "stars"] }),
    new TextField({ name: "provider_payment_id", required: true, max: 128 }),
    new SelectField({ name: "status", required: true, maxSelect: 1, values: ["pending", "succeeded", "canceled", "failed"] }),
    new DateField({ name: "period_from" }),
    new DateField({ name: "period_to" }),
  ], ["CREATE UNIQUE INDEX idx_payments_provider_id ON payments (provider_payment_id)"]);

  collection("reports", [
    new RelationField({ name: "reporter", required: true, collectionId: users.id, maxSelect: 1 }),
    new SelectField({ name: "target_type", required: true, maxSelect: 1, values: ["listing", "user", "review"] }),
    new TextField({ name: "target_id", required: true, max: 20 }),
    new TextField({ name: "reason", required: true, max: 500 }),
    new SelectField({ name: "status", required: true, maxSelect: 1, values: ["open", "accepted", "rejected"] }),
  ]);

  collection("blocks", [
    new RelationField({ name: "user", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true }),
    new RelationField({ name: "blocked_user", required: true, collectionId: users.id, maxSelect: 1 }),
  ], ["CREATE UNIQUE INDEX idx_blocks_pair ON blocks (user, blocked_user)"]);

  collection("audit_log", [
    new TextField({ name: "actor", max: 20 }),
    new TextField({ name: "action", required: true, max: 80 }),
    new JSONField({ name: "meta", maxSize: 200000 }),
    new TextField({ name: "ip_hash", max: 64 }),
  ], ["CREATE INDEX idx_audit_created ON audit_log (created)"]);

  collection("auth_replays", [
    new TextField({ name: "hash", required: true, max: 64 }),
    new DateField({ name: "expires_at", required: true }),
  ], ["CREATE UNIQUE INDEX idx_replays_hash ON auth_replays (hash)"]);

  const settings = collection("settings", [
    new JSONField({ name: "plans", maxSize: 200000 }),
    new JSONField({ name: "stop_words", maxSize: 200000 }),
    new JSONField({ name: "flags", maxSize: 200000 }),
  ]);

  const seeds = [
    ["excavators", "Экскаваторы", "excavator", 10],
    ["loaders", "Погрузчики", "loader", 20],
    ["dump-trucks", "Самосвалы", "dump", 30],
    ["cranes", "Краны", "crane", 40],
    ["bulldozers", "Бульдозеры", "bulldozer", 50],
    ["manipulators", "Манипуляторы", "manipulator", 60],
    ["aerial", "Автовышки", "aerial", 70],
    ["rollers", "Катки", "roller", 80],
    ["tow", "Эвакуаторы", "tow", 90],
    ["cargo", "Грузоперевозки", "cargo", 100],
    ["concrete", "Бетон/миксеры", "concrete", 110],
    ["other", "Другая", "other", 120],
  ];
  for (let i = 0; i < seeds.length; i++) {
    const rec = new Record(categories);
    rec.set("slug", seeds[i][0]);
    rec.set("title", seeds[i][1]);
    rec.set("icon", seeds[i][2]);
    rec.set("sort", seeds[i][3]);
    rec.set("is_active", true);
    app.save(rec);
  }

  const row = new Record(settings);
  row.set("plans", {
    m1: { title: "1 месяц", months: 1, rubMinor: 49000, stars: 250 },
    m3: { title: "3 месяца", months: 3, rubMinor: 129000, stars: 650 },
    m12: { title: "12 месяцев", months: 12, rubMinor: 399000, stars: 1900 },
  });
  row.set("stop_words", ["казино", "крипта", "наркотик", "заработок без вложений"]);
  row.set("flags", { manualModeration: false });
  app.save(row);
}, (app) => {
  const names = [
    "reviews", "deals", "contacts", "listing_views", "listings", "categories",
    "search_queries", "user_recent_queries", "payments", "reports", "blocks",
    "audit_log", "auth_replays", "settings",
  ];
  for (let i = 0; i < names.length; i++) {
    try {
      app.delete(app.findCollectionByNameOrId(names[i]));
    } catch (err) { /* already removed */ }
  }
});
