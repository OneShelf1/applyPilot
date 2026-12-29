import { useAuth } from "@/lib/auth";
import { Icon } from "./icons";
import { Link } from "./link";

/** The logo as a link: to the dashboard when signed in, otherwise to the public home page. */
export function LogoLink({ className }: { className?: string }) {
  const signedIn = useAuth().status === "authed";
  return (
    <Link href={signedIn ? "/dashboard" : "/"} aria-label={signedIn ? "ApplyPilot: go to dashboard" : "ApplyPilot home"} className={className}>
      <Logo />
    </Link>
  );
}

export function Logo({ size = 30, text = true }: { size?: number; text?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <span aria-hidden className="inline-flex items-center justify-center bg-accent text-on-accent" style={{ width: size, height: size, borderRadius: size * 0.3 }}>
        <Icon name="send" size={size * 0.55} strokeWidth={2.1} />
      </span>
      {text && <span className="text-base font-semibold tracking-tight text-fg">ApplyPilot</span>}
    </span>
  );
}
