/**
 * "How it works": the plane flies down the page beside the steps as you scroll. The step in the middle
 * of the screen stretches wide while the stage on the right acts it out. On narrow screens each step
 * carries its own stage. All content is made up.
 */
import { AnimatePresence, animate, motion, useInView, useReducedMotion, useScroll, useSpring, useTransform } from "motion/react";
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { Icon } from "./icons";
import { ease } from "./motion";
import { Plane } from "./plane";
import { Cite, ScoreRing, SkillChip, cx } from "./ui";

const steps: { title: [string, string]; body: string; Scene: ComponentType }[] = [
  { title: ["Upload your", "resume once"], body: "Gemini reads the PDF and numbers every line. You fix anything it got wrong.", Scene: ReadScene },
  { title: ["Wake up to", "scored jobs"], body: "At 7 AM, or a time you choose, we search Naukri, Adzuna and Jooble and show how well each job fits you.", Scene: ScoreScene },
  { title: ["Pick a job,", "get a letter"], body: "Every sentence is checked against your resume. Anything we can't find there turns red until you fix it.", Scene: CheckScene },
  { title: ["Approve it,", "and it goes"], body: "It's emailed from your own mailbox. If the job uses a form, you paste the letter in and submit it.", Scene: SendScene },
];

export function HowItWorks() {
  const [active, setActive] = useState(0);
  const Scene = steps[active].Scene;
  return (
    <section id="how" className="sun scroll-mt-16">
      <div className="mx-auto max-w-[1200px] px-5 py-16 md:px-10 lg:pb-10">
        <div className="flex flex-wrap items-end justify-between gap-x-14 gap-y-4">
          <h2 className="font-display text-[50px] font-extrabold leading-[0.9] tracking-[-0.03em] [font-stretch:118%] md:text-[84px]">How it works</h2>
          <p className="max-w-[24ch] font-display text-[20px] font-medium leading-[1.3] md:text-[22px]">Set it up once. New jobs are waiting for you each morning.</p>
        </div>
        <div className="mt-14 grid gap-x-12 lg:mt-0 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <Steps active={active} onActive={setActive} />
          <div className="max-lg:hidden">
            <Stage className="sticky top-[calc(50vh-210px)] my-[calc(35vh-230px)] h-[460px]">
              <AnimatePresence mode="wait">
                <motion.div key={active} className="w-full max-w-[380px]" exit={{ opacity: 0, y: -24, transition: { duration: 0.2 } }}>
                  <Scene />
                </motion.div>
              </AnimatePresence>
            </Stage>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Sideways position of the flight path, `t` of the way down. */
const pathX = (t: number) => 74 + 12 * Math.sin(t * Math.PI * 4);

function Steps({ active, onActive }: { active: number; onActive: (n: number) => void }) {
  const still = useReducedMotion();
  const list = useRef<HTMLOListElement>(null);
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const el = list.current!;
    const resize = new ResizeObserver(() => setHeight(el.clientHeight));
    resize.observe(el);
    return () => resize.disconnect();
  }, []);

  // How far the middle of the screen is down the list. The spring lets the plane glide after a quick scroll.
  const { scrollYProgress } = useScroll({ target: list, offset: ["start center", "end center"] });
  const glide = useSpring(scrollYProgress, { stiffness: 120, damping: 24 });
  const t = still ? scrollYProgress : glide;
  const y = useTransform(t, (v) => v * height);
  const x = useTransform(t, pathX);
  // The icon points up and to the right, so 135° turns it to face down the page.
  const rotate = useTransform(t, (v) => 135 - (Math.atan2(pathX(v + 0.01) - pathX(v - 0.01), 0.02 * (height || 1)) * 180) / Math.PI);
  const line = Array.from({ length: 121 }, (_, i) => i).slice(5).map((i) => `${i > 5 ? "L" : "M"}${pathX(i / 120).toFixed(1)} ${((i / 120) * height).toFixed(1)}`).join("");

  return (
    <ol ref={list} className="relative flex flex-col gap-16 lg:gap-0">
      <li aria-hidden role="presentation" className="pointer-events-none absolute inset-0 max-lg:hidden">
        <svg width={120} height={height} className="absolute left-0 top-0 overflow-visible">
          <defs>
            <clipPath id="flown-down"><motion.rect x={0} y={0} width={120} height={y} /></clipPath>
          </defs>
          <path d={line} fill="none" stroke="currentColor" strokeOpacity={0.45} strokeWidth={2} strokeDasharray="2 9" strokeLinecap="round" />
          <path d={line} fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" clipPath="url(#flown-down)" />
        </svg>
        <motion.span style={{ x, y, rotate }} className="absolute left-0 top-0 z-10 block size-0">
          {/* Turned to face down, this offset puts it left of the line, clear of the step numbers and the text. */}
          <Plane size={54} className="absolute left-1 top-1" />
        </motion.span>
      </li>
      {steps.map((s, i) => <Step key={s.title[0]} n={i} active={active === i} reached={i <= active} onActive={onActive} {...s} />)}
    </ol>
  );
}

function Stage({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx("sky flex items-center justify-center overflow-hidden rounded-[32px] border-2 border-[#21176f] p-6 shadow-[0_4px_8px_rgba(33,23,111,0.25),0_28px_50px_-14px_rgba(33,23,111,0.6)]", className)}>{children}</div>;
}

function Step({ n, title, body, active, reached, onActive, Scene }: { n: number; title: [string, string]; body: string; active: boolean; reached: boolean; onActive: (n: number) => void; Scene: ComponentType }) {
  const ref = useRef<HTMLLIElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const centred = useInView(ref, { margin: "-49% 0px -49% 0px" });
  const stageSeen = useInView(stage, { once: true, amount: 0.4 });
  useEffect(() => {
    if (centred) onActive(n);
  }, [centred, n, onActive]);
  return (
    <li ref={ref} className="relative flex flex-col justify-center lg:min-h-[70vh] lg:pl-[128px]">
      <span
        style={{ left: pathX((n + 0.5) / steps.length) }}
        className={cx("mb-4 inline-flex size-10 items-center justify-center rounded-full border-2 border-fg font-display text-[19px] font-bold tabular-nums transition-colors duration-300 lg:absolute lg:top-1/2 lg:mb-0 lg:-translate-x-1/2 lg:-translate-y-1/2", reached ? "bg-fg text-bg" : "bg-fg text-bg lg:bg-bg lg:text-fg")}
      >
        {n + 1}
      </span>
      <div className={cx("transition-opacity duration-500", !active && "lg:opacity-45")}>
        <h3 className={cx("font-display text-[46px] font-extrabold leading-[0.95] tracking-[-0.03em] transition-[font-stretch] duration-500 ease-out [font-stretch:108%] md:text-[66px]", !active && "lg:[font-stretch:76%]")}>
          <span className="block whitespace-nowrap">{title[0]}</span> <span className="block whitespace-nowrap">{title[1]}</span>
        </h3>
        <p className="mt-4 max-w-[34ch] font-display text-[20px] font-medium leading-[1.35] md:text-[22px]">{body}</p>
      </div>
      <div ref={stage} className="mt-7 lg:hidden">
        <Stage className="min-h-[340px]"><div className="w-full max-w-[380px]">{stageSeen && <Scene />}</div></Stage>
      </div>
    </li>
  );
}

/* ---------- Scenes. Each plays once when it appears. ---------- */
const rise = (delay = 0) => ({ initial: { opacity: 0, y: 28 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.5, ease, delay } });
const pop = (delay: number) => ({ initial: { opacity: 0, scale: 0 }, animate: { opacity: 1, scale: 1 }, transition: { type: "spring" as const, stiffness: 420, damping: 20, delay } });
/** A line drawn across the text, left to right. */
const strike = (delay: number) => ({ initial: { backgroundSize: "0% 2px" }, animate: { backgroundSize: "100% 2px" }, transition: { duration: 0.35, delay }, className: "bg-[linear-gradient(currentColor,currentColor)] bg-[position:0_55%] bg-no-repeat" });

function ReadScene() {
  return (
    <motion.div {...rise()} className="raised paper -rotate-2 rounded-[4px] p-6">
      <div className="font-display text-[22px] font-semibold leading-7">Asha Rao</div>
      <div className="mt-0.5 text-sm text-muted">
        Full stack developer, <motion.span {...strike(1.5)}>Puna</motion.span>{" "}
        <motion.span {...pop(1.9)} className="inline-block font-semibold text-accent-text">Pune</motion.span>
      </div>
      <ul className="mt-5 flex flex-col gap-3.5 text-sm leading-[21px]">
        {["Built 8 REST APIs in Node.js for a booking platform", "Rebuilt the admin dashboard in React, loading 30% faster", "Moved reports from Excel to MongoDB"].map((l, i) => (
          <li key={l} className="flex items-start gap-3">
            <motion.span {...pop(0.5 + i * 0.25)}><Cite cite={{ kind: "resume", ref: `R${i + 2}` }} /></motion.span>
            {l}
          </li>
        ))}
      </ul>
    </motion.div>
  );
}

function ScoreScene() {
  const still = useReducedMotion();
  const [score, setScore] = useState(still ? 92 : 0);
  useEffect(() => {
    if (still) return;
    const count = animate(0, 92, { duration: 1.1, delay: 0.4, ease, onUpdate: (v) => setScore(Math.round(v)) });
    return () => count.stop();
  }, [still]);
  return (
    <motion.div {...rise()} className="raised paper rounded-[24px] p-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="font-display text-[22px] font-semibold leading-7">MERN Developer</div>
          <div className="text-sm text-muted">Bengaluru, found on Naukri</div>
        </div>
        <ScoreRing score={score} size={72} />
      </div>
      <div className="mt-5 text-sm font-semibold">You have</div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {["React", "Node.js", "MongoDB", "Express"].map((s, i) => <motion.span key={s} {...pop(0.7 + i * 0.15)}><SkillChip name={s} kind="matched" /></motion.span>)}
      </div>
      <div className="mt-4 text-sm font-semibold">You&apos;re missing</div>
      <div className="mt-2 flex"><motion.span {...pop(1.5)}><SkillChip name="Docker" kind="gap" /></motion.span></div>
    </motion.div>
  );
}

function CheckScene() {
  return (
    <motion.div {...rise()} className="raised paper relative rotate-1 overflow-hidden rounded-[4px] p-6 text-[15px] leading-[25px]">
      <p>I built 8 REST APIs in Node.js for a booking platform. <motion.span {...pop(0.6)} className="inline-block"><Cite cite={{ kind: "resume", ref: "R2" }} /></motion.span></p>
      <p className="mt-3">I rebuilt an admin dashboard in React. <motion.span {...pop(1)} className="inline-block"><Cite cite={{ kind: "resume", ref: "R3" }} /></motion.span></p>
      <motion.p initial={{ backgroundColor: "rgba(253,233,231,0)" }} animate={{ backgroundColor: "rgba(253,233,231,1)" }} transition={{ delay: 1.4, duration: 0.3 }} className="-mx-2 mt-3 rounded-md px-2 py-0.5">
        I led a move to Kubernetes. <motion.span {...pop(1.5)} className="inline-block"><Cite cite={{ kind: "none", note: "Not on the resume" }} /></motion.span>
      </motion.p>
      <motion.p {...rise(1.8)} className="mt-3 flex items-center gap-2 text-sm font-medium text-[#b42318]"><Icon name="alert" size={16} />Not on your resume. Fix or remove it.</motion.p>
    </motion.div>
  );
}

function SendScene() {
  return (
    <div className="flex flex-col gap-4">
      <motion.div {...rise()} className="raised relative overflow-hidden rounded-[24px] border-line-strong bg-surface p-6 pr-[84px]">
        <div className="font-display text-[22px] font-semibold leading-7">The job has an email</div>
        <div className="mt-1 text-sm leading-5 text-muted">You approve. It goes from your own mailbox, resume attached.</div>
        <motion.span initial={{ x: -150, y: 60, opacity: 0 }} animate={{ x: 0, y: 0, opacity: 1 }} transition={{ duration: 1, ease, delay: 0.5 }} className="absolute right-5 top-6"><Plane size={56} /></motion.span>
      </motion.div>
      <motion.div {...rise(0.25)} className="raised paper rounded-[24px] p-6">
        <div className="font-display text-[22px] font-semibold leading-7">The job has a form</div>
        <div className="mt-1 text-sm leading-5 text-muted">You approve. We hand you the letter and the link, and you submit it.</div>
        <motion.div {...rise(0.9)} className="mt-4 flex items-center gap-2 text-sm font-medium text-accent-text"><Icon name="hand" size={17} />Then click “Mark applied” to keep track</motion.div>
      </motion.div>
    </div>
  );
}
