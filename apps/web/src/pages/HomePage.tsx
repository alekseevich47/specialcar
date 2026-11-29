import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../shared/api";
import type { Listing } from "../shared/types";

const ICONS: Record<string, string> = {
  excavators: "Э",
  loaders: "П",
  "dump-trucks": "С",
  cranes: "К",
  bulldozers: "Б",
  manipulators: "М",
  aerial: "А",
  rollers: "Кт",
  tow: "Эв",
  cargo: "Г",
  concrete: "Бт",
  other: "•",
};

export function HomePage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const category = params.get("category") || "";
  const kind = params.get("kind") || "";
  const sort = params.get("sort") || "new";
  const city = params.get("city") || "";
  const [text, setText] = useState(params.get("q") || "");
  const [focused, setFocused] = useState(false);
  const categories = useQuery({ queryKey: ["categories"], queryFn: () => api.categories() });
  const suggest = useQuery({
    queryKey: ["suggest", text],
    queryFn: () => api.suggest(text),
    enabled: focused,
  });

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setParams((current) => {
        const next = new URLSearchParams(current);
        if (text) next.set("q", text);
        else next.delete("q");
        return next;
      }, { replace: true });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [text, setParams]);

  const browsing = Boolean(text || category || kind || city);
  const feed = useInfiniteQuery({
    queryKey: ["listings", text, category, kind, sort, city],
    enabled: browsing,
    initialPageParam: "",
    queryFn: ({ pageParam }) => api.listings({
      q: text,
      category,
      kind,
      sort,
      city,
      cursor: pageParam,
    }),
    getNextPageParam: (last) => last.nextCursor || undefined,
  });
  const catName = categories.data?.items.find((item) => item.slug === category)?.title || category;
  const items = useMemo(() => feed.data?.pages.flatMap((page) => page.items) || [], [feed.data]);

  return (
    <main>
      <div className="top">
        <div className="row">
          {category && <button className="back" onClick={() => setParams({})}>{t("listing.back")}</button>}
          <input
            className="search"
            value={text}
            placeholder={category ? t("search.inCategory", { name: catName }) : t("search.placeholder")}
            onChange={(event) => setText(event.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => window.setTimeout(() => setFocused(false), 180)}
          />
        </div>
        {focused && suggest.data && (
          <div className="suggest">
            {suggest.data.categories.map((item) => (
              <button key={item.slug} onMouseDown={() => setParams({ category: item.slug })}>{item.title}</button>
            ))}
            {suggest.data.recent.length > 0 && <p className="muted" style={{ padding: "8px 14px" }}>{t("search.recent")}</p>}
            {suggest.data.recent.map((query) => <button key={query} onMouseDown={() => setText(query)}>{query}</button>)}
            {suggest.data.popular.map((query) => <button key={`p-${query}`} onMouseDown={() => setText(query)}>{query}</button>)}
          </div>
        )}
      </div>
      {browsing ? (
        <>
          <div className="chips">
            {["", "order", "service"].map((value) => (
              <button key={value || "all"} className={kind === value ? "chip on" : "chip"} onClick={() => patch(params, setParams, "kind", value)}>
                {t(value ? `kind.${value === "order" ? "order" : "service"}` : "filters.all")}
              </button>
            ))}
            <button className={sort === "new" ? "chip on" : "chip"} onClick={() => patch(params, setParams, "sort", "new")}>{t("filters.sortNew")}</button>
            <button className={sort === "price_asc" ? "chip on" : "chip"} onClick={() => patch(params, setParams, "sort", "price_asc")}>{t("filters.sortAsc")}</button>
            <input className="chip" style={{ width: 120 }} placeholder={t("filters.city")} defaultValue={city} onBlur={(event) => patch(params, setParams, "city", event.target.value)} />
          </div>
          <section className="list">
            {feed.isLoading && <div className="skeleton" />}
            {items.map((item) => <ListingCard key={item.id} item={item} />)}
            {!feed.isLoading && items.length === 0 && <p className="muted">{t("listing.empty")}</p>}
            {feed.hasNextPage && <button className="btn ghost" onClick={() => void feed.fetchNextPage()}>{t("loading")}</button>}
          </section>
        </>
      ) : (
        <section className="grid">
          {categories.data?.items.map((item) => (
            <button key={item.slug} className="tile" onClick={() => setParams({ category: item.slug })}>
              <span className="icon">{ICONS[item.slug] || item.title.slice(0, 1)}</span>
              <span>{item.title}</span>
            </button>
          ))}
        </section>
      )}
    </main>
  );
}

function patch(params: URLSearchParams, setParams: (next: URLSearchParams) => void, key: string, value: string) {
  const next = new URLSearchParams(params);
  if (value) next.set(key, value);
  else next.delete(key);
  setParams(next);
}

export function ListingCard({ item }: { item: Listing }) {
  const { t } = useTranslation();
  return (
    <Link to={`/listings/${item.id}`} className="card">
      {item.photos[0] ? <img className="photo" src={item.photos[0]} alt="" /> : <div className="photo" />}
      <div className="body">
        <span className="badge">{t(`kind.${item.kind}`)}</span>
        <strong>{item.title}</strong>
        <span className="muted">{item.city}</span>
        <span className="price">{item.priceType === "negotiable" ? t("price.negotiable") : `${item.price} ₽ · ${t(`price.${item.priceType}`)}`}</span>
        {item.author && <span className="muted">★ {item.author.ratingAvg} · {item.author.name}</span>}
      </div>
    </Link>
  );
}
