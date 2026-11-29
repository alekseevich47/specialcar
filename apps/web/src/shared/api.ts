import type { Category, Deal, Listing, Me, PublicUser, Quota, Review, Suggest } from "./types";

export class ApiError extends Error {
  status: number;
  code: string;
  details?: string[];

  constructor(status: number, code: string, details?: string[]) {
    super(code);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type TokenGetter = () => string;

let getToken: TokenGetter = () => "";
let onUnauthorized: () => void = () => undefined;

export function bindAuth(token: TokenGetter, unauthorized: () => void) {
  getToken = token;
  onUnauthorized = unauthorized;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  let response: Response;
  try {
    response = await fetch(path, { ...init, headers });
  } catch {
    throw new ApiError(0, "offline");
  }
  if (response.status === 401) onUnauthorized();
  const text = await response.text();
  const body = text ? (JSON.parse(text) as { error?: { code?: string; details?: string[] } }) : {};
  if (!response.ok) {
    throw new ApiError(response.status, body.error?.code || "internal", body.error?.details);
  }
  return body as T;
}

export const api = {
  auth(payload: Record<string, unknown>) {
    return request<{ token: string; user: Me }>("/api/auth/messenger", { method: "POST", body: JSON.stringify(payload) });
  },
  me() {
    return request<Me>("/api/me");
  },
  consent() {
    return request<{ ok: boolean }>("/api/me/consent", { method: "POST" });
  },
  quota() {
    return request<Quota>("/api/me/quota");
  },
  categories() {
    return request<{ items: Category[] }>("/api/categories");
  },
  suggest(q: string) {
    return request<Suggest>(`/api/search/suggest?q=${encodeURIComponent(q)}`);
  },
  listings(params: Record<string, string>) {
    const query = new URLSearchParams(params);
    return request<{ items: Listing[]; nextCursor: string }>(`/api/listings?${query.toString()}`);
  },
  listing(id: string) {
    return request<Listing>(`/api/listings/${id}`);
  },
  createListing(form: FormData) {
    return request<Listing>("/api/listings", { method: "POST", body: form });
  },
  updateListing(id: string, form: FormData) {
    return request<Listing>(`/api/listings/${id}`, { method: "PATCH", body: form });
  },
  archive(id: string) {
    return request<{ ok: boolean }>(`/api/listings/${id}/archive`, { method: "POST" });
  },
  renew(id: string) {
    return request<{ ok: boolean }>(`/api/listings/${id}/renew`, { method: "POST" });
  },
  removeListing(id: string) {
    return request<{ ok: boolean }>(`/api/listings/${id}`, { method: "DELETE" });
  },
  contact(id: string) {
    return request<{ url: string; fallback: boolean; already: boolean }>(`/api/listings/${id}/contact`, { method: "POST" });
  },
  myListings(tab: string) {
    return request<{ items: Listing[] }>(`/api/me/listings?tab=${encodeURIComponent(tab)}`);
  },
  listingContacts(id: string) {
    return request<{ items: PublicUser[] }>(`/api/me/listings/${id}/contacts`);
  },
  updateMe(form: FormData) {
    return request<Me>("/api/me", { method: "PATCH", body: form });
  },
  settings() {
    return request<{ lang: string; theme: string; settings: Me["settings"] }>("/api/me/settings");
  },
  updateSettings(body: Record<string, unknown>) {
    return request<{ ok: boolean }>("/api/me/settings", { method: "PATCH", body: JSON.stringify(body) });
  },
  deleteMe() {
    return request<{ ok: boolean }>("/api/me", { method: "DELETE" });
  },
  deals() {
    return request<{ items: Deal[] }>("/api/me/deals");
  },
  createDeal(listingId: string, counterpartyId: string) {
    return request<{ id: string }>("/api/deals", { method: "POST", body: JSON.stringify({ listingId, counterpartyId }) });
  },
  confirmDeal(id: string) {
    return request<{ status: string }>(`/api/deals/${id}/confirm`, { method: "POST" });
  },
  declineDeal(id: string) {
    return request<{ status: string }>(`/api/deals/${id}/decline`, { method: "POST" });
  },
  review(form: FormData) {
    return request<{ id: string; bonusGranted: number; bonusPending: number }>("/api/reviews", { method: "POST", body: form });
  },
  user(id: string) {
    return request<PublicUser>(`/api/users/${id}`);
  },
  reviews(id: string, role = "") {
    return request<{ items: Review[] }>(`/api/users/${id}/reviews${role ? `?role=${role}` : ""}`);
  },
  completed(id: string, role: string) {
    return request<{ items: { id: string; title: string; city: string; kind: string }[] }>(`/api/users/${id}/completed?role=${role}`);
  },
  report(body: { targetType: string; targetId: string; reason: string }) {
    return request<{ ok: boolean }>("/api/reports", { method: "POST", body: JSON.stringify(body) });
  },
  block(userId: string) {
    return request<{ ok: boolean }>("/api/blocks", { method: "POST", body: JSON.stringify({ userId }) });
  },
  blocks() {
    return request<{ items: PublicUser[] }>("/api/me/blocks");
  },
  unblock(userId: string) {
    return request<{ ok: boolean }>(`/api/blocks/${userId}`, { method: "DELETE" });
  },
  checkout(plan: string, provider: string) {
    return request<{ url: string; paymentId: string }>("/api/subscription/checkout", {
      method: "POST",
      body: JSON.stringify({ plan, provider }),
    });
  },
};
