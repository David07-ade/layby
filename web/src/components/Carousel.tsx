import { Children, useCallback, useEffect, useState, type ReactNode } from "react";
import useEmblaCarousel from "embla-carousel-react";
import { WheelGesturesPlugin } from "embla-carousel-wheel-gestures";

/**
 * Swipeable row with arrow buttons and dots. Drag with a finger or the mouse, scroll sideways with a trackpad
 * or a mouse wheel (shift + wheel), or use the arrows. `slide` sets each slide's width class.
 * Links inside slides still open on a click; Embla swallows the click that ends a drag.
 */
export function Carousel({ children, label, slide = "basis-[86%] sm:basis-[48%] lg:basis-[32%] 2xl:basis-[24%]" }: { children: ReactNode; label: string; slide?: string }) {
  const [ref, embla] = useEmblaCarousel({ align: "start", containScroll: "trimSnaps", dragFree: false }, [WheelGesturesPlugin({ forceWheelAxis: "x" })]);
  const [sel, setSel] = useState(0);
  const [snaps, setSnaps] = useState<number[]>([]);
  const [can, setCan] = useState({ prev: false, next: false });
  const [dragging, setDragging] = useState(false);

  const sync = useCallback(() => {
    if (!embla) return;
    setSel(embla.selectedScrollSnap());
    setSnaps(embla.scrollSnapList());
    setCan({ prev: embla.canScrollPrev(), next: embla.canScrollNext() });
  }, [embla]);
  useEffect(() => {
    if (!embla) return;
    sync();
    const down = () => setDragging(true);
    const up = () => setDragging(false);
    embla.on("select", sync).on("reInit", sync).on("pointerDown", down).on("pointerUp", up).on("settle", up);
    return () => {
      embla.off("select", sync).off("reInit", sync).off("pointerDown", down).off("pointerUp", up).off("settle", up);
    };
  }, [embla, sync]);

  const items = Children.toArray(children);
  const scrollable = snaps.length > 1;
  return (
    <section
      aria-roledescription="carousel"
      aria-label={label}
      className="relative"
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") embla?.scrollNext();
        if (e.key === "ArrowLeft") embla?.scrollPrev();
      }}
    >
      {/* the padding keeps card shadows from being cut off at the viewport's edges */}
      <div
        className={`-mx-3 -my-6 overflow-hidden px-3 py-6 ${scrollable ? "grab" : ""} ${dragging ? "is-dragging select-none" : ""}`}
        ref={ref}
        // a native link or image drag would steal the pointer from the carousel
        onDragStartCapture={(e) => e.preventDefault()}
      >
        <div className="-ml-4 flex touch-pan-y">
          {items.map((c, i) => (
            <div key={i} className={`min-w-0 shrink-0 grow-0 pl-4 ${slide}`} role="group" aria-roledescription="slide" aria-label={`${i + 1} of ${items.length}`}>
              {c}
            </div>
          ))}
        </div>
      </div>
      {scrollable && (
        <div className="mt-5 flex items-center justify-between gap-4">
          <p className="text-sm font-bold text-soft sm:hidden" aria-live="polite">
            {sel + 1} of {snaps.length}
          </p>
          <div className="hidden items-center sm:flex">
            {snaps.map((_, i) => (
              <button key={i} className="group grid h-10 w-7 place-items-center" aria-label={`Go to slide ${i + 1}`} aria-current={i === sel} onClick={() => embla?.scrollTo(i)}>
                <span className={`block h-2 rounded-full transition-all ${i === sel ? "w-6 bg-sea" : "w-2 bg-line/25 group-hover:bg-line/40"}`} />
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <button className="btn-quiet btn-sm h-10 w-10 !px-0" disabled={!can.prev} onClick={() => embla?.scrollPrev()} aria-label="Previous">
              <svg viewBox="0 0 20 20" className="h-4 w-4" aria-hidden>
                <path d="M12 4l-6 6 6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <button className="btn-quiet btn-sm h-10 w-10 !px-0" disabled={!can.next} onClick={() => embla?.scrollNext()} aria-label="Next">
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
