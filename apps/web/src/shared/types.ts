export type Platform = "tg" | "max";
export type Kind = "order" | "service";
export type PriceType = "fixed" | "hour" | "shift" | "m3" | "km" | "negotiable";
export type ListingStatus =
  | "draft"
  | "moderation"
  | "active"
  | "in_progress"
  | "completed"
  | "archived"
  | "rejected"
  | "expired";

export interface PublicUser {
  id: string;
  name: string;
  username: string;
  avatar: string;
  city: string;
  about: string;
  ratingAvg: number;
  ratingCount: number;
  completedCount: number;
  isVerified: boolean;
  created: string;
}

export interface Quota {
  bonusSlots: number;
  customerCanPublish: boolean;
  customerReason: string;
  serviceCanPublish: boolean;
  serviceReason: string;
  activeServices: number;
  activeServiceLimit: number;
  trialUntil: string;
  subscriptionUntil: string;
}

export interface Me extends PublicUser {
  platform: Platform;
  lang: "ru" | "en";
  theme: "system" | "light" | "dark";
  bonusSlots: number;
  trialUntil: string;
  subscriptionUntil: string;
  consentAt: string;
  settings: UserSettings;
  quota: Quota | null;
}

export interface UserSettings {
  notifications?: { newListings?: boolean; dealReminders?: boolean; subscription?: boolean };
  hiddenCategories?: string[];
  defaultCity?: string;
  specialization?: string;
}

export interface Category {
  slug: string;
  title: string;
  icon: string;
  sort: number;
}

export interface Listing {
  id: string;
  kind: Kind;
  category: string;
  title: string;
  description: string;
  city: string;
  priceType: PriceType;
  price: number;
  status: ListingStatus;
  photos: string[];
  viewsCount: number;
  contactCount?: number;
  created: string;
  expiresAt: string;
  author: PublicUser | null;
  params?: Record<string, unknown>;
  radiusKm?: number;
  deadline?: string;
  share?: { tg: string; max: string };
}

export interface Suggest {
  categories: { slug: string; title: string }[];
  popular: string[];
  recent: string[];
}

export interface Review {
  id: string;
  rating: number;
  text: string;
  role: "as_customer" | "as_executor";
  photos: string[];
  created: string;
  author: PublicUser | null;
}

export interface Deal {
  id: string;
  listingId: string;
  title: string;
  status: "pending" | "confirmed" | "declined";
  ownerId: string;
  counterpartyId: string;
  mine: "owner" | "counterparty";
}
