// Animated backgrounds. The motif is the payment cycle: concentric, dashed orbits that turn very slowly,
// like the countdown ring. They sit behind content at low contrast; money always sits on solid cards.

export function Orbits({ className = "" }: { className?: string }) {
  const rings = [
    { r: 120, dash: "2 10", w: 1.5, cls: "drift" },
    { r: 190, dash: "60 18", w: 2, cls: "drift-rev" },
    { r: 260, dash: "3 14", w: 1.5, cls: "drift" },
    { r: 330, dash: "140 30 20 30", w: 2, cls: "drift-rev" },
    { r: 400, dash: "2 18", w: 1.5, cls: "drift" },
  ];
  return (
    <div className={`pointer-events-none absolute inset-0 overflow-hidden [mask-image:radial-gradient(ellipse_75%_80%_at_65%_35%,black_45%,transparent_100%)] ${className}`} aria-hidden>
      <div className="breathe absolute -right-40 -top-56 h-[44rem] w-[44rem] rounded-full bg-[radial-gradient(closest-side,rgb(var(--mint)/.35),transparent)] blur-2xl" />
      <div className="breathe absolute -left-56 top-40 h-[30rem] w-[30rem] rounded-full bg-[radial-gradient(closest-side,rgb(var(--sea)/.16),transparent)] blur-2xl" style={{ animationDelay: "-4s" }} />
      <svg className="absolute -right-48 -top-48 h-[900px] w-[900px] text-sea opacity-[.22] dark:text-mint dark:opacity-[.18]" viewBox="0 0 900 900">
        {rings.map((g) => (
          <g key={g.r} className={g.cls}>
            <circle cx="450" cy="450" r={g.r} fill="none" stroke="currentColor" strokeWidth={g.w} strokeDasharray={g.dash} />
          </g>
        ))}
        <g className="drift">
          <circle cx={450 + 190} cy="450" r="6" fill="currentColor" />
          <circle cx="450" cy={450 - 330} r="5" fill="currentColor" />
        </g>
      </svg>
    </div>
  );
}

/** A quiet wash for app pages: a mint glow that breathes at the top edge. */
export function Wash() {
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 -z-10 h-[28rem] overflow-hidden" aria-hidden>
      <div className="breathe absolute left-1/2 top-[-18rem] h-[34rem] w-[70rem] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgb(var(--mint)/.28),transparent)] blur-2xl" />
    </div>
  );
}
