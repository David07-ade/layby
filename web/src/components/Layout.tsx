import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useApp } from "../app/AppContext";
import { short } from "../lib/format";
import { CFG } from "../lib/config";
import { Wash } from "./Background";

export function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2 rounded-md font-display text-xl font-semibold tracking-tight" aria-label="Layby home">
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

export function Layout({ children }: { children: ReactNode }) {
  const { demo, me } = useApp();
  const loc = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [loc.pathname]);
  const home = me ? "Dashboard" : "Home";

  return (
    <div className="relative min-h-screen pb-24 md:pb-0">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[80] focus:rounded-md focus:bg-ink focus:px-3 focus:py-2 focus:text-bg">
        Skip to content
      </a>
      <Wash />
      {demo && (
        <div className="bg-[#0C2D29] text-[#E3F1EB] dark:border-b dark:border-line/10">
          <div className="mx-auto flex max-w-page items-center justify-between gap-3 px-4 py-2 text-sm md:px-6">
            <p>
              <span className="font-bold">Demo mode.</span> Sample data, nothing touches the chain.
            </p>
            <a href="/?demo=0" className="shrink-0 font-bold underline underline-offset-2">
              Leave demo
            </a>
          </div>
        </div>
      )}
      <header className="sticky top-0 z-40 border-b border-line/10 bg-bg/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-page items-center justify-between gap-4 px-4 md:px-6">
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
          </nav>
          <div className="flex items-center gap-1.5">
            <ThemeToggle />
            <WalletButton />
          </div>
        </div>
      </header>

      <main id="main" className="mx-auto max-w-page px-4 py-6 md:px-6 md:py-10">
        {children}
      </main>

      <footer className="mx-auto max-w-page px-4 pb-10 pt-6 text-sm text-soft md:px-6">
        <div className="flex flex-col gap-2 border-t border-line/10 pt-6 md:flex-row md:justify-between">
          <p>Layby runs on Aevum testnet (chain {CFG.chainId}). Test money only.</p>
          <p className="flex flex-wrap gap-x-4 gap-y-1">
            <a className="link" href={`${CFG.explorer}/address/${CFG.layby}`} target="_blank" rel="noreferrer">
              Layby contract
            </a>
            <a className="link" href={CFG.faucet} target="_blank" rel="noreferrer">
              Faucet
            </a>
            {!demo && (
              <a className="link" href="/?demo=1">
                Try the demo
              </a>
            )}
          </p>
        </div>
      </footer>

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line/10 bg-surface/95 backdrop-blur-md md:hidden" aria-label="Main">
        <div className="grid grid-cols-4">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === "/"} className={({ isActive }) => `flex flex-col items-center gap-0.5 py-2.5 text-xs font-bold ${isActive ? "text-sea" : "text-soft"}`}>
              <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden>
                <path d={n.icon} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round" />
              </svg>
              {n.to === "/" ? home : n.t}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
