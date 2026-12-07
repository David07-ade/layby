import { Children, useCallback, useEffect, useState, type ReactNode } from "react";
import useEmblaCarousel from "embla-carousel-react";

/** Swipeable row with arrow buttons and dots. `slide` sets each slide's width class. */
export function Carousel({ children, label, slide = "basis-[86%] sm:basis-[48%] lg:basis-[32%]" }: { children: ReactNode; label: string; slide?: string }) {
  const [ref, embla] = useEmblaCarousel({ align: "start", containScroll: "trimSnaps" });
  const [sel, setSel] = useState(0);
  const [snaps, setSnaps] = useState<number[]>([]);
  const [can, setCan] = useState({ prev: false, next: false });

  const sync = useCallback(() => {
    if (!embla) return;
    setSel(embla.selectedScrollSnap());
    setSnaps(embla.scrollSnapList());
    setCan({ prev: embla.canScrollPrev(), next: embla.canScrollNext() });
  }, [embla]);
  useEffect(() => {
    if (!embla) return;
    sync();
    embla.on("select", sync).on("reInit", sync);
    return () => {
      embla.off("select", sync).off("reInit", sync);
    };
  }, [embla, sync]);

  const items = Children.toArray(children);
  return (
    <section aria-roledescription="carousel" aria-label={label} className="relative">
      <div className="overflow-hidden" ref={ref}>
        <div className="-ml-4 flex touch-pan-y">
          {items.map((c, i) => (
            <div key={i} className={`min-w-0 shrink-0 grow-0 pl-4 ${slide}`} role="group" aria-roledescription="slide" aria-label={`${i + 1} of ${items.length}`}>
              {c}
            </div>
          ))}
        </div>
      </div>
      {snaps.length > 1 && (
        <div className="mt-4 flex items-center justify-between gap-4">
          <div className="flex gap-1.5">
            {snaps.map((_, i) => (
              <button
                key={i}
                className={`h-2 rounded-full transition-all ${i === sel ? "w-6 bg-sea" : "w-2 bg-line/25 hover:bg-line/40"}`}
                aria-label={`Go to slide ${i + 1}`}
                aria-current={i === sel}
                onClick={() => embla?.scrollTo(i)}
              />
            ))}
          </div>
          <div className="flex gap-2">
            <button className="btn-quiet btn-sm h-9 w-9 !px-0" disabled={!can.prev} onClick={() => embla?.scrollPrev()} aria-label="Previous">
              <svg viewBox="0 0 20 20" className="h-4 w-4" aria-hidden>
                <path d="M12 4l-6 6 6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <button className="btn-quiet btn-sm h-9 w-9 !px-0" disabled={!can.next} onClick={() => embla?.scrollNext()} aria-label="Next">
              <svg viewBox="0 0 20 20" className="h-4 w-4" aria-hidden>
                <path d="M8 4l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
