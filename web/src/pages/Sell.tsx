import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../app/AppContext";
import { useManyEvents, useMerchant, useNow } from "../app/queries";
import { useAction } from "../app/useAction";
import { rows, nowAt } from "../lib/schedule";
import { parseUnits, pct, planSummary, statusName, tok, duration } from "../lib/format";
import { plain } from "../lib/errors";
import type { Item, ListForm } from "../lib/api/types";
import { MiniRail, Rail } from "../components/Rail";
import { KindGlyph } from "../components/Cards";
import { Activity } from "../components/Activity";
import { Empty, Money, PageHead, Segmented, Skeleton, StatusChip, Tip } from "../components/ui";
import { StepList } from "../components/StepList";

const PRESETS = [
  { key: "demo4", label: "Demo: 4 payments, 2 min apart", count: 4, interval: 120, grace: 90, downPct: 25 },
  { key: "demo3", label: "Demo: 3 payments, 3 min apart", count: 3, interval: 180, grace: 120, downPct: 20 },
  { key: "weekly", label: "3 weekly payments", count: 3, interval: 604800, grace: 259200, downPct: 25 },
  { key: "monthly", label: "4 monthly payments", count: 4, interval: 2592000, grace: 604800, downPct: 20 },
];
const INTERVALS: [number, string][] = [[120, "2 min"], [180, "3 min"], [300, "5 min"], [3600, "1 hour"], [86400, "1 day"], [604800, "1 week"], [2592000, "30 days"]];
const KINDS = ["Event pass", "Software licence", "Course seat", "Game item"];

interface Draft {
  name: string;
  kind: string;
  price: string;
  down: string;
  count: string;
  interval: string;
  grace: string;
  restock: string;
}

/** Same checks as the old site and Layby.list (interval ≥ 120 s here, grace 60..interval, restock ≤ 20%). */
function read(d: Draft): ListForm {
  const name = d.name.trim();
  if (!name) throw plain("Give the item a name.");
  const price = parseUnits(d.price, 6);
  if (price <= 0n) throw plain("The price must be more than zero.");
  const downBps = Math.round(Number(d.down) * 100);
  const count = Number(d.count);
  const interval = Number(d.interval);
  const grace = Number(d.grace);
  const restockBps = Math.round(Number(d.restock) * 100);
  if (!(Number.isInteger(count) && count >= 1 && count <= 12)) throw plain("Choose between 1 and 12 payments.");
  if (!(downBps >= 0 && downBps <= 10000)) throw plain("The down payment must be between 0% and 100%.");
  if (!(interval >= 120)) throw plain("Payments must be at least 2 minutes apart.");
  if (!(grace >= 60 && grace <= interval)) throw plain("The grace period must be at least 60 seconds and no longer than the gap between payments.");
  if (!(restockBps >= 0 && restockBps <= 2000)) throw plain("The restock fee can be at most 20%.");
  return { name: name.slice(0, 60), kind: d.kind.slice(0, 40), price, downBps, count, interval, grace, restockBps };
}

type F = "all" | "listed" | "active" | "done" | "ended";

export function Sell() {
  const { me, connect, api } = useApp();
  const now = useNow(5000);
  const m = useMerchant();
  const action = useAction();
  const [preset, setPreset] = useState("demo4");
  const [d, setD] = useState<Draft>({ name: "Demo festival pass", kind: "Event pass", price: "20", down: "25", count: "4", interval: "120", grace: "90", restock: "10" });
  const [f, setF] = useState<F>("all");
  const [delisting, setDelisting] = useState<number | null>(null);
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setD({ ...d, [k]: e.target.value });

  let form: ListForm | null = null;
  let formErr: string | null = null;
  try {
    form = read(d);
  } catch (e) {
    formErr = (e as Error).message;
  }

  const mine = m.data?.items || [];
  const sold = mine.filter((x) => x.plan.start);
  const byId = useMemo(() => new Map<number, Item>(mine.map((x) => [x.id, x])), [mine]);
  const { events, loading } = useManyEvents(sold.map((x) => x.id));
  const group = (x: Item): F => {
    const s = statusName(x.status);
    return s === "Listed" ? "listed" : s === "Active" ? "active" : s === "PaidOff" ? "done" : "ended";
  };
  const shown = mine.filter((x) => f === "all" || group(x) === f);
  const count = (g: F) => mine.filter((x) => group(x) === g).length;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!me) return connect();
    const r = await action.run(async (L) => api.mintAndList(L, read(d)), { done: "Listed. It's in the shop now." });
    if (r.ok) setD({ ...d, name: "" });
  };

  return (
    <div className="space-y-10">
      <PageHead
        title="Sell"
        sub={
          <>
            List a digital item with a payment plan. Layby holds it while the buyer pays and sends it to them on the last payment. You're paid when the plan completes, minus a{" "}
            <Tip tip="The protocol fee is fixed in the contract and capped at 3%. It's only taken when a plan is paid off.">{m.data ? pct(m.data.feeBps) : "1%"} fee</Tip>.
          </>
        }
      />

      {me && (
        <section aria-label="Earnings" className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="card p-4">
            <p className="text-sm text-soft">Earned</p>
            {m.data ? <Money v={m.data.earned} size="md" count /> : <Skeleton className="h-7 w-24" />}
          </div>
          <div className="card p-4">
            <p className="text-sm text-soft">
              <Tip tip="Buyers' payments on plans still running. Escrow pays you out in one step when each plan ends.">Held in escrow</Tip>
            </p>
            {m.data ? <Money v={m.data.escrow} size="md" count /> : <Skeleton className="h-7 w-24" />}
          </div>
          <div className="card p-4">
            <p className="text-sm text-soft">For sale</p>
            <p className="font-display text-xl font-semibold">{count("listed")}</p>
          </div>
          <div className="card p-4">
            <p className="text-sm text-soft">Sold</p>
            <p className="font-display text-xl font-semibold">{sold.length}</p>
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1.05fr_1fr]">
        <form className="card p-6" onSubmit={submit} noValidate aria-labelledby="mint">
          <h2 id="mint" className="text-xl font-semibold">
            Mint a demo pass and list it
          </h2>
          <fieldset className="mt-4">
            <legend className="label">Plan</legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {PRESETS.map((p) => (
                <label key={p.key} className={`flex cursor-pointer items-center gap-2 rounded-md border-2 px-3 py-2 text-sm font-bold ${preset === p.key ? "border-sea bg-sea/5" : "border-line/10"}`}>
                  <input
                    type="radio"
                    name="preset"
                    value={p.key}
                    checked={preset === p.key}
                    onChange={() => {
                      setPreset(p.key);
                      setD({ ...d, count: String(p.count), interval: String(p.interval), grace: String(p.grace), down: String(p.downPct) });
                    }}
                    className="accent-[rgb(var(--sea))]"
                  />
                  {p.label}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="sm:col-span-2">
              <span className="label">Item name</span>
              <input className="field" maxLength={60} value={d.name} onChange={set("name")} required />
            </label>
            <label>
              <span className="label">Kind</span>
              <select className="field" value={d.kind} onChange={set("kind")}>
                {KINDS.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            <label>
              <span className="label">Price in tUSD8</span>
              <input className="field" inputMode="decimal" value={d.price} onChange={set("price")} />
            </label>
            <label>
              <span className="label">Down payment %</span>
              <input className="field" type="number" min={0} max={100} value={d.down} onChange={set("down")} />
            </label>
            <label>
              <span className="label">Instalments</span>
              <input className="field" type="number" min={1} max={12} value={d.count} onChange={set("count")} />
            </label>
            <label>
              <span className="label">Time between payments</span>
              <select className="field" value={d.interval} onChange={set("interval")}>
                {INTERVALS.map(([v, t]) => (
                  <option key={v} value={v}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="label">Grace period, seconds</span>
              <input className="field" type="number" min={60} value={d.grace} onChange={set("grace")} />
            </label>
            <label>
              <span className="label">Restock fee %</span>
              <input className="field" type="number" min={0} max={20} value={d.restock} onChange={set("restock")} />
            </label>
          </div>
          <div className="mt-6 rounded-md bg-line/5 p-4">
            {form ? (
              <>
                <p className="mb-5 text-sm text-soft">
                  Buyers see {tok(form.price)}, {planSummary(form)}. Each window stays open {duration(form.grace)}.
                </p>
                <Rail rows={rows(form, null, now)} progress={0} />
              </>
            ) : (
              <p className="text-sm font-bold text-brick" role="alert">
                {formErr}
              </p>
            )}
          </div>
          <button className="btn-primary mt-5 w-full sm:w-auto sm:px-6" type="submit" disabled={action.busy || (!!me && !form)}>
            {!me ? "Connect wallet to list" : action.busy ? "Check your wallet" : "Mint and list"}
          </button>
          <p className="mt-2 text-xs text-soft">Three transactions: mint the pass, let Layby hold it, list it.</p>
          <StepList steps={action.steps} error={action.error} />
        </form>

        <section aria-labelledby="listings">
          <div className="mb-4 flex flex-col gap-3">
            <h2 id="listings" className="text-xl font-semibold">
              Your listings
            </h2>
            {me && mine.length > 0 && (
              <Segmented<F>
                label="Filter listings"
                value={f}
                onChange={setF}
                options={[
                  { v: "all", t: "All", n: mine.length },
                  { v: "listed", t: "For sale", n: count("listed") },
                  { v: "active", t: "Paying", n: count("active") },
                  { v: "done", t: "Paid off", n: count("done") },
                  { v: "ended", t: "Ended", n: count("ended") },
                ]}
              />
            )}
          </div>
          {!me ? (
            <Empty title="Connect to see your listings" action={<button className="btn-primary" onClick={connect}>Connect wallet</button>}>
              Your listings, buyers' progress and earnings appear here.
            </Empty>
          ) : m.isLoading ? (
            <Skeleton className="h-40" />
          ) : !shown.length ? (
            <Empty title={mine.length ? "None in this group" : "Nothing listed yet"}>{mine.length ? "Try another filter." : "Your first listing appears here."}</Empty>
          ) : (
            <ul className="space-y-3">
              {shown.map((it) => {
                const started = !!it.plan.start;
                const rs = rows(it.listing, started ? it.plan : null, now);
                const s = statusName(it.status);
                return (
                  <li key={it.id} className="card p-4">
                    <div className="flex items-start justify-between gap-3">
                      <Link to={started ? `/plan/${it.id}` : `/item/${it.id}`} className="flex min-h-[40px] min-w-0 items-center gap-3">
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-mint/25 text-sea">
                          <KindGlyph kind={it.meta.kind} className="h-5 w-5" />
                        </span>
                        <span className="truncate font-display font-semibold hover:underline">{it.meta.name}</span>
                      </Link>
                      <StatusChip status={it.status} />
                    </div>
                    <div className="mt-3">
                      <MiniRail rows={rs} progress={s === "Active" ? nowAt(it.listing, it.plan, now) : started ? rs[Math.min(it.plan.paidCount, it.listing.count)].at : 0} released={s === "PaidOff"} ended={s === "Foreclosed" || s === "Cancelled"} />
                    </div>
                    <p className="mt-2 text-sm text-soft">
                      {tok(it.listing.price)}. {planSummary(it.listing)}.{s === "Active" ? ` ${tok(it.plan.paid)} paid so far, held until the plan ends.` : ""}
                    </p>
                    {s === "Listed" && (
                      <button
                        className="btn-quiet btn-sm mt-3"
                        disabled={action.busy}
                        onClick={async () => {
                          setDelisting(it.id);
                          await action.run((L) => api.delist(L, it.id), { done: "Listing withdrawn. The item is back in your wallet." });
                          setDelisting(null);
                        }}
                      >
                        {delisting === it.id ? "Withdrawing" : "Withdraw listing"}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {me && sold.length > 0 && (
        <section aria-labelledby="sales">
          <h2 id="sales" className="mb-4 text-xl font-semibold">
            Sales history
          </h2>
          <Activity events={events} items={byId} loading={loading} />
        </section>
      )}
    </div>
  );
}
