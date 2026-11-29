import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router-dom";
import { z } from "zod";
import { ApiError, api } from "../shared/api";
import { compressImage } from "../shared/messenger";
import type { Kind, PriceType } from "../shared/types";

const schema = z.object({
  kind: z.enum(["order", "service"]),
  category: z.string().min(1),
  title: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(2000),
  city: z.string().trim().min(1).max(80),
  priceType: z.enum(["fixed", "hour", "shift", "m3", "km", "negotiable"]),
  price: z.coerce.number().min(0).max(1_000_000_000),
  radiusKm: z.coerce.number().min(0).max(2000).optional(),
});

export function CreatePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const editId = params.get("edit") || "";
  const categories = useQuery({ queryKey: ["categories"], queryFn: () => api.categories() });
  const quota = useQuery({ queryKey: ["quota"], queryFn: () => api.quota() });
  const [step, setStep] = useState(editId ? 1 : 0);
  const [kind, setKind] = useState<Kind>("order");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<z.infer<typeof schema> | null>(null);

  function readForm(form: HTMLFormElement) {
    const data = new FormData(form);
    return schema.safeParse({
      kind,
      category: data.get("category"),
      title: data.get("title"),
      description: data.get("description"),
      city: data.get("city"),
      priceType: data.get("priceType"),
      price: data.get("priceType") === "negotiable" ? 0 : data.get("price"),
      radiusKm: kind === "service" ? data.get("radiusKm") : 0,
    });
  }

  async function publish(values: z.infer<typeof schema>, form: HTMLFormElement) {
    const body = new FormData();
    Object.entries(values).forEach(([key, value]) => body.set(key, String(value ?? "")));
    const raw = new FormData(form);
    body.set("params", JSON.stringify({
      deadline: raw.get("deadline") || "",
      needsOperator: raw.get("needsOperator") === "on",
      needsDelivery: raw.get("needsDelivery") === "on",
      model: raw.get("model") || "",
      year: raw.get("year") || "",
      withOperator: raw.get("withOperator") === "on",
    }));
    if (raw.get("deadline")) body.set("deadline", String(raw.get("deadline")));
    for (const file of files.slice(0, 8)) body.append("photos", await compressImage(file), "photo.jpg");
    const saved = editId ? await api.updateListing(editId, body) : await api.createListing(body);
    navigate(`/listings/${saved.id}`);
  }

  return (
    <main className="screen">
      <h1>{t("create.title")}</h1>
      {step === 0 && (
        <>
          <button className={kind === "order" ? "choice on" : "choice"} onClick={() => setKind("order")}>
            <strong>{t("kind.order")}</strong>
            <p className="muted">{t("create.orderHint")}</p>
          </button>
          <button className={kind === "service" ? "choice on" : "choice"} onClick={() => setKind("service")}>
            <strong>{t("kind.service")}</strong>
            <p className="muted">{t("create.serviceHint")}</p>
          </button>
          {quota.data && <p className="muted">{t("profile.quota")}: {quota.data.bonusSlots}. {quota.data.trialUntil ? t("profile.trial", { date: quota.data.trialUntil.slice(0, 10) }) : ""}</p>}
          <button className="btn" onClick={() => setStep(1)}>{t("create.next")}</button>
        </>
      )}
      {step > 0 && (
        <form className="screen" style={{ padding: 0 }} onSubmit={(event) => {
          event.preventDefault();
          const parsed = readForm(event.currentTarget);
          if (!parsed.success) {
            setError(t("errors.validation"));
            return;
          }
          if (step === 1) {
            setPreview(parsed.data);
            setStep(2);
            return;
          }
          void publish(parsed.data, event.currentTarget).catch((err: unknown) => {
            setError(err instanceof ApiError ? t(`errors.${err.code}`, { defaultValue: t("errors.internal") }) : t("errors.internal"));
          });
        }}>
          <select className="select" name="category" required defaultValue="">
            <option value="" disabled>{t("search.categories")}</option>
            {categories.data?.items.map((item) => <option key={item.slug} value={item.slug}>{item.title}</option>)}
          </select>
          <input className="field" name="title" maxLength={80} required placeholder={t("create.titleField")} />
          <textarea className="area" name="description" maxLength={2000} required placeholder={t("create.description")} />
          <input className="field" name="city" required placeholder={t("create.city")} />
          {kind === "service" && <input className="field" name="radiusKm" type="number" min={0} placeholder={t("create.radius")} />}
          <select className="select" name="priceType" defaultValue="negotiable">
            {(["fixed", "hour", "shift", "m3", "km", "negotiable"] as PriceType[]).map((item) => <option key={item} value={item}>{t(`price.${item}`)}</option>)}
          </select>
          <input className="field" name="price" type="number" min={0} placeholder={t("create.price")} />
          <label className="muted">{t("create.photos")}<input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => setFiles(Array.from(event.target.files || []).slice(0, 8))} /></label>
          {kind === "order" && (
            <>
              <input className="field" name="deadline" type="date" />
              <label><input type="checkbox" name="needsOperator" /> {t("create.needsOperator")}</label>
              <label><input type="checkbox" name="needsDelivery" /> {t("create.needsDelivery")}</label>
            </>
          )}
          {kind === "service" && (
            <>
              <input className="field" name="model" placeholder={t("create.model")} />
              <input className="field" name="year" placeholder={t("create.year")} />
              <label><input type="checkbox" name="withOperator" /> {t("create.withOperator")}</label>
            </>
          )}
          {error && <p className="error">{error}</p>}
          {step === 2 && preview && (
            <article className="card"><div className="body">
              <span className="badge">{t(`kind.${preview.kind}`)}</span>
              <strong>{preview.title}</strong>
              <p>{preview.description}</p>
              <span>{preview.city} · {preview.priceType === "negotiable" ? t("price.negotiable") : `${preview.price} ₽`}</span>
              <span className="muted">{files.length} фото</span>
            </div></article>
          )}
          <button className="btn" type="submit">{step === 1 ? t("create.preview") : t("create.publish")}</button>
        </form>
      )}
    </main>
  );
}
