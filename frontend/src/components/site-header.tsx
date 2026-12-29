/** Header of the public pages. Stays at the top and underlines the section being read. */
import { motion, useInView } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "@/lib/auth";
import { Link } from "./link";
import { LogoLink } from "./logo";
import { ThemeToggle } from "./theme";
import { ButtonLink, cx } from "./ui";

const links = [
  { href: "/#how", label: "How it works" },
  { href: "/#rules", label: "What we never do" },
  { href: "/privacy", label: "Privacy" },
];

function useCurrent() {
  const { pathname } = useLocation();
  const [section, setSection] = useState("");
  useEffect(() => {
    if (pathname !== "/") return;
    const read = () => {
      const middle = window.innerHeight * 0.45;
      const here = ["how", "rules"].find((id) => {
        const r = document.getElementById(id)?.getBoundingClientRect();
        return r && r.top <= middle && r.bottom > middle;
      });
      setSection(here ? `/#${here}` : "");
    };
    read();
    window.addEventListener("scroll", read, { passive: true });
    return () => window.removeEventListener("scroll", read);
  }, [pathname]);
  return pathname === "/" ? section : pathname;
}

export function SiteHeader() {
  const signedIn = useAuth().status === "authed";
  const current = useCurrent();
  return (
    <header className="sky sticky top-0 z-30">
      <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-x-4 px-5 py-3 md:px-10 md:py-4">
        <LogoLink />
        <nav aria-label="Site" className="order-last flex w-full justify-between gap-4 pt-1 text-sm md:order-none md:ml-10 md:w-auto md:gap-7 md:pt-0">
          {links.map((l) => (
            <Link key={l.href} href={l.href} aria-current={current === l.href ? "true" : undefined} className={cx("relative py-2 transition-colors hover:text-fg", current === l.href ? "text-fg" : "text-muted")}>
              {l.label}
              {current === l.href && <motion.span layoutId="site-nav" transition={{ type: "spring", stiffness: 420, damping: 36 }} className="absolute inset-x-0 bottom-0.5 h-[3px] rounded-full bg-accent" />}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2.5">
          <span className="max-sm:hidden"><ThemeToggle /></span>
          {signedIn ? (
            <ButtonLink href="/dashboard" variant="secondary">Dashboard</ButtonLink>
          ) : (
            <>
              <ButtonLink href="/login" variant="secondary">Log in</ButtonLink>
              <ButtonLink href="/signup">Sign up</ButtonLink>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

/** The name fills the width and stretches out when it comes into view. */
export function SiteFooter() {
  const name = useRef<HTMLDivElement>(null);
  const seen = useInView(name, { amount: 0.6 });
  return (
    <footer className="sky w-full overflow-hidden">
      <div className="mx-auto max-w-[1200px] px-5 pt-12 md:px-10 md:pt-16">
        <div className="flex flex-wrap items-end justify-between gap-x-14 gap-y-7 font-display">
          <p className="text-[24px] font-semibold leading-[1.2] md:text-[30px]">You make the final call.<br />We do the searching.</p>
          <nav aria-label="Legal" className="flex flex-wrap gap-x-7 gap-y-2 text-[19px] font-medium">
            {[["/privacy", "Privacy policy"], ["/terms", "Terms"], ["/settings#delete", "Delete my data"]].map(([href, label]) => (
              <Link key={href} href={href} className="bg-[linear-gradient(var(--accent),var(--accent))] bg-[length:0%_3px] bg-[position:0_100%] bg-no-repeat py-2 transition-[background-size] duration-300 hover:bg-[length:100%_3px]">{label}</Link>
            ))}
          </nav>
        </div>
        <div ref={name} aria-hidden className={cx("-mb-[0.13em] mt-6 select-none whitespace-nowrap font-display text-[min(17vw,205px)] font-extrabold leading-none tracking-[-0.04em] text-accent transition-[font-stretch] duration-1000 ease-out", seen ? "[font-stretch:118%]" : "[font-stretch:75%]")}>ApplyPilot</div>
      </div>
    </footer>
  );
}
