import { useState } from "react";
import { useItems, useNow } from "../app/queries";
import { Carousel } from "../components/Carousel";
import { ItemCard, PlanCard } from "../components/Cards";
import { Empty, PageHead, Segmented, Skeleton } from "../components/ui";

type Kind = "all" | "Event pass" | "Software licence" | "Course seat" | "Game item";

export function Shop() {
  const now = useNow(5000);
  const items = useItems();
  const [kind, setKind] = useState<Kind>("all");
  const all = items.data || [];
  const forSale = all.filter((x) => x.status === 1);
  const featured = [...forSale].sort((a, b) => (b.listing.price > a.listing.price ? 1 : -1)).slice(0, 4);
  const shown = forSale.filter((x) => kind === "all" || x.meta.kind === kind);
  const kinds = Array.from(new Set(forSale.map((x) => x.meta.kind)));
  const recent = all.filter((x) => x.plan.start).sort((a, b) => b.plan.start - a.plan.start).slice(0, 6);

  return (
    <div className="space-y-12">
      <PageHead
        title="Shop"
        sub="Every item is already held by Layby, so it can always be delivered. You pay part today and the rest on fixed days; it's yours on the last payment."
      />

      {items.isLoading && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-72" />
          ))}
        </div>
      )}
      {items.isError && <p className="text-brick">Couldn't reach Aevum just now. It'll retry shortly.</p>}

      {featured.length > 1 && (
        <section aria-labelledby="feat">
          <h2 id="feat" className="mb-4 text-xl font-semibold">
            Featured
          </h2>
          <Carousel label="Featured items" slide="basis-[86%] sm:basis-[60%] lg:basis-[42%]">
            {featured.map((it) => (
              <ItemCard key={it.id} it={it} now={now} />
            ))}
          </Carousel>
        </section>
      )}

      {!items.isLoading && (
        <section aria-labelledby="all">
          <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <h2 id="all" className="text-xl font-semibold">
              All items
            </h2>
            {kinds.length > 1 && (
              <Segmented<Kind>
                label="Filter by kind"
                value={kind}
                onChange={setKind}
                options={[{ v: "all" as Kind, t: "All", n: forSale.length }, ...kinds.map((k) => ({ v: k as Kind, t: k, n: forSale.filter((x) => x.meta.kind === k).length }))]}
              />
            )}
          </div>
          {shown.length ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {shown.map((it) => (
                <ItemCard key={it.id} it={it} now={now} />
              ))}
            </div>
          ) : (
            <Empty title="Nothing for sale right now">Sellers list items from the Sell page. Below are the latest plans people started, read live from Aevum.</Empty>
          )}
        </section>
      )}

      {recent.length > 0 && (
        <section aria-labelledby="recent">
          <h2 id="recent" className="mb-1 text-xl font-semibold">
            Recently bought
          </h2>
          <p className="mb-4 text-soft">Open any plan to see its full onchain history.</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {recent.map((it) => (
              <PlanCard key={it.id} it={it} now={now} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
