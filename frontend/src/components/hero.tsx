/**
 * Landing hero. A paper plane (the logo) flies through the four steps of the product, then holds at
 * the last one until the visitor approves: the page works the way ApplyPilot does.
 * Everything here is made up and stays in the browser.
 */
import { animate, motion, useInView, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { HeroPitch } from "./hero-pitch";
import { ease } from "./motion";
import { Plane } from "./plane";
import { Button, Cite, ScoreRing, SourceTile, cx } from "./ui";

const LAST = 3;
/** Where each step sits along the flight path, as a share of the width: the middle of four columns. */
const stopAt = (i: number) => (i + 0.5) / 4;
const WIDE = 860;

/** Height of the flight path in pixels: a wavy climb on wide screens, nearly level on phones. */
function pathY(t: number, wide: boolean) {
  return wide ? 112 - 70 * t + 11 * Math.sin(t * Math.PI * 3) : 40 - 6 * t + 5 * Math.sin(t * Math.PI * 3);
}

const steps: { title: string; body: string }[] = [
  { title: "Upload your resume", body: "We read it once, you fix any mistakes." },
  { title: "We find jobs in India", body: "Every morning, each one scored against your skills." },
  { title: "We write the letter", body: "Every line points to your resume. Nothing is invented." },
  { title: "You approve it", body: "No email goes out until you click." },
];

export function Hero({ signedIn }: { signedIn: boolean }) {
  return (
    <section className="mx-auto max-w-[1200px] px-5 pb-14 pt-8 md:px-10 md:pb-12 md:pt-4">
      <div className="grid items-end gap-x-14 gap-y-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <h1 className="font-display text-[40px] font-bold leading-none tracking-[-0.02em] md:text-[52px] lg:whitespace-nowrap">
          <span className="block">Jobs found.</span> <span className="block">Letters written.</span> <span className="block">Nothing sent without you.</span>
        </h1>
        <HeroPitch signedIn={signedIn} />
      </div>
      <Flight />
    </section>
  );
}

function Flight() {
  const still = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [step, setStep] = useState(still ? LAST : 0);
  const [auto, setAuto] = useState(!still);
  const [sent, setSent] = useState(false);
  const wide = width >= WIDE;
  const seen = useInView(box, { once: true, amount: 0.15 }); // on phones the flight starts below the fold

  useEffect(() => {
    const el = box.current!;
    const resize = new ResizeObserver(() => setWidth(el.clientWidth));
    resize.observe(el);
    return () => resize.disconnect();
  }, []);

  // The plane's place along the path. Off-screen left at the start, off-screen right once approved.
  const at = useMotionValue(still ? stopAt(LAST) : -0.12);
  const w = useMotionValue(0);
  useEffect(() => w.set(width), [w, width]);
  const x = useTransform(() => at.get() * w.get());
  const y = useTransform(() => pathY(at.get(), w.get() >= WIDE));
  const trail = useTransform(() => Math.max(0, at.get() * w.get()));
  const rotate = useTransform(() => {
    const t = at.get();
    const big = w.get() >= WIDE;
    // The icon already points up and to the right, so 45° is taken off its heading.
    return (Math.atan2(pathY(t + 0.01, big) - pathY(t - 0.01, big), 0.02 * (w.get() || 1)) * 180) / Math.PI + 45;
  });

  useEffect(() => {
    if (!seen) return;
    const target = sent ? 1.6 : stopAt(step);
    if (still) {
      at.set(target);
      return;
    }
    const flight = animate(at, target, { duration: sent ? 1.5 : 1.15, ease: sent ? [0.5, 0, 0.9, 0.6] : ease });
    return () => flight.stop();
  }, [at, seen, sent, step, still]);

  useEffect(() => {
    if (!auto || !seen || step >= LAST) return;
    const next = setTimeout(() => setStep(step + 1), step === 0 ? 2300 : 2000);
    return () => clearTimeout(next);
  }, [auto, seen, step]);

  const goTo = (i: number, play = false) => {
    setSent(false);
    setAuto(play);
    setStep(i);
  };

  const line = width ? Array.from({ length: 81 }, (_, i) => `${i ? "L" : "M"}${((i / 80) * width).toFixed(1)} ${pathY(i / 80, wide).toFixed(1)}`).join("") : "";
  const scenes: ReactNode[] = [<Resume key="r" />, <Jobs key="j" />, <Letter key="l" />, <Approval key="a" sent={sent} ready={step === LAST} onApprove={() => setSent(true)} onReplay={() => { at.set(-0.12); goTo(0, true); }} />];

  return (
    <div ref={box} role="group" aria-label="How ApplyPilot works, in four steps" className="relative mt-12 md:mt-4">
      <svg aria-hidden width={width} height={200} className="pointer-events-none absolute left-0 top-0 overflow-visible">
        <defs>
          <clipPath id="flown"><motion.rect x={0} y={-60} height={320} width={trail} /></clipPath>
        </defs>
        <path d={line} fill="none" stroke="var(--border-strong)" strokeWidth={2} strokeDasharray="2 9" strokeLinecap="round" />
        <path d={line} fill="none" stroke="var(--accent)" strokeWidth={2.5} strokeLinecap="round" clipPath="url(#flown)" />
      </svg>

      {steps.map((s, i) => (
        <button
          key={s.title}
          type="button"
          onClick={() => goTo(i)}
          aria-label={`Step ${i + 1}: ${s.title}`}
          aria-current={step === i ? "step" : undefined}
          style={{ left: stopAt(i) * width, top: pathY(stopAt(i), wide) }}
          className={cx("absolute z-10 inline-flex size-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 text-[13px] font-bold tabular-nums transition-colors", i <= step ? "border-accent bg-accent text-on-accent" : "border-line-strong bg-bg text-muted hover:text-fg")}
        >
          {i + 1}
        </button>
      ))}

      <motion.span aria-hidden style={{ x, y, rotate }} className="pointer-events-none absolute left-0 top-0 z-20 text-accent">
        <Plane size={wide ? 62 : 46} className="-ml-[23px] -mt-[52px] block md:-ml-[31px] md:-mt-[70px]" />
      </motion.span>

      <div className="grid md:gap-6" style={{ gridTemplateColumns: wide ? "repeat(4, minmax(0, 1fr))" : "minmax(0, 1fr)", paddingTop: wide ? 0 : 76 }}>
        {steps.map((s, i) => {
          const reached = seen && i <= step;
          const shown = wide || i === step;
          return (
            <div
              key={s.title}
              inert={!shown}
              className={cx("flex flex-col gap-3 transition-opacity duration-300", !shown && "opacity-0")}
              style={wide ? { paddingTop: pathY(stopAt(i), true) + 34 } : { gridArea: "1 / 1" }}
            >
              <div>
                <h2 className={cx("font-display text-[22px] font-semibold leading-7 transition-colors", !reached && "text-muted")}>{s.title}</h2>
                <p className="mt-0.5 text-sm leading-5 text-muted">{s.body}</p>
              </div>
              <motion.div
                initial={false}
                animate={reached ? { opacity: 1, y: 0, scale: 1 } : { opacity: 0, y: 18, scale: 0.96 }}
                transition={{ duration: 0.5, ease, delay: reached && wide ? 0.55 : 0 }}
                inert={!reached}
              >
                {scenes[i]}
              </motion.div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- What each step shows ---------- */
function Resume() {
  return (
    // The cut corner would clip a normal shadow, so this one is cast by the wrapper and follows the shape.
    <div className="w-full max-w-[250px] -rotate-2 [filter:drop-shadow(0_16px_16px_rgba(10,5,60,0.6))]">
      <div className="paper relative rounded-[4px] border-2 border-[#b9b3f5] px-5 pb-5 pt-4 [clip-path:polygon(0_0,calc(100%-24px)_0,100%_24px,100%_100%,0_100%)]">
        <span aria-hidden className="absolute -right-0.5 -top-0.5 size-6 bg-[#b9b3f5]" />
        <div className="text-[15px] font-semibold">Asha Rao</div>
        <div className="text-xs text-muted">Full stack developer, Pune</div>
        <ul className="mt-3 flex flex-col gap-2 text-xs leading-[17px]">
          <li>Built 8 REST APIs in Node.js for a booking platform</li>
          <li>Rebuilt the admin dashboard in React, loading 30% faster</li>
        </ul>
        <div className="mt-3 text-xs font-medium text-accent-text">React, Node.js, MongoDB, SQL</div>
      </div>
    </div>
  );
}

function Jobs() {
  return (
    <ul className="flex w-full max-w-[270px] flex-col gap-2">
      {([["Naukri", "MERN Developer", "Bengaluru", 92], ["Adzuna", "Full Stack Developer", "Pune", 84], ["Jooble", "React Developer", "Remote", 71]] as const).map(([source, title, place, score], i) => (
        <li key={source} className="raised paper flex items-center gap-2.5 rounded-full py-1.5 pl-2.5 pr-1.5" style={{ marginLeft: i * 10 }}>
          <SourceTile source={source} size={24} />
          <div className="min-w-0 flex-1 leading-4">
            <div className="truncate text-[13px] font-semibold">{title}</div>
            <div className="text-xs text-muted">{place}</div>
          </div>
          <ScoreRing score={score} size={36} stroke={3} />
        </li>
      ))}
    </ul>
  );
}

function Letter() {
  return (
    <div className="raised paper w-full max-w-[270px] rotate-1 rounded-[4px] p-5 text-[13px] leading-[21px]">
      <p>Dear Hiring Team,</p>
      <p className="mt-2">
        I built 8 REST APIs in Node.js for a booking platform. <Cite cite={{ kind: "resume", ref: "R2" }} />
      </p>
      <p className="mt-2">
        I also rebuilt an admin dashboard in React, loading 30% faster. <Cite cite={{ kind: "resume", ref: "R3" }} />
      </p>
    </div>
  );
}

function Approval({ sent, ready, onApprove, onReplay }: { sent: boolean; ready: boolean; onApprove: () => void; onReplay: () => void }) {
  return (
    <div className="raised w-full max-w-[270px] rounded-2xl border-accent p-4">
      <div className="text-[15px] font-semibold">MERN Developer</div>
      <p role="status" className="mb-3.5 mt-1 text-[13px] leading-5 text-muted">
        {sent ? "Approved. A real one would now go from your own email. If a job uses a form, you paste the letter in yourself." : "The letter is ready. The plane waits for you."}
      </p>
      {sent ? (
        <Button variant="secondary" full icon="refresh" onClick={onReplay}>Watch again</Button>
      ) : (
        <span className={cx("block rounded-[9px]", ready && "waiting")}>
          <Button full icon="send" onClick={onApprove}>Approve and send</Button>
        </span>
      )}
    </div>
  );
}
