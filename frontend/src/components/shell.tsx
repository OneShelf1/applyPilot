
import { Link } from "@/components/link";
import { useLocation } from "react-router-dom";
import { motion } from "motion/react";
import { useState, type ReactNode } from "react";
import { nextSearchLabel } from "@/lib/format";
import { useStore } from "@/lib/store";
import { Icon, type IconName } from "./icons";
import { LogoLink } from "./logo";
import { ThemeToggle } from "./theme";
import { Button, cx } from "./ui";

const nav: { group: string; items: { href: string; label: string; icon: IconName; count?: "jobs" | "pending" }[] }[] = [
  {
    group: "Workflow",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: "dash" },
      { href: "/jobs", label: "Jobs", icon: "brief", count: "jobs" },
      { href: "/queue", label: "Approval queue", icon: "inbox", count: "pending" },
      { href: "/activity", label: "Activity log", icon: "clock" },
    ],
  },
  {
    group: "Setup",
    items: [
      { href: "/onboarding", label: "Profile & resume", icon: "user" },
      { href: "/preferences", label: "Preferences", icon: "sliders" },
      { href: "/settings", label: "Settings & privacy", icon: "shield" },
    ],
  },
];

const providerLabel = { claude: "Gemini", local: "Local (Ollama)", off: "Off" } as const;

export function Sidebar() {
  const path = useLocation().pathname;
  const { jobs, apps, prefs, status } = useStore();
  const aiOn = prefs.provider === "claude" && !!status?.ai.ready;
  const pending = apps.filter((a) => a.status === "drafted").length;
  // Phones: the full menu opens from a button instead of hiding items off-screen.
  const [open, setOpen] = useState(false);
  const active = (href: string) => path === href || path.startsWith(href + "/") || (href === "/queue" && path.startsWith("/drafts"));
  return (
    <aside className="flex min-w-0 flex-col gap-3 border-b border-line bg-surface p-3 md:gap-6 md:sticky md:top-0 md:h-screen md:w-[248px] md:shrink-0 md:border-b-0 md:border-r md:px-3.5 md:py-5">
      <div className="flex items-center justify-between gap-3">
        <LogoLink className="px-2" />
        <button
          type="button"
          aria-expanded={open}
          aria-controls="main-nav"
          onClick={() => setOpen(!open)}
          className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-line-strong px-3 text-sm font-medium md:hidden"
        >
          <Icon name={open ? "x" : "menu"} />
          Menu
          {pending > 0 && <span className="rounded-full bg-accent px-[7px] py-px text-xs font-semibold text-on-accent" aria-label={`${pending} drafts to review`}>{pending}</span>}
        </button>
      </div>
      <nav id="main-nav" aria-label="Main" className={cx("flex-col gap-1 md:flex md:gap-5", open ? "flex" : "hidden")}>
        {nav.map((g) => (
          <div key={g.group} className="flex flex-col gap-1">
            <div className="hidden px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted md:block">{g.group}</div>
            {g.items.map((it) => {
              const on = active(it.href);
              const count = it.count === "jobs" ? jobs.length : it.count === "pending" ? pending : undefined;
              return (
                <Link
                  key={it.href}
                  href={it.href}
                  onClick={() => setOpen(false)}
                  aria-current={on ? "page" : undefined}
                  className={cx(
                    "relative flex min-h-[38px] items-center gap-2.5 whitespace-nowrap rounded-lg px-2.5 text-sm font-medium transition-colors",
                    on ? "text-accent-text" : "text-muted hover:bg-surface-2 hover:text-fg",
                  )}
                >
                  {on && <motion.span layoutId="nav-active" aria-hidden className="absolute inset-0 -z-0 rounded-lg bg-accent-weak" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
                  <span className="relative flex flex-1 items-center gap-2.5">
                  <Icon name={it.icon} />
                  <span>{it.label}</span>
                  {count !== undefined && count > 0 && (
                    <motion.span key={count} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className={cx("ml-auto rounded-full px-[7px] py-px text-xs font-semibold", it.count === "pending" ? "bg-accent text-on-accent" : "bg-surface-2 text-muted")}>{count}</motion.span>
                  )}
                  </span>
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="mt-auto hidden flex-col gap-2.5 rounded-xl border border-line bg-bg p-3.5 md:flex">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-ok">
          <Icon name="usercheck" strokeWidth={2} />
          Human approval: always on
        </div>
        <p className="text-xs leading-[18px] text-muted">Nothing is sent until you click Approve on that exact application.</p>
        <div className="flex flex-col gap-1.5 border-t border-line pt-2.5 text-xs text-muted">
          <span className="flex items-center gap-1.5">
            <Icon name="spark" size={14} />
            AI: {prefs.provider === "claude" && status && !status.ai.ready ? "not set up on server" : providerLabel[prefs.provider]}
          </span>
          <span className="flex items-center gap-1.5">
            <Icon name="shieldcheck" size={14} />
            {aiOn ? "Fact-checker on every AI draft" : "Drafts use your resume lines"}
          </span>
          <span className="flex items-center gap-1.5">
            <Icon name="lock" size={14} />
            Resume encrypted at rest
          </span>
        </div>
      </div>
    </aside>
  );
}

export function CapMeter() {
  const { sentToday, prefs } = useStore();
  const pct = Math.min(100, (sentToday / prefs.dailyCap) * 100);
  const full = sentToday >= prefs.dailyCap;
  return (
    <div className="flex items-center gap-3 rounded-[10px] border border-line bg-surface px-3.5 py-[7px]" title="Daily application cap">
      <span className={full ? "text-bad" : "text-accent-text"}>
        <Icon name="send" size={17} />
      </span>
      <div className="flex flex-col gap-1">
        <div className="flex items-baseline gap-1.5 text-xs text-muted">
          Sent today
          <strong className="text-[13px] tabular-nums text-fg">
            <motion.span key={sentToday} initial={{ y: -6, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="inline-block">{sentToday}</motion.span> / {prefs.dailyCap}
          </strong>
        </div>
        <div role="progressbar" aria-label="Daily cap used" aria-valuemin={0} aria-valuemax={prefs.dailyCap} aria-valuenow={sentToday} className="h-1.5 w-[120px] overflow-hidden rounded-full bg-surface-2">
          <motion.div className={cx("h-full rounded-full", full ? "bg-bad" : "bg-accent")} initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ type: "spring", stiffness: 120, damping: 20 }} />
        </div>
      </div>
    </div>
  );
}

export function Topbar({ title, crumb }: { title: ReactNode; crumb?: ReactNode }) {
  const { prefs, profile } = useStore();
  const initials = profile.name
    .split(" ")
    .map((x) => x[0])
    .join("")
    .slice(0, 2) || "?";
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-line bg-surface px-4 py-3.5 md:px-8">
      <div className="min-w-0 flex-[1_1_260px]">
        {crumb && <div className="text-xs text-muted">{crumb}</div>}
        <h1 className="mt-0.5 text-xl font-semibold leading-7 tracking-tight">{title}</h1>
      </div>
      <CapMeter />
      <div className="hidden h-[46px] items-center gap-2 rounded-[10px] border border-line bg-surface px-3.5 text-xs text-muted sm:flex">
        <Icon name="clock" size={16} />
        <span>
          Next search
          <br />
          <strong className="text-[13px] text-fg">{nextSearchLabel(prefs)}</strong>
        </span>
      </div>
      <ThemeToggle />
      <span role="img" aria-label={`Signed in as ${profile.name || "you"}`} className="inline-flex size-9 items-center justify-center rounded-full bg-accent-weak text-[13px] font-semibold text-accent-text">
        {initials}
      </span>
    </header>
  );
}

/** Shown wherever made-up demo data is on the account, so nobody mistakes it for their own. */
export function SampleBanner() {
  const { sampleData, clearSampleData } = useStore();
  const [busy, setBusy] = useState(false);
  if (!sampleData) return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl bg-warn-bg px-4 py-3.5 text-[13px] leading-5 text-warn">
      <Icon name="alert" className="shrink-0" />
      <span className="min-w-0 flex-[1_1_260px]">
        <strong>This account contains sample data.</strong> The Fieldnote, Brightwave and Kestrel Health experience and some jobs are made up. Clear them before you apply anywhere.
      </span>
      <Button
        variant="secondary"
        size="sm"
        icon="trash"
        disabled={busy}
        onClick={async () => {
          if (!window.confirm("Remove the sample resume, sample jobs and their drafts? Anything you added yourself stays.")) return;
          setBusy(true);
          await clearSampleData();
          setBusy(false);
        }}
      >
        {busy ? "Clearing…" : "Clear sample data"}
      </Button>
    </div>
  );
}

export function PageBody({ children }: { children: ReactNode }) {
  return (
    <motion.main
      initial="hidden"
      animate="show"
      variants={{ hidden: {}, show: { transition: { staggerChildren: 0.06 } } }}
      className="flex w-full max-w-[1280px] flex-col gap-6 px-4 pb-14 pt-7 md:px-8"
    >
      <SampleBanner />
      {children}
    </motion.main>
  );
}
