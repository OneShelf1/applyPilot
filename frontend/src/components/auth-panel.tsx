/**
 * The marigold side of the log-in and sign-up pages. The plane moves on one stop each time a field is filled in
 * correctly, and leaves when the form is sent. It only repeats what the form itself says, so it is hidden from
 * screen readers.
 */
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { useEffect } from "react";
import { Icon } from "./icons";
import { ease } from "./motion";
import { Plane } from "./plane";
import { cx } from "./ui";

export interface Stop {
  label: string;
  done: boolean;
}

// The path is drawn in a 560 × 150 box that scales with the panel.
const W = 560;
const H = 150;
const pathY = (t: number) => 122 - 92 * t + 11 * Math.sin(t * Math.PI * 3);
const line = Array.from({ length: 81 }, (_, i) => `${i ? "L" : "M"}${((i / 80) * W).toFixed(1)} ${pathY(i / 80).toFixed(1)}`).join("");

export function AuthPanel({ headline, stops = [], leaving = false }: { headline: string[]; stops?: Stop[]; leaving?: boolean }) {
  const still = useReducedMotion();
  const stopAt = (i: number) => (i + 0.5) / stops.length;
  const missing = stops.findIndex((s) => !s.done);
  const reached = missing === -1 ? stops.length : missing;
  const target = leaving ? 1.5 : !stops.length ? 0.8 : reached ? stopAt(reached - 1) : 0;

  const t = useMotionValue(still ? target : -0.25);
  useEffect(() => {
    if (still) {
      t.set(target);
      return;
    }
    const flight = animate(t, target, { duration: leaving ? 1.2 : 1, ease: leaving ? [0.5, 0, 0.9, 0.6] : ease });
    return () => flight.stop();
  }, [t, target, leaving, still]);
  const left = useTransform(t, (v) => `${v * 100}%`);
  const top = useTransform(t, (v) => `${(pathY(v) / H) * 100}%`);
  const trail = useTransform(t, (v) => Math.max(0, v * W));
  // The icon already points up and to the right, so 45° is added back to its heading.
  const rotate = useTransform(t, (v) => (Math.atan2(pathY(v + 0.01) - pathY(v - 0.01), 0.02 * W) * 180) / Math.PI + 45);

  return (
    <aside aria-hidden className="sun sticky top-0 flex h-screen min-h-[560px] flex-col justify-between overflow-hidden px-12 py-14 max-lg:hidden xl:px-16">
      <p className="font-display text-[min(6vw,88px)] font-extrabold leading-[0.92] tracking-[-0.03em] [font-stretch:112%]">
        {headline.map((l) => <span key={l} className="block whitespace-nowrap">{l}</span>)}
      </p>

      <div className="relative w-full" style={{ aspectRatio: `${W} / ${H}` }}>
        <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 size-full overflow-visible">
          <defs>
            <clipPath id="auth-flown"><motion.rect x={0} y={-60} height={H + 120} width={trail} /></clipPath>
          </defs>
          <path d={line} fill="none" stroke="currentColor" strokeOpacity={0.45} strokeWidth={2} strokeDasharray="2 9" strokeLinecap="round" />
          <path d={line} fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" clipPath="url(#auth-flown)" />
        </svg>
        {stops.map((s, i) => (
          <div key={s.label} className="absolute" style={{ left: `${stopAt(i) * 100}%`, top: `${(pathY(stopAt(i)) / H) * 100}%` }}>
            <span className={cx("absolute flex size-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-fg font-display text-[19px] font-bold transition-colors duration-300", s.done ? "bg-fg text-bg" : "bg-bg")}>
              {s.done ? <Icon name="check" size={19} strokeWidth={2.6} /> : i + 1}
            </span>
            <span className="absolute top-7 -translate-x-1/2 whitespace-nowrap font-display text-[19px] font-semibold">{s.label}</span>
          </div>
        ))}
        <motion.span style={{ left, top, rotate }} className="absolute z-10 block size-0">
          <Plane size={68} className="absolute -left-[34px] -top-[78px]" />
        </motion.span>
      </div>

      <p className="max-w-[26em] font-display text-[21px] font-medium leading-[1.35]">You approve every send. Every line comes from your resume. One button deletes everything.</p>
    </aside>
  );
}
