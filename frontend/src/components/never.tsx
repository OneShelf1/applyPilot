/**
 * "What we never do": the one in the middle of the screen is crossed out from start to end while its
 * reason appears word by word. Scrolling on lifts the line again, so only one is ever marked.
 */
import { motion, useInView } from "motion/react";
import { useRef } from "react";
import { ease } from "./motion";

const never = [
  { deed: "Making up skills or jobs", why: "If a line isn't on your resume, it's marked red and the letter can't be sent." },
  { deed: "Logging in to LinkedIn or Indeed", why: "You get a link and apply by hand, so your accounts stay safe." },
  { deed: "Filling in forms behind your back", why: "We never solve CAPTCHAs or pretend to be you. Forms are always yours to submit." },
  { deed: "Passing your resume around", why: "Only Google Gemini and the employers you approve see it. It's stored encrypted, and one button deletes everything." },
];

export function Never() {
  return (
    <section id="rules" className="sky scroll-mt-16 overflow-x-clip">
      <div className="mx-auto max-w-[1200px] px-5 pb-10 pt-20 md:px-10 md:pb-16 md:pt-24">
        <h2 className="font-display text-[22px] font-semibold leading-7 text-accent md:text-[26px]">What we never do</h2>
        <ul>
          {never.map((n) => <Rule key={n.deed} {...n} />)}
        </ul>
      </div>
    </section>
  );
}

function Rule({ deed, why }: { deed: string; why: string }) {
  const ref = useRef<HTMLLIElement>(null);
  const focused = useInView(ref, { margin: "-49.5% 0px -49.5% 0px" }); // the row crossing the middle of the screen
  return (
    <motion.li
      ref={ref}
      initial={false}
      animate={focused ? "focused" : "resting"}
      className="grid min-h-[44vh] content-center items-center gap-x-14 gap-y-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]"
    >
      <motion.div variants={{ resting: { opacity: 0.4 }, focused: { opacity: 1 } }} transition={{ duration: 0.35 }} className="relative font-display text-[38px] font-bold leading-[1.12] tracking-[-0.02em] md:text-[58px]">
        {deed}
        {/* The same words again, invisible, so the line lies on top of the text and follows it when it wraps. */}
        <span aria-hidden className="pointer-events-none absolute inset-0 select-none text-transparent">
          <motion.span
            variants={{
              resting: { backgroundSize: "0% 6px", transition: { duration: 0.3 } },
              focused: { backgroundSize: "100% 6px", transition: { duration: 1.1, ease: [0.6, 0, 0.2, 1], delay: 0.15 } },
            }}
            className="bg-[linear-gradient(#ffb627,#ffb627)] bg-[position:0_54%] bg-no-repeat"
          >
            {deed}
          </motion.span>
        </span>
      </motion.div>
      <motion.p variants={{ focused: { transition: { staggerChildren: 0.045, delayChildren: 0.45 } } }} className="max-w-[26ch] font-display text-[24px] font-medium leading-[1.3] md:text-[30px]">
        {why.split(" ").map((word, i) => (
          <span key={i}>
            <motion.span
              variants={{
                resting: { opacity: 0.3, y: 0, transition: { duration: 0.3 } },
                focused: { opacity: [0, 1], y: [16, 0], transition: { duration: 0.5, ease } },
              }}
              className="inline-block"
            >
              {word}
            </motion.span>{" "}
          </span>
        ))}
      </motion.p>
    </motion.li>
  );
}
