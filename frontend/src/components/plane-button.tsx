import { Icon } from "./icons";
import { Link } from "./link";

/** The main call to action. On hover the plane leaves through the top corner and a second one flies in behind it. */
export function PlaneButton({ href, children }: { href: string; children: string }) {
  return (
    <Link
      href={href}
      className="group inline-flex h-12 items-center gap-3.5 rounded-full bg-accent pl-5 pr-1.5 font-display text-[19px] font-semibold leading-none text-on-accent shadow-[0_14px_26px_-8px_rgba(10,5,60,0.8)] transition-transform hover:-translate-y-0.5 active:translate-y-0"
    >
      {children}
      <span aria-hidden className="relative size-9 overflow-hidden rounded-full bg-on-accent text-accent">
        <span className="absolute inset-0 flex items-center justify-center transition-transform duration-300 group-hover:-translate-y-9 group-hover:translate-x-9"><Icon name="send" size={18} /></span>
        <span className="absolute inset-0 flex -translate-x-9 translate-y-9 items-center justify-center transition-transform duration-300 group-hover:translate-x-0 group-hover:translate-y-0"><Icon name="send" size={18} /></span>
      </span>
    </Link>
  );
}
