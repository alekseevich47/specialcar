import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { ApiError, api } from "../shared/api";
import type { PublicUser } from "../shared/types";

const tabs = ["all", "active", "progress", "done"] as const;

export function MyPage() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<(typeof tabs)[number]>("all");
  const [pick, setPick] = useState<string>("");
  const [people, setPeople] = useState<PublicUser[]>([]);
  const [error, setError] = useState("");
  const client = useQueryClient();
  const listings = useQuery({ queryKey: ["my", tab], queryFn: () => api.myListings(tab) });
  const deals = useQuery({ queryKey: ["deals"], queryFn: () => api.deals() });
  const action = useMutation({
    mutationFn: async (run: () => Promise<unknown>) => run(),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["my"] }),
    onError: (err) => setError(err instanceof ApiError ? t(`errors.${err.code}`, { defaultValue: t("errors.internal") }) : t("errors.internal")),
  });

  return (
    <main>
      <div className="screen">
        <h1>{t("tabs.my")}</h1>
        <div className="chips" style={{ padding: 0 }}>
          {tabs.map((item) => (
            <button key={item} className={tab === item ? "chip on" : "chip"} onClick={() => setTab(item)}>{t(`my.${item}`)}</button>
          ))}
        </div>
        {error && <p className="error">{error}</p>}
        {deals.data?.items.filter((deal) => deal.status === "confirmed").map((deal) => (
          <form key={`review-${deal.id}`} className="card" onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            data.set("dealId", deal.id);
            data.set("rating", String(data.get("rating") || "5"));
            void api.review(data).then(() => client.invalidateQueries({ queryKey: ["deals"] })).catch((err: unknown) => setError(err instanceof ApiError ? t(`errors.${err.code}`, { defaultValue: t("errors.internal") }) : t("errors.internal")));
          }}>
            <div className="body">
              <strong>{t("review.title")}: {deal.title}</strong>
              <input className="field" name="rating" type="number" min={1} max={5} defaultValue={5} />
              <textarea className="area" name="text" minLength={40} required placeholder={t("review.text")} />
              <input type="file" name="photos" accept="image/jpeg,image/png,image/webp" />
              <p className="muted">{t("review.bonus")}</p>
              <button className="btn" type="submit">{t("review.send")}</button>
            </div>
          </form>
        ))}
        {deals.data?.items.filter((deal) => deal.status === "pending" && deal.mine === "counterparty").map((deal) => (
          <article key={deal.id} className="card"><div className="body">
            <strong>{deal.title}</strong>
            <span className="muted">{t("deals.pending")}</span>
            <div className="row">
              <button className="btn" onClick={() => void api.confirmDeal(deal.id).then(() => client.invalidateQueries({ queryKey: ["deals"] }))}>{t("deals.confirm")}</button>
              <button className="btn ghost" onClick={() => void api.declineDeal(deal.id).then(() => client.invalidateQueries({ queryKey: ["deals"] }))}>{t("deals.decline")}</button>
            </div>
          </div></article>
        ))}
        {listings.data?.items.map((item) => (
          <article key={item.id} className="card">
            <Link to={`/listings/${item.id}`}><div className="body">
              {item.photos[0] && <img className="photo" src={item.photos[0]} alt="" />}
              <span className="badge">{t(`status.${item.status}`)}</span>
              <strong>{item.title}</strong>
              <span className="muted">{item.description.slice(0, 120)}</span>
              <span>👁 {item.viewsCount} · ✉ {item.contactCount || 0}</span>
            </div></Link>
            <div className="body wrap">
              <Link className="chip" to={`/create?edit=${item.id}`}>{t("my.edit")}</Link>
              <button className="chip" onClick={() => action.mutate(() => api.archive(item.id))}>{t("my.archive")}</button>
              <button className="chip" onClick={() => action.mutate(() => api.renew(item.id))}>{t("my.renew")}</button>
              <button className="chip" onClick={() => {
                setPick(item.id);
                void api.listingContacts(item.id).then((res) => setPeople(res.items));
              }}>{t("my.doneAction")}</button>
              <button className="chip" onClick={() => action.mutate(() => api.removeListing(item.id))}>{t("my.delete")}</button>
            </div>
          </article>
        ))}
        {pick && (
          <section className="card"><div className="body">
            <strong>{t("my.pick")}</strong>
            {people.map((person) => (
              <button key={person.id} className="menu-item" onClick={() => {
                void api.createDeal(pick, person.id).then(() => {
                  setPick("");
                  void client.invalidateQueries({ queryKey: ["my"] });
                }).catch((err: unknown) => setError(err instanceof ApiError ? t(`errors.${err.code}`, { defaultValue: t("errors.internal") }) : t("errors.internal")));
              }}>{person.name}</button>
            ))}
          </div></section>
        )}
      </div>
    </main>
  );
}
