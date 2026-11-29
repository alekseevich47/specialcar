import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ApiError, api } from "../shared/api";
import { messenger, readInit } from "../shared/messenger";

export function ListingPage() {
  const { id = "" } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const listing = useQuery({ queryKey: ["listing", id], queryFn: () => api.listing(id) });
  const [note, setNote] = useState("");
  const [reportOpen, setReportOpen] = useState(false);
  const contact = useMutation({
    mutationFn: () => api.contact(id),
    onSuccess: (result) => {
      messenger.haptic();
      if (result.url) messenger.openChat(result.url, readInit().platform === "max" ? "max" : "tg");
      else setNote(t("listing.fallback"));
    },
    onError: (error) => setNote(error instanceof ApiError ? t(`errors.${error.code}`, { defaultValue: t("errors.internal") }) : t("errors.internal")),
  });

  if (listing.isLoading) return <p className="screen muted">{t("loading")}</p>;
  if (!listing.data) return <p className="screen">{t("errors.not_found")}</p>;
  const item = listing.data;
  return (
    <main>
      <div className="screen">
        <button className="back" onClick={() => navigate(-1)}>{t("listing.back")}</button>
        <div className="gallery">
          {item.photos.length === 0 && <div className="photo" />}
          {item.photos.map((src) => <img key={src} src={src} alt="" />)}
        </div>
        <span className="badge">{t(`kind.${item.kind}`)}</span>
        <h1>{item.title}</h1>
        <p className="price">{item.priceType === "negotiable" ? t("price.negotiable") : `${item.price} ₽ · ${t(`price.${item.priceType}`)}`}</p>
        <p className="muted">{item.city}{item.radiusKm ? ` · ${item.radiusKm} км` : ""}</p>
        <p>{item.description}</p>
        {item.author && (
          <Link to={`/users/${item.author.id}`} className="card"><div className="body">
            <strong>{item.author.name}</strong>
            <span className="muted">★ {item.author.ratingAvg} · {item.author.ratingCount}</span>
          </div></Link>
        )}
        <div className="row">
          <button className="btn ghost" onClick={() => setReportOpen(true)}>{t("listing.report")}</button>
          <button className="btn ghost" onClick={() => messenger.share(item.share?.tg || location.href, item.title)}>{t("listing.share")}</button>
        </div>
        {note && <p className="error">{note}</p>}
        {reportOpen && (
          <form className="card" onSubmit={(event) => {
            event.preventDefault();
            const reason = new FormData(event.currentTarget).get("reason");
            void api.report({ targetType: "listing", targetId: item.id, reason: String(reason || "") }).then(() => setReportOpen(false));
          }}>
            <div className="body">
              <strong>{t("report.title")}</strong>
              <textarea className="area" name="reason" required minLength={3} placeholder={t("report.placeholder")} />
              <button className="btn" type="submit">{t("report.send")}</button>
            </div>
          </form>
        )}
      </div>
      <div className="dock"><button className="btn" onClick={() => contact.mutate()}>{t("listing.write")}</button></div>
    </main>
  );
}
