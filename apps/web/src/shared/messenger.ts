import { init, openLink, openTelegramLink, retrieveRawInitData } from "@telegram-apps/sdk";

export type Platform = "tg" | "max" | "none";

interface TgWebApp {
  initData?: string;
  ready?: () => void;
  expand?: () => void;
  colorScheme?: "light" | "dark";
  HapticFeedback?: { impactOccurred?: (style: string) => void };
  BackButton?: {
    show: () => void;
    hide: () => void;
    onClick: (cb: () => void) => void;
    offClick: (cb: () => void) => void;
  };
  openTelegramLink?: (url: string) => void;
  openLink?: (url: string) => void;
  shareUrl?: (url: string, text?: string) => void;
}

interface MaxWebApp {
  initData?: string;
  ready?: () => void;
  expand?: () => void;
  colorScheme?: "light" | "dark";
  HapticFeedback?: { impactOccurred?: (style: string) => void };
  BackButton?: TgWebApp["BackButton"];
  openMaxLink?: (url: string) => void;
  openLink?: (url: string) => void;
  requestContact?: () => Promise<{ phone?: string }>;
}

function maxApp() {
  return globals().max;
}

function globals() {
  const w = window as unknown as { Telegram?: { WebApp?: TgWebApp }; WebApp?: MaxWebApp };
  return { tg: w.Telegram?.WebApp, max: w.WebApp };
}

function maxInitFromHash(): string {
  const hash = window.location.hash.replace(/^#/, "");
  if (!hash) return "";
  // URLSearchParams already decodes once; value is the initData query string.
  return new URLSearchParams(hash).get("WebAppData") || "";
}

export function readInit(): { platform: Platform; initData: string } {
  try {
    init();
  } catch {
    // Opened outside Telegram. MAX and the browser keep their own bridges.
  }
  let telegramData = "";
  try {
    telegramData = retrieveRawInitData() || "";
  } catch {
    telegramData = globals().tg?.initData || "";
  }
  if (telegramData) return { platform: "tg", initData: telegramData };
  const maxData = globals().max?.initData || maxInitFromHash();
  if (maxData) return { platform: "max", initData: maxData };
  return { platform: "none", initData: "" };
}

/** Wait until MAX/Telegram initData appears (bridge scripts may settle after first paint). */
export function waitForInit(timeoutMs = 4000): Promise<{ platform: Platform; initData: string }> {
  return new Promise((resolve) => {
    const started = Date.now();
    const tick = () => {
      const init = readInit();
      if (init.platform !== "none") {
        resolve(init);
        return;
      }
      if (Date.now() - started >= timeoutMs) {
        resolve(init);
        return;
      }
      window.setTimeout(tick, 100);
    };
    tick();
  });
}

export function loadMaxBridge(): Promise<void> {
  if (readInit().platform === "tg") return Promise.resolve();
  if (globals().max?.initData || maxInitFromHash()) return Promise.resolve();
  if (document.querySelector("script[src*='max-web-app.js']")) {
    return waitForInit(1500).then(() => undefined);
  }
  return new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = "https://st.max.ru/js/max-web-app.js";
    script.dataset.maxBridge = "1";
    script.onload = () => resolve();
    script.onerror = () => resolve();
    document.head.appendChild(script);
  });
}

export const messenger = {
  ready() {
    const { tg, max } = globals();
    tg?.ready?.();
    tg?.expand?.();
    max?.ready?.();
    max?.expand?.();
  },
  colorScheme(): "light" | "dark" | "" {
    return globals().tg?.colorScheme || globals().max?.colorScheme || "";
  },
  haptic() {
    globals().tg?.HapticFeedback?.impactOccurred?.("light");
    globals().max?.HapticFeedback?.impactOccurred?.("light");
  },
  openChat(url: string, platform: Platform) {
    if (!url) return;
    if (platform === "tg") {
      try {
        openTelegramLink(url);
        return;
      } catch {
        globals().tg?.openTelegramLink?.(url);
        return;
      }
    }
    const max = globals().max;
    if (max?.openMaxLink && url.startsWith("https://max.ru/")) {
      max.openMaxLink(url);
      return;
    }
    try {
      openLink(url);
    } catch {
      if (max?.openLink) max.openLink(url);
      else window.open(url, "_blank", "noopener");
    }
  },
  openLink(url: string) {
    try {
      openLink(url);
    } catch {
      const tg = globals().tg;
      if (tg?.openLink) tg.openLink(url);
      else if (maxApp()?.openLink) maxApp()?.openLink?.(url);
      else window.open(url, "_blank", "noopener");
    }
  },
  share(url: string, text: string) {
    const tg = globals().tg;
    if (tg?.shareUrl) {
      tg.shareUrl(url, text);
      return;
    }
    if (navigator.share) {
      void navigator.share({ title: text, url }).catch(() => undefined);
      return;
    }
    void navigator.clipboard?.writeText(url);
  },
  back(on: boolean, handler: () => void) {
    const button = globals().tg?.BackButton || globals().max?.BackButton;
    if (!button) return;
    button.offClick(handler);
    if (on) {
      button.onClick(handler);
      button.show();
    } else {
      button.hide();
    }
  },
  async requestContact() {
    const max = globals().max;
    if (max?.requestContact) return max.requestContact();
    return null;
  },
};

export async function compressImage(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return file;
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
  bitmap.close();
  if (!blob) return file;
  return new File([blob], "photo.jpg", { type: "image/jpeg" });
}
