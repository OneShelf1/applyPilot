/**
 * Motion helpers shared by every page. All of them respect the user's reduced-motion setting
 * through <MotionConfig reducedMotion="user"> in App.tsx.
 */
import { motion, type HTMLMotionProps } from "motion/react";
import type { ReactNode } from "react";

export const ease = [0.22, 1, 0.36, 1] as const;

/** Wraps a whole route: fades and lifts in, fades out on navigation. */
export function PageTransition({ children }: { children: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.28, ease }}
      className="flex min-w-0 flex-1 flex-col"
    >
      {children}
    </motion.div>
  );
}

/** Parent that staggers its <Reveal> children. */
export function Stagger({ children, className, delay = 0.05 }: { children: ReactNode; className?: string; delay?: number }) {
  return (
    <motion.div
      className={className}
      initial="hidden"
      animate="show"
      variants={{ hidden: {}, show: { transition: { staggerChildren: delay } } }}
    >
      {children}
    </motion.div>
  );
}

export const revealVariants = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { duration: 0.35, ease } },
};

/** Fades a block in, on its own or as part of a <Stagger>. */
export function Reveal({ children, className, ...rest }: HTMLMotionProps<"div">) {
  return (
    <motion.div variants={revealVariants} initial="hidden" animate="show" className={className} {...rest}>
      {children}
    </motion.div>
  );
}
