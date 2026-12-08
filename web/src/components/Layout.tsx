import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useApp } from "../app/AppContext";
import { short } from "../lib/format";
import { CFG } from "../lib/config";
import { Wash } from "./Background";

export function Logo() {
  return (
    <Link to="/" className="flex min-h-[40px] items-center gap-2 rounded-md font-display text-xl font-semibold tracking-tight" aria-label="Layby home">
      <svg viewBox="0 0 32 32" className="h-8 w-8" aria-hidden>
        <rect width="32" height="32" rx="9" fill="rgb(var(--ink))" />
        <circle cx="16" cy="16" r="9" fill="none" stroke="rgb(var(--mint))" strokeWidth="3" strokeDasharray="42 15" strokeLinecap="round" transform="rotate(-90 16 16)" />
        <circle cx="16" cy="16" r="3" fill="rgb(var(--mint))" />
      </svg>
      Layby
    </Link>
  );
}

function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#071C1A" : "#EEF4F1");
  }, [dark]);
  useEffect(() => {
    // follow the system until the visitor picks a theme
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const on = (e: MediaQueryListEvent) => {
      if (!localStorage.getItem("layby.theme")) setDark(e.matches);
    };
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const toggle = () =>
    setDark((d) => {
      try {
        localStorage.setItem("layby.theme", d ? "light" : "dark");
      } catch {
        /* ignore */
      }
      return !d;
    });
  return { dark, toggle };
}

function ThemeToggle() {
  const { dark, toggle } = useTheme();
  return (
    <button className="grid h-10 w-10 place-items-center rounded-md text-soft hover:bg-line/10 hover:text-ink" onClick={toggle} aria-label={dark ? "Use light theme" : "Use dark theme"} title={dark ? "Light theme" : "Dark theme"}>
      {dark ? (
        <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden>
          <circle cx="12" cy="12" r="4.5" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden>
          <path d="M20 14.5A8 8 0 119.5 4a6.5 6.5 0 0010.5 10.5z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
        </svg>
      )}
    </button>
  );
}

function WalletButton() {
  const { me, demo, connect, disconnect, wrongChain, switchToAevum } = useApp();
  if (demo)
    return (
      <span className="hidden items-center gap-2 rounded-md border border-line/20 px-3 py-2 text-sm font-bold sm:inline-flex" title="Demo buyer">
        <span className="h-2 w-2 rounded-full bg-mint" aria-hidden />
        {short(me)}
      </span>
    );
  if (wrongChain)
    return (
      <button className="btn-primary btn-sm" onClick={switchToAevum}>
        Switch to Aevum
      </button>
    );
  if (!me)
    return (
      <button className="btn-primary btn-sm" onClick={connect}>
        Connect wallet
      </button>
    );
  return (
    <button className="btn-quiet btn-sm" onClick={disconnect} title="Disconnect">
      <span className="h-2 w-2 rounded-full bg-mint" aria-hidden />
      {short(me)}
    </button>
  );
}

const NAV = [
  { to: "/", t: "Home", icon: "M3 11l9-7 9 7v9h-6v-6H9v6H3z" },
  { to: "/shop", t: "Shop", icon: "M4 7h16l-1.5 12h-13zM9 7a3 3 0 016 0" },
  { to: "/sell", t: "Sell", icon: "M3 12l9-9 9 9-9 9zM12 8v8M8 12h8" },
  { to: "/account", t: "Account", icon: "M4 7h16v12H4zM16 13h2M4 10h16" },
];
/** Reading pages: in the header on wide screens, as a fifth tab on phones, and in the footer. */
export const LEARN = [
  { to: "/how", t: "How it works" },
  { to: "/faq", t: "FAQ" },
  { to: "/docs", t: "Docs" },
  { to: "/spec", t: "Spec" },
];
const LEARN_ICON = "M4 5h6a2 2 0 012 2v12a2 2 0 00-2-2H4zM20 5h-6a2 2 0 00-2 2v12a2 2 0 012-2h6z";

export function Layout({ children }: { children: ReactNode }) {
  const { demo, me } = useApp();
  const loc = useLocation();
  useEffect(() => {
    // a link to a section (/spec#safety) lands on it; any other route change starts at the top
    if (loc.hash) {
      const t = window.setTimeout(() => document.getElementById(decodeURIComponent(loc.hash.slice(1)))?.scrollIntoView(), 60);
      return () => window.clearTimeout(t);
    }
    window.scrollTo(0, 0);
  }, [loc.pathname, loc.hash]);
  const home = me ? "Dashboard" : "Home";
  // the landing and the how-it-works page run edge to edge; app pages sit in the content column
  const full = (loc.pathname === "/" && !me) || loc.pathname === "/how";
  const learning = LEARN.some((x) => loc.pathname.startsWith(x.to));

  return (
    <div className="relative min-h-screen pb-24 md:pb-0">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[80] focus:rounded-md focus:bg-ink focus:px-3 focus:py-2 focus:text-bg">
        Skip to content
      </a>
      <Wash />
      {demo && (
        <div className="bg-[#0C2D29] text-[#E3F1EB] dark:border-b dark:border-line/10">
          <div className="wrap flex items-center justify-between gap-3 py-2 text-sm">
            <p>
              <span className="font-bold">Demo mode.</span> Sample data, nothing touches the chain.
            </p>
            <a href="/?demo=0" className="-my-2 inline-flex min-h-[40px] shrink-0 items-center font-bold underline underline-offset-2">
              Leave demo
            </a>
          </div>
        </div>
      )}
      <header className="sticky top-0 z-40 border-b border-line/10 bg-bg/80 backdrop-blur-md">
        <div className="wrap flex h-16 items-center justify-between gap-4">
          <Logo />
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
            {NAV.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.to === "/"}
                className={({ isActive }) => `rounded-md px-3 py-2 font-display font-semibold ${isActive ? "bg-line/10 text-ink" : "text-soft hover:text-ink"}`}
              >
                {n.to === "/" ? home : n.t}
              </NavLink>
            ))}
            <span className="mx-2 hidden h-5 w-px bg-line/15 lg:block" aria-hidden />
            {LEARN.filter((x) => x.to === "/how" || x.to === "/docs").map((n) => (
              <NavLink key={n.to} to={n.to} className={({ isActive }) => `hidden rounded-md px-3 py-2 font-display font-semibold lg:block ${isActive ? "bg-line/10 text-ink" : "text-soft hover:text-ink"}`}>
                {n.t}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-1.5">
            <ThemeToggle />
            <WalletButton />
          </div>
        </div>
      </header>

      <main id="main" className={full ? "" : "wrap py-6 md:py-10"}>
        {children}
      </main>

      <footer className="mt-10 border-t border-line/10 bg-surface/40">
        <div className="wrap grid grid-cols-2 gap-x-6 gap-y-8 py-10 text-sm md:grid-cols-[1.6fr_1fr_1fr_1fr]">
          <div className="col-span-2 md:col-span-1">
            <Logo />
            <p className="mt-3 max-w-xs text-soft">Pay for digital items in parts, in tUSD8 on Aevum testnet (chain {CFG.chainId}). Test money only; the contracts are unaudited.</p>
          </div>
          <FooterCol title="Use it">
            <FootLink to="/shop">Shop</FootLink>
            <FootLink to="/sell">Sell</FootLink>
            <FootLink to="/account">Account</FootLink>
            {demo ? <FootA href="/?demo=0">Leave the demo</FootA> : <FootA href="/?demo=1">Try the demo</FootA>}
          </FooterCol>
          <FooterCol title="Learn">
            {LEARN.map((x) => (
              <FootLink key={x.to} to={x.to}>
                {x.t}
              </FootLink>
            ))}
          </FooterCol>
          <FooterCol title="Onchain">
            <FootA href={`${CFG.explorer}/address/${CFG.layby}#code`}>Layby contract</FootA>
            <FootA href={`${CFG.explorer}/address/${CFG.token}`}>tUSD8 token</FootA>
            <FootA href={CFG.faucet}>Aevum faucet</FootA>
            <FootA href="https://github.com/David07-ade/layby">Source code</FootA>
          </FooterCol>
        </div>
      </footer>

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line/10 bg-surface/95 backdrop-blur-md md:hidden" aria-label="Main">
        <div className="grid grid-cols-5">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === "/"} className={({ isActive }) => `flex min-w-0 flex-col items-center gap-0.5 py-2.5 text-xs font-bold ${isActive ? "text-sea" : "text-soft"}`}>
              <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden>
                <path d={n.icon} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round" />
              </svg>
              <span className="max-w-full truncate px-0.5">{n.to === "/" ? (me ? "Plans" : "Home") : n.t}</span>
            </NavLink>
          ))}
          <NavLink to="/how" className={`flex min-w-0 flex-col items-center gap-0.5 py-2.5 text-xs font-bold ${learning ? "text-sea" : "text-soft"}`}>
            <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden>
              <path d={LEARN_ICON} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round" />
            </svg>
            Learn
          </NavLink>
        </div>
      </nav>
    </div>
  );
}

function FooterCol({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <p className="font-display font-semibold text-ink">{title}</p>
      <ul className="mt-2 space-y-0.5 text-soft">{children}</ul>
    </div>
  );
}
function FootLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <li>
      <Link className="link inline-flex min-h-[40px] min-w-[40px] items-center" to={to}>
        {children}
      </Link>
    </li>
  );
}
function FootA({ href, children }: { href: string; children: ReactNode }) {
  const ext = href.startsWith("http");
  return (
    <li>
      <a className="link inline-flex min-h-[40px] min-w-[40px] items-center" href={href} {...(ext ? { target: "_blank", rel: "noreferrer" } : {})}>
        {children}
      </a>
    </li>
  );
}
