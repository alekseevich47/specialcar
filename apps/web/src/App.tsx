import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { api, bindAuth } from "./shared/api";
import { loadMaxBridge, messenger, waitForInit } from "./shared/messenger";
import { useSession } from "./shared/session";
import { CreatePage } from "./pages/CreatePage";
import { HomePage } from "./pages/HomePage";
import { ListingPage } from "./pages/ListingPage";
import { MyPage } from "./pages/MyPage";
import { ProfilePage } from "./pages/ProfilePage";
import { SettingsPage } from "./pages/SettingsPage";

const tabs = [
  { to: "/", key: "tabs.home", end: true },
  { to: "/my", key: "tabs.my", end: false },
  { to: "/profile", key: "tabs.profile", end: false },
  { to: "/settings", key: "tabs.settings", end: false },
] as const;

export function App() {
  const { t, i18n } = useTranslation();
  const token = useSession((s) => s.token);
  const setToken = useSession((s) => s.setToken);
  const clear = useSession((s) => s.clear);
  const location = useLocation();
  const navigate = useNavigate();
  const stack = location.pathname !== "/" && !["/my", "/profile", "/settings"].includes(location.pathname);

  useEffect(() => {
    bindAuth(() => useSession.getState().token, () => useSession.getState().clear());
    void loadMaxBridge().then(() => messenger.ready());
  }, []);

  const me = useQuery({
    queryKey: ["me", token],
    enabled: Boolean(token),
    queryFn: () => api.me(),
  });

  useEffect(() => {
    if (token) return;
    let cancelled = false;
    void (async () => {
      await loadMaxBridge();
      const init = await waitForInit(4000);
      if (cancelled || init.platform === "none") return;
      messenger.ready();
      const res = await api.auth({ platform: init.platform, initData: init.initData });
      if (!cancelled) setToken(res.token);
    })().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [token, setToken]);

  useEffect(() => {
    if (!me.data) return;
    void i18n.changeLanguage(me.data.lang || "ru");
    const theme = me.data.theme || "system";
    const scheme = theme === "system" ? messenger.colorScheme() || "light" : theme;
    document.documentElement.dataset.theme = scheme === "dark" ? "dark" : "light";
  }, [me.data, i18n]);

  useEffect(() => {
    const handler = () => navigate(-1);
    messenger.back(stack, handler);
  }, [stack, navigate]);

  useEffect(() => {
    const param = new URLSearchParams(window.location.search).get("tgWebAppStartParam")
      || new URLSearchParams(window.location.hash.replace(/^#/, "")).get("WebAppStartParam")
      || "";
    if (param.startsWith("listing_")) navigate(`/listings/${param.slice(8)}`, { replace: true });
  }, [navigate]);

  useEffect(() => {
    if (me.isError) clear();
  }, [me.isError, clear]);

  const showNav = !stack && token && me.data?.consentAt;
  if (!token) return <Gate />;

  if (me.isLoading) return <main className="app"><p className="screen muted">{t("loading")}</p></main>;
  if (me.isError || !me.data) return <Gate />;
  if (me.data && !me.data.consentAt) return <Consent onDone={() => void me.refetch()} />;

  return (
    <div className={showNav ? "app" : "app stack"}>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/listings/:id" element={<ListingPage />} />
        <Route path="/my" element={<MyPage />} />
        <Route path="/create" element={<CreatePage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/profile/edit" element={<ProfilePage edit />} />
        <Route path="/users/:id" element={<ProfilePage publicView />} />
        <Route path="/settings/*" element={<SettingsPage />} />
      </Routes>
      {showNav && (
        <nav className="nav">
          <NavLink to={tabs[0].to} end className={({ isActive }) => (isActive ? "active" : "")}>{t(tabs[0].key)}</NavLink>
          <NavLink to={tabs[1].to} className={({ isActive }) => (isActive ? "active" : "")}>{t(tabs[1].key)}</NavLink>
          <NavLink to="/create" aria-label={t("tabs.create")}><span className="plus">+</span></NavLink>
          <NavLink to={tabs[2].to} className={({ isActive }) => (isActive ? "active" : "")}>{t(tabs[2].key)}</NavLink>
          <NavLink to={tabs[3].to} className={({ isActive }) => (isActive ? "active" : "")}>{t(tabs[3].key)}</NavLink>
        </nav>
      )}
    </div>
  );
}

function Gate() {
  const { t } = useTranslation();
  const setToken = useSession((s) => s.setToken);
  const dev = import.meta.env.VITE_ALLOW_DEV_AUTH === "1";
  async function enter(role: "customer" | "executor") {
    const res = await api.auth({ platform: "tg", devLogin: role, devMature: true });
    setToken(res.token);
  }
  return (
    <main className="app stack">
      <section className="screen">
        <h1>{t("gate.title")}</h1>
        <p className="muted">{t("gate.text")}</p>
        {dev && (
          <>
            <button className="btn" onClick={() => void enter("customer")}>{t("gate.devCustomer")}</button>
            <button className="btn ghost" onClick={() => void enter("executor")}>{t("gate.devExecutor")}</button>
          </>
        )}
      </section>
    </main>
  );
}

function Consent({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  return (
    <main className="app stack">
      <section className="screen">
        <h1>{t("consent.title")}</h1>
        <p className="muted">{t("consent.text")}</p>
        <button className="btn" onClick={() => void api.consent().then(onDone)}>{t("consent.accept")}</button>
      </section>
    </main>
  );
}
