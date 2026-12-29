/** The words and buttons beside the hero headline. The tag in the sentence turns through the job sites we search. */
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import { Link } from "./link";
import { ease } from "./motion";
import { PlaneButton } from "./plane-button";
import { SourceTile } from "./ui";

const sites = ["Naukri", "Adzuna", "Jooble"] as const;
const ALL = sites.length; // the last turn shows all of them together

export function HeroPitch({ signedIn }: { signedIn: boolean }) {
  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-[24em] font-display text-[23px] font-medium leading-[36px] md:text-[26px] md:leading-[35px]">
        Every morning we search <SiteTag /> for jobs that fit you. Pick one, and we write the letter.
      </p>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 font-display text-[19px] font-semibold leading-none">
        <PlaneButton href={signedIn ? "/dashboard" : "/signup"}>{signedIn ? "Open your dashboard" : "Create your free account"}</PlaneButton>
        <Link href="/#how" className="bg-[linear-gradient(var(--accent),var(--accent))] bg-[length:100%_3px] bg-[position:0_100%] bg-no-repeat py-2.5 transition-[background-size] duration-300 hover:bg-[length:35%_3px]">See how it works</Link>
      </div>
    </div>
  );
}

function SiteTag() {
  const still = useReducedMotion();
  const [turn, setTurn] = useState(0);
  const [held, setHeld] = useState(false);
  const shown = still ? ALL : turn;
  useEffect(() => {
    if (still || held) return;
    const next = setTimeout(() => setTurn((turn + 1) % (ALL + 1)), turn === ALL ? 3200 : 1700);
    return () => clearTimeout(next);
  }, [turn, still, held]);

  return (
    <span onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} className="paper relative inline-block h-[33px] w-[128px] -rotate-2 overflow-hidden rounded-full border-2 border-[#b9b3f5] align-middle text-[20px] font-semibold leading-none shadow-[0_10px_18px_-6px_rgba(10,5,60,0.75)]">
      <span className="sr-only">Naukri, Adzuna and Jooble</span>
      <AnimatePresence initial={false}>
        <motion.span key={shown} aria-hidden initial={{ y: "110%" }} animate={{ y: 0 }} exit={{ y: "-110%" }} transition={{ duration: 0.45, ease }} className="absolute inset-0 flex items-center justify-center gap-1.5">
          {shown === ALL ? (
            <>
              <span className="flex gap-0.5">{sites.map((s) => <SourceTile key={s} source={s} size={21} />)}</span> all 3
            </>
          ) : (
            <><SourceTile source={sites[shown]} size={22} /> {sites[shown]}</>
          )}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
