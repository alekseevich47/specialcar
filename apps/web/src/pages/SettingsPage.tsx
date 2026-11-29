import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, Route, Routes } from "react-router-dom";
import { api } from "../shared/api";
import { messenger } from "../shared/messenger";
import { useSession } from "../shared/session";
import type { Me } from "../shared/types";

export function SettingsPage() {
  return (
    <Routes>
      <Route path="/" element={<SettingsHome />} />
      <Route path="subscription" element={<Subscription />} />
      <Route path="blocked" element={<Blocked />} />
    </Routes>
  );
}

function SettingsHome() {
  const { t, i18n } = useTranslation();
  const me = useQuery({ queryKey: ["me"], queryFn: () => api.me() });
  const clear = useSession((s) => s.clear);
  if (!me.data) return <p className="screen muted">{t("loading")}</p>;
  const settings = me.data.settings || {};
  async function save(patch: Record<string, unknown>) {
    await api.updateSettings(patch);
    if (patch.lang === "ru" || patch.lang === "en") void i18n.changeLanguage(String(patch.lang));
    if (patch.theme === "light" || patch.theme === "dark" || patch.theme === "system") {
      const theme = patch.theme === "system" ? messenger.colorScheme() || "light" : patch.theme;
      document.documentElement.dataset.theme = theme === "dark" ? "dark" : "light";
    }
    void me.refetch();
  }
  return (
    <main className="screen">
      <h1>{t("settings.title")}</h1>
      <label className="muted">{t("settings.language")}
        <select className="select" value={me.data.lang} onChange={(event) => void save({ lang: event.target.value })}>
          <option value="ru">Русский</option>
          <option value="en">English</option>
        </select>
      </label>
      <label className="muted">{t("settings.theme")}
        <select className="select" value={me.data.theme} onChange={(event) => void save({ theme: event.target.value })}>
          <option value="system">{t("settings.system")}</option>
          <option value="light">{t("settings.light")}</option>
          <option value="dark">{t("settings.dark")}</option>
        </select>
      </label>
      <input className="field" defaultValue={settings.defaultCity || ""} placeholder={t("settings.city")} onBlur={(event) => void save({ defaultCity: event.target.value })} />
      <fieldset>
        <legend>{t("settings.notifications")}</legend>
        <Notify me={me.data} name="newListings" label={t("settings.newListings")} onSave={save} />
        <Notify me={me.data} name="dealReminders" label={t("settings.deals")} onSave={save} />
        <Notify me={me.data} name="subscription" label={t("settings.subscription")} onSave={save} />
      </fieldset>
      <Link className="btn ghost" to="/settings/subscription">{t("settings.plans")}</Link>
      <Link className="btn ghost" to="/settings/blocked">{t("settings.blocks")}</Link>
      <button className="btn ghost" onClick={() => messenger.openLink("https://t.me/")}>{t("settings.support")}</button>
      <p className="muted">{t("consent.text")}</p>
      <button className="btn danger" onClick={() => {
        if (window.confirm(t("settings.deleteConfirm"))) void api.deleteMe().then(() => clear());
      }}>{t("settings.delete")}</button>
    </main>
  );
}

function Notify({ me, name, label, onSave }: { me: Me; name: "newListings" | "dealReminders" | "subscription"; label: string; onSave: (patch: Record<string, unknown>) => Promise<void> }) {
  const checked = me.settings.notifications?.[name] !== false;
  return (
    <label className="row">
      <input type="checkbox" checked={checked} onChange={(event) => void onSave({ notifications: { ...me.settings.notifications, [name]: event.target.checked } })} />
      {label}
    </label>
  );
}

function Subscription() {
  const { t } = useTranslation();
  const [error, setError] = useState("");
  const plans = [
    { id: "m1", title: "1" },
    { id: "m3", title: "3" },
    { id: "m12", title: "12" },
  ];
  async function pay(plan: string, provider: string) {
    setError("");
    try {
      const res = await api.checkout(plan, provider);
      if (res.url) messenger.openLink(res.url);
    } catch {
      setError(t("errors.internal"));
    }
  }
  return (
    <main className="screen">
      <h1>{t("settings.plans")}</h1>
      {error && <p className="error">{error}</p>}
      {plans.map((plan) => (
        <article key={plan.id} className="card"><div className="body">
          <strong>{plan.title}</strong>
          <button className="btn" onClick={() => void pay(plan.id, "yookassa")}>{t("settings.payCard")}</button>
          <button className="btn ghost" onClick={() => void pay(plan.id, "stars")}>{t("settings.payStars")}</button>
        </div></article>
      ))}
    </main>
  );
}

function Blocked() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const blocks = useQuery({ queryKey: ["blocks"], queryFn: () => api.blocks() });
  return (
    <main className="screen">
      <h1>{t("settings.blocks")}</h1>
      {blocks.data?.items.map((user) => (
        <div key={user.id} className="row">
          <span>{user.name}</span>
          <button className="chip" onClick={() => void api.unblock(user.id).then(() => client.invalidateQueries({ queryKey: ["blocks"] }))}>{t("settings.unblock")}</button>
        </div>
      ))}
    </main>
  );
}
