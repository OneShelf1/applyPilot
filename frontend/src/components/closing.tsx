/** Last section of the landing page: the first jobs drop in and settle beside the headline. The jobs are made up. */
import { motion } from "motion/react";
import { PlaneButton } from "./plane-button";
import { ScoreRing, SourceTile } from "./ui";

const jobs = [
  { source: "Naukri", title: "Data Analyst", place: "Hyderabad", score: 91, tilt: -5, shift: "0%" },
  { source: "Adzuna", title: "Java Developer", place: "Chennai", score: 86, tilt: 3, shift: "9%" },
  { source: "Jooble", title: "UI Designer", place: "Mumbai", score: 79, tilt: -2, shift: "2%" },
] as const;

export function Closing({ signedIn }: { signedIn: boolean }) {
  return (
    <section className="sun overflow-hidden">
      <div className="mx-auto grid max-w-[1200px] items-center gap-x-14 gap-y-12 px-5 py-16 md:px-10 md:py-24 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div>
          <h2 className="font-display text-[44px] font-extrabold leading-[0.92] tracking-[-0.03em] [font-stretch:112%] md:text-[88px]">
            <span className="block whitespace-nowrap">Your first jobs</span> <span className="block whitespace-nowrap">could be here</span> <span className="block">today</span>
          </h2>
          <p className="mb-7 mt-6 max-w-[30em] font-display text-[21px] font-medium leading-[1.35] md:text-[25px]">Upload your resume, choose your roles and cities, then click “Search now”.</p>
          {signedIn ? <PlaneButton href="/dashboard">Open your dashboard</PlaneButton> : <PlaneButton href="/signup">Create your free account</PlaneButton>}
        </div>
        <motion.ul aria-hidden initial="above" whileInView="landed" viewport={{ once: true, amount: 0.5 }} transition={{ staggerChildren: 0.16, staggerDirection: -1 }} className="flex flex-col gap-4">
          {jobs.map((j) => (
            <motion.li
              key={j.source}
              variants={{ above: { y: -340, rotate: j.tilt * 5, opacity: 0 }, landed: { y: 0, rotate: j.tilt, opacity: 1 } }}
              transition={{ type: "spring", stiffness: 170, damping: 15, opacity: { duration: 0.2 } }}
              style={{ marginLeft: j.shift }}
              className="paper raised flex w-[91%] items-center gap-3 rounded-full border-[#21176f] py-3 pl-4 pr-3 sm:gap-4 sm:pl-5"
            >
              <SourceTile source={j.source} size={40} />
              <span className="min-w-0 flex-1 font-display">
                <span className="block truncate text-[18px] font-bold leading-6 sm:text-[23px] sm:leading-7">{j.title}</span>
                <span className="block text-[16px] font-medium leading-5 text-muted">{j.place}</span>
              </span>
              <ScoreRing score={j.score} size={58} />
            </motion.li>
          ))}
        </motion.ul>
      </div>
    </section>
  );
}
