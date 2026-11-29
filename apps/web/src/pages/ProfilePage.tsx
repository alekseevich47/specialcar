import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { api } from "../shared/api";
import { compressImage } from "../shared/messenger";

export function ProfilePage({ edit = false, publicView = false }: { edit?: boolean; publicView?: boolean }) {
  const { t } = useTranslation();
  const params = useParams();
  const me = useQuery({ queryKey: ["me"], queryFn: () => api.me() });
  const id = publicView ? params.id || "" : me.data?.id || "";
  const user = useQuery({ queryKey: ["user", id], enabled: Boolean(id) && publicView, queryFn: () => api.user(id) });
  const profile = publicView ? user.data : me.data;
  const [role, setRole] = useState("");
  const reviews = useQuery({ queryKey: ["reviews", id, role], enabled: Boolean(id), queryFn: () => api.reviews(id, role) });
  const completed = useQuery({
    queryKey: ["completed", id, role || "as_customer"],
    enabled: Boolean(id),
    queryFn: () => api.completed(id, role === "as_executor" ? "as_executor" : "as_customer"),
  });
  if (!profile) return <p className="screen muted">{t("loading")}</p>;

  if (edit && me.data) {
    return (
      <form className="screen" onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const file = data.get("avatar");
        const body = new FormData();
        body.set("name", String(data.get("name") || ""));
        body.set("city", String(data.get("city") || ""));
        body.set("about", String(data.get("about") || ""));
        body.set("specialization", String(data.get("specialization") || ""));
        void (async () => {
          if (file instanceof File && file.size) body.set("avatar", await compressImage(file));
          await api.updateMe(body);
          location.assign("/profile");
        })();
      }}>
        <h1>{t("profile.edit")}</h1>
        <input className="field" name="name" defaultValue={me.data.name} placeholder={t("profile.name")} required />
        <input className="field" name="city" defaultValue={me.data.city} placeholder={t("create.city")} />
        <textarea className="area" name="about" defaultValue={me.data.about} placeholder={t("profile.about")} />
        <input className="field" name="specialization" defaultValue={me.data.settings.specialization || ""} placeholder={t("profile.specialization")} />
        <input type="file" name="avatar" accept="image/jpeg,image/png,image/webp" />
        <button className="btn" type="submit">{t("profile.save")}</button>
      </form>
    );
  }

  return (
    <main className="screen">
      <div className="row">
        {profile.avatar ? <img className="avatar" src={profile.avatar} alt="" /> : <div className="avatar" />}
        <div>
          <h1>{profile.name || "—"}</h1>
          <p className="muted">{profile.username ? `@${profile.username}` : ""} {profile.city}</p>
          <p className="stars">{"★".repeat(Math.round(profile.ratingAvg || 0))} {profile.ratingAvg} ({profile.ratingCount})</p>
          {profile.isVerified && <span className="badge">{t("profile.verified")}</span>}
        </div>
      </div>
      {profile.about && <p>{profile.about}</p>}
      {!publicView && me.data?.quota && (
        <article className="card"><div className="body">
          <span>{t("profile.quota")}: {me.data.quota.bonusSlots}</span>
          {me.data.trialUntil && <span>{t("profile.trial", { date: me.data.trialUntil.slice(0, 10) })}</span>}
          {me.data.subscriptionUntil && <span>{t("profile.sub", { date: me.data.subscriptionUntil.slice(0, 10) })}</span>}
        </div></article>
      )}
      {!publicView && <Link className="btn ghost" to="/profile/edit">{t("profile.edit")}</Link>}
      <div className="chips" style={{ padding: 0 }}>
        <button className={role === "" ? "chip on" : "chip"} onClick={() => setRole("")}>{t("profile.reviews")}</button>
        <button className={role === "as_customer" ? "chip on" : "chip"} onClick={() => setRole("as_customer")}>{t("profile.asCustomer")}</button>
        <button className={role === "as_executor" ? "chip on" : "chip"} onClick={() => setRole("as_executor")}>{t("profile.asExecutor")}</button>
      </div>
      {reviews.data?.items.map((review) => (
        <article key={review.id} className="card"><div className="body">
          <strong>{review.author?.name}</strong>
          <span className="stars">{"★".repeat(review.rating)}</span>
          <p>{review.text}</p>
        </div></article>
      ))}
      <h2>{role === "as_executor" ? t("profile.completedExec") : t("profile.completedCust")}</h2>
      {completed.data?.items.map((item) => <Link key={item.id} to={`/listings/${item.id}`}>{item.title} · {item.city}</Link>)}
    </main>
  );
}
