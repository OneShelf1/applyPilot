/** Privacy page: pick who your data goes to, and the plane carries exactly what they get. */
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { useEffect, useState } from "react";
import { Icon } from "./icons";
import { Plane } from "./plane";
import { cx } from "./ui";

const routes = [
  { to: "Google Gemini", when: "When AI is on", gets: ["Your resume PDF, to read it", "Resume lines, the job posting and your letter"], not: "Your passwords" },
  { to: "An employer", when: "Only when you approve that application", gets: ["That one letter", "Your resume PDF, if you uploaded one"], not: "Your other applications" },
  { to: "Job sites", when: "At every search", gets: ["The roles you want", "The cities you want"], not: "Your name or resume" },
];

// The drawing is 300 × 300; the three destinations sit at these heights.
const endY = [50, 150, 250];
const point = (t: number, i: number) => {
  // Cubic curve from (0,150) to (300,endY), leaving and arriving level.
  const u = 1 - t;
  const ty = u * u * u * 150 + 3 * u * u * t * 150 + 3 * u * t * t * endY[i] + t * t * t * endY[i];
  const tx = 3 * u * u * t * 150 + 3 * u * t * t * 150 + t * t * t * 300;
  return [tx, ty] as const;
};

export function DataRoutes() {
  const still = useReducedMotion();
  const [on, setOn] = useState(1);
  const t = useMotionValue(still ? 1 : 0);
  const x = useTransform(t, (v) => point(v, on)[0]);
  const y = useTransform(t, (v) => point(v, on)[1]);
  const rotate = useTransform(t, (v) => {
    const [a, b] = [point(Math.max(0, v - 0.02), on), point(Math.min(1, v + 0.02), on)];
    return (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI + 45;
  });
  useEffect(() => {
    if (still) return;
    t.set(0);
    const flight = animate(t, 0.86, { duration: 1.1, ease: [0.45, 0, 0.2, 1], delay: 0.15 });
    return () => flight.stop();
  }, [on, still, t]);
  const r = routes[on];

  return (
    <div className="grid items-center gap-y-6 lg:grid-cols-[250px_300px_minmax(0,1fr)]">
      <div className="paper w-full max-w-[250px] -rotate-2 rounded-[4px] p-5 max-lg:hidden">
        <div className="text-base font-semibold">What they get</div>
        <motion.ul key={on} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }} className="mt-2.5 flex min-h-[84px] flex-col gap-2 text-sm leading-5">
          {r.gets.map((g) => <li key={g} className="flex gap-2"><span className="mt-0.5 text-accent-text"><Icon name="check" size={15} /></span>{g}</li>)}
        </motion.ul>
        <div className="mt-2 border-t border-line pt-3 text-base font-semibold">What they never get</div>
        <div className="mt-1.5 text-sm">{r.not}</div>
      </div>

      <div aria-hidden className="relative h-[300px] w-[300px] max-lg:hidden">
        <svg width={300} height={300} className="absolute inset-0 overflow-visible">
          {routes.map((_, i) => (
            <path key={i} d={`M0 150C150 150 150 ${endY[i]} 300 ${endY[i]}`} fill="none" strokeLinecap="round" strokeWidth={i === on ? 2.5 : 2} stroke={i === on ? "var(--accent)" : "var(--border-strong)"} strokeDasharray={i === on ? undefined : "2 9"} />
          ))}
        </svg>
        <motion.span style={{ x, y, rotate }} className="absolute left-0 top-0"><Plane size={52} className="-ml-[26px] -mt-[26px] block" /></motion.span>
      </div>

      <div className="flex flex-col gap-3 lg:h-[300px] lg:justify-between lg:gap-0">
        {routes.map((d, i) => (
          <div key={d.to}>
            <button
              type="button"
              aria-pressed={on === i}
              onClick={() => setOn(i)}
              className={cx("flex w-full flex-col items-start justify-center rounded-[20px] border-2 px-5 py-4 text-left transition-colors lg:h-[88px] lg:py-0", on === i ? "border-accent bg-accent text-on-accent" : "border-line-strong hover:bg-surface")}
            >
              <span className="font-display text-[22px] font-semibold leading-7">{d.to}</span>
              <span className={cx("text-sm leading-5", on !== i && "text-muted")}>{d.when}</span>
            </button>
            {on === i && (
              <div className="paper mt-2 rounded-[20px] p-5 text-sm leading-6 lg:hidden">
                <strong>Gets:</strong> {d.gets.join(". ")}.
                <br />
                <strong>Never gets:</strong> {d.not.toLowerCase()}.
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
