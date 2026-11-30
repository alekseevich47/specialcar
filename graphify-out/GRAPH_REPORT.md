# Graph Report - specialcar  (2026-11-30)

## Corpus Check
- 48 files · ~27,713 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 399 nodes · 618 edges · 30 communities (25 shown, 5 thin omitted)
- Extraction: 92% EXTRACTED · 8% INFERRED · 0% AMBIGUOUS · INFERRED: 51 edges (avg confidence: 0.5)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `ffc6b883`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- App.tsx
- routes.js
- СпецТехника — мини-приложение для MAX и Telegram
- domain.test.js
- compilerOptions
- web/package.json
- initdata.js
- dependencies
- quota.js
- reviews.js
- moderation.js
- scenario.test.js
- listing.js
- Решения по неоднозначным местам SPEC.md
- scripts
- tools/package.json
- СпецТехника
- bot/package.json
- payments.js
- index.js
- dto.js
- main.pb.js
- vite-env.d.ts
- backup.sh
- main.tsx

## God Nodes (most connected - your core abstractions)
1. `g()` - 20 edges
2. `compilerOptions` - 16 edges
3. `СпецТехника — мини-приложение для MAX и Telegram` - 14 edges
4. `sha256Hex()` - 11 edges
5. `Решения по неоднозначным местам SPEC.md` - 10 edges
6. `validateInitData()` - 9 edges
7. `moderateText()` - 9 edges
8. `ms()` - 9 edges
9. `7. Безопасность, защита от взломов и накруток` - 9 edges
10. `evaluateReview()` - 8 edges

## Surprising Connections (you probably didn't know these)
- `contentHash()` --calls--> `sha256Hex()`  [EXTRACTED]
  apps/pocketbase/pb_hooks/lib/listing.js → apps/pocketbase/pb_hooks/lib/crypto.js
- `contentHash()` --calls--> `normalizeText()`  [EXTRACTED]
  apps/pocketbase/pb_hooks/lib/listing.js → apps/pocketbase/pb_hooks/lib/text.js
- `listingModeration()` --calls--> `moderateText()`  [EXTRACTED]
  apps/pocketbase/pb_hooks/lib/listing.js → apps/pocketbase/pb_hooks/lib/moderation.js
- `evaluateReview()` --calls--> `moderateText()`  [EXTRACTED]
  apps/pocketbase/pb_hooks/lib/reviews.js → apps/pocketbase/pb_hooks/lib/moderation.js
- `evaluateReview()` --calls--> `ms()`  [EXTRACTED]
  apps/pocketbase/pb_hooks/lib/reviews.js → apps/pocketbase/pb_hooks/lib/quota.js

## Import Cycles
- None detected.

## Communities (30 total, 5 thin omitted)

### Community 0 - "App.tsx"
Cohesion: 0.07
Nodes (47): App(), Gate(), tabs, CreatePage(), schema, HomePage(), ICONS, patch() (+39 more)

### Community 1 - "routes.js"
Cohesion: 0.06
Nodes (55): actDeal(), applySucceeded(), asObject(), audit(), blockedIds(), categorySlug(), clientHash(), constants (+47 more)

### Community 2 - "СпецТехника — мини-приложение для MAX и Telegram"
Cohesion: 0.06
Nodes (34): 10. Правила разработки (для агента), 11. Порядок реализации (этапы), 12. Промпт для агента-исполнителя, 13. Открытые вопросы (уточнить до/во время разработки), 1. Стек, 2. Авторизация (только через мессенджер), 3.1 Главная, 3.2 Мои заявки (+26 more)

### Community 3 - "domain.test.js"
Cohesion: 0.09
Nodes (19): assert, { contentHash, validateListingInput, listingModeration, decodeCursor, encodeCursor }, { createLimiter }, { CUSTOMER_WINDOW_MS, TRIAL_MS }, { evaluateContact, contactLink }, { evaluateDealCreate, evaluateDealDecision }, { evaluatePaymentEvent, subscriptionRange }, { evaluatePublish, serviceVisible } (+11 more)

### Community 4 - "compilerOptions"
Cohesion: 0.09
Nodes (21): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleDetection, moduleResolution (+13 more)

### Community 5 - "web/package.json"
Cohesion: 0.10
Nodes (20): devDependencies, @types/react, @types/react-dom, typescript, vite, @vitejs/plugin-react, name, private (+12 more)

### Community 6 - "initdata.js"
Cohesion: 0.22
Nodes (16): anonymizeUser(), phoneHash(), { sha256Hex }, hmacSha256(), K, rotr(), sha256(), sha256Hex() (+8 more)

### Community 7 - "dependencies"
Cohesion: 0.11
Nodes (19): dependencies, i18next, react, react-dom, react-i18next, react-router-dom, @tanstack/react-query, @telegram-apps/sdk (+11 more)

### Community 8 - "quota.js"
Cohesion: 0.27
Nodes (9): { CONTACT_MIN_ACCOUNT_MS, CONTACTS_PER_DAY, NEW_ACCOUNT_CONTACTS_PER_DAY }, contactLink(), evaluateContact(), { ms, isNewAccount }, { CUSTOMER_WINDOW_MS, MAX_ACTIVE_SERVICE, NEW_ACCOUNT_MS, CREATE_COOLDOWN_MS, NEW_ACCOUNT_CREATE_COOLDOWN_MS }, evaluatePublish(), isNewAccount(), ms() (+1 more)

### Community 9 - "reviews.js"
Cohesion: 0.21
Nodes (10): validateListingInput(), bonusAmount(), { charLength }, evaluateReview(), { moderateText }, { ms }, {
  REVIEW_MIN_CHARS,
  REVIEW_EXT_CHARS,
  REVIEW_MIN_ACCOUNT_MS,
  PAIR_WINDOW_MS,
  BONUS_CAP_30D,
  BONUS_DELAY_MS,
  CUSTOMER_WINDOW_MS,
  RATING_WEIGHT_FULL,
  RATING_WEIGHT_NEW,
  RATING_FULL_AGE_MS,
}, reviewWeight() (+2 more)

### Community 10 - "moderation.js"
Cohesion: 0.27
Nodes (10): detectImage(), foldConfusables(), hasLinkOrMention(), hasPhone(), hasStopWord(), moderateText(), { normalizeText }, NUMBER_WORDS (+2 more)

### Community 11 - "scenario.test.js"
Cohesion: 0.22
Nodes (9): evaluateDealCreate(), evaluateDealDecision(), assert, { evaluateContact }, { evaluateDealCreate, evaluateDealDecision }, { evaluatePublish }, { evaluateReview }, test (+1 more)

### Community 12 - "listing.js"
Cohesion: 0.18
Nodes (9): { charLength, normalizeText }, contentHash(), decodeCursor(), encodeCursor(), listingModeration(), { moderateText }, { sha256Hex }, SIGNIFICANT (+1 more)

### Community 13 - "Решения по неоднозначным местам SPEC.md"
Cohesion: 0.18
Nodes (10): MAX, Бэкап, Исполнитель, Лимит заказчика, Модерация, Отзывы и бонусы, Платежи, Решения по неоднозначным местам SPEC.md (+2 more)

### Community 14 - "scripts"
Cohesion: 0.25
Nodes (7): name, private, scripts, dev, lint, test, typecheck

### Community 15 - "tools/package.json"
Cohesion: 0.29
Nodes (6): dependencies, sharp, name, private, type, sharp

### Community 16 - "СпецТехника"
Cohesion: 0.29
Nodes (6): Docker, MAX, Telegram, Локально, СпецТехника, Что где лежит

### Community 17 - "bot/package.json"
Cohesion: 0.33
Nodes (5): name, private, scripts, start, type

### Community 18 - "payments.js"
Cohesion: 0.60
Nodes (4): addMonths(), evaluatePaymentEvent(), { PLANS }, subscriptionRange()

### Community 29 - "main.tsx"
Cohesion: 0.40
Nodes (3): en, ru, queryClient

## Knowledge Gaps
- **178 isolated node(s):** `name`, `private`, `type`, `start`, `port` (+173 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **5 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `dependencies` connect `dependencies` to `web/package.json`?**
  _High betweenness centrality (0.007) - this node is a cross-community bridge._
- **What connects `name`, `private`, `type` to the rest of the system?**
  _178 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `App.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.06845238095238096 - nodes in this community are weakly interconnected._
- **Should `routes.js` be split into smaller, more focused modules?**
  _Cohesion score 0.059227921734531994 - nodes in this community are weakly interconnected._
- **Should `СпецТехника — мини-приложение для MAX и Telegram` be split into smaller, more focused modules?**
  _Cohesion score 0.05714285714285714 - nodes in this community are weakly interconnected._
- **Should `domain.test.js` be split into smaller, more focused modules?**
  _Cohesion score 0.09486166007905138 - nodes in this community are weakly interconnected._
- **Should `compilerOptions` be split into smaller, more focused modules?**
  _Cohesion score 0.09090909090909091 - nodes in this community are weakly interconnected._