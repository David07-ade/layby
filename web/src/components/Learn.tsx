// Shared pieces for the reading pages: How it works, FAQ, Docs and Spec.
import { useEffect, useState, type ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { LEARN } from "./Layout";

/** The four reading pages as one row of tabs. */
export function LearnNav() {
  return (
    <nav aria-label="Learn" className="no-scrollbar -mx-1 flex max-w-full gap-1 overflow-x-auto px-1">
      {LEARN.map((x) => (
        <NavLink
          key={x.to}
          to={x.to}
          className={({ isActive }) => `inline-flex min-h-[40px] shrink-0 items-center rounded-full px-4 text-sm font-bold transition-colors ${isActive ? "bg-ink text-bg" : "text-soft hover:bg-line/10"}`}
        >
          {x.t}
        </NavLink>
      ))}
    </nav>
  );
}

export function LearnHead({ title, sub }: { title: string; sub: ReactNode }) {
  return (
    <header className="mb-10 md:mb-14">
      <LearnNav />
      <h1 className="mt-8 text-3xl font-semibold md:text-5xl">{title}</h1>
      <div className="mt-3 max-w-2xl text-lg text-soft">{sub}</div>
    </header>
  );
}

/** A code sample with a copy button. Lines and trailing comments starting with // are dimmed. */
export function Code({ children, title }: { children: string; title?: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1500);
    return () => clearTimeout(t);
  }, [done]);
  const text = children.replace(/^\n/, "").replace(/\s+$/, "");
  return (
    <div className="code my-5 overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-1.5">
        <span className="truncate text-xs font-bold text-[#A0C0B7]">{title || "TypeScript"}</span>
        <button
          type="button"
          className="-mr-2 inline-flex min-h-[40px] items-center rounded px-2 text-xs font-bold text-[#E3F1EB] hover:bg-white/10"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setDone(true);
            } catch {
              /* clipboard blocked */
            }
          }}
          aria-live="polite"
        >
          {done ? "Copied" : "Copy"}
        </button>
      </div>
      <pre>
        <code>
          {text.split("\n").map((line, i) => {
            const m = /(^|\s)(\/\/.*)$/.exec(line);
            return (
              <span key={i}>
                {m ? (
                  <>
                    {line.slice(0, m.index + m[1].length)}
                    <span className="c">{m[2]}</span>
                  </>
                ) : (
                  line
                )}
                {"\n"}
              </span>
            );
          })}
        </code>
      </pre>
    </div>
  );
}

/** Table that scrolls sideways inside itself on narrow screens instead of widening the page. */
export function Table({ head, rows, caption }: { head: ReactNode[]; rows: ReactNode[][]; caption?: string }) {
  return (
    <div className="my-5 overflow-x-auto rounded-md border border-line/[.12]">
      <table className="w-full min-w-[32rem] border-collapse text-left text-[0.95rem]">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead className="bg-line/[.04]">
          <tr>
            {head.map((h, i) => (
              <th key={i} scope="col" className="px-3 py-2.5 text-sm font-bold text-soft">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-line/10 align-top">
              {r.map((c, j) => (
                <td key={j} className="px-3 py-2.5">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export interface TocItem {
  id: string;
  t: string;
}

/** Two-column reading layout: a sticky contents list on wide screens, the text beside it. */
export function DocShell({ toc, children }: { toc: TocItem[]; children: ReactNode }) {
  const [active, setActive] = useState(toc[0]?.id);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (es) => {
        const hit = es.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (hit) setActive(hit.target.id);
      },
      { rootMargin: "-80px 0px -70% 0px" },
    );
    toc.forEach((x) => {
      const el = document.getElementById(x.id);
      if (el) io.observe(el);
    });
    return () => io.disconnect();
  }, [toc]);
  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[14rem_minmax(0,1fr)] xl:gap-16">
      <aside className="hidden lg:block">
        <nav aria-label="On this page" className="sticky top-24">
          <p className="mb-2 text-sm font-bold text-soft">On this page</p>
          <ul className="space-y-0.5 border-l border-line/10">
            {toc.map((x) => (
              <li key={x.id}>
                <a
                  href={`#${x.id}`}
                  className={`-ml-px block border-l-2 py-1.5 pl-3 text-sm ${active === x.id ? "border-sea font-bold text-ink" : "border-transparent text-soft hover:text-ink"}`}
                >
                  {x.t}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </aside>
      <div className="prose-doc min-w-0 max-w-[50rem]">{children}</div>
    </div>
  );
}

export function H2({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id} className="mb-3 mt-14 scroll-mt-24 text-2xl font-semibold first:mt-0 md:text-3xl">
      {children}
    </h2>
  );
}
export function H3({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <h3 id={id} className="mb-2 mt-8 scroll-mt-24 text-lg font-semibold md:text-xl">
      {children}
    </h3>
  );
}
export function P({ children }: { children: ReactNode }) {
  return <p className="my-3">{children}</p>;
}
