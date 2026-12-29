import { AnimatePresence, motion } from "motion/react";
import { useId, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { apiUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { passwordOk, passwordStrength } from "@/lib/validation";
import { AuthPanel, type Stop } from "./auth-panel";
import { Icon } from "./icons";
import { LogoLink } from "./logo";
import { ease } from "./motion";
import { ThemeToggle } from "./theme";
import { cx } from "./ui";

/** Split layout: the form on a white sheet over the indigo, and the marigold panel beside it. */
export function AuthLayout({ title, sub, children, footer, headline = ["Nothing sent", "without you"], stops, leaving }: { title: string; sub?: ReactNode; children?: ReactNode; footer?: ReactNode; headline?: string[]; stops?: Stop[]; leaving?: boolean }) {
  return (
    <div className="sky grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex flex-col px-5 py-5 md:px-10">
        <div className="flex items-center justify-between">
          <LogoLink />
          <ThemeToggle />
        </div>
        <main className="mx-auto flex w-full max-w-[480px] flex-1 flex-col justify-center py-5">
          <motion.div
            initial={{ opacity: 0, y: 40, rotate: -2 }}
            animate={{ opacity: 1, y: 0, rotate: 0 }}
            transition={{ duration: 0.55, ease }}
            className="paper form-sheet raised rounded-[28px] px-5 py-6 sm:px-9"
          >
            <h1 className="font-display text-[34px] font-extrabold leading-[1] tracking-[-0.025em] [font-stretch:108%] sm:text-[42px]">{title}</h1>
            {sub && <p className="mt-2.5 font-display text-[19px] font-medium leading-[1.3] text-muted">{sub}</p>}
            <div className="mt-5">{children}</div>
          </motion.div>
          {footer && <div className="mt-5 text-center font-display text-[19px] font-medium">{footer}</div>}
        </main>
      </div>
      <AuthPanel headline={headline} stops={stops} leaving={leaving} />
    </div>
  );
}

/** The form's main button, matching the one on the landing page. */
export function SubmitButton({ busy, children }: { busy: boolean; children: string }) {
  return (
    <button type="submit" disabled={busy} className="group mt-1 flex h-[52px] w-full items-center justify-between rounded-full bg-[#2c2199] pl-6 pr-2 font-display text-[20px] font-semibold leading-none text-white shadow-[0_14px_24px_-10px_rgba(33,23,111,0.8)] transition enabled:hover:-translate-y-0.5 enabled:active:translate-y-0 disabled:cursor-progress disabled:opacity-70">
      {children}
      <span aria-hidden className="relative size-9 overflow-hidden rounded-full bg-[#ffb627] text-[#21176f]">
        <span className="absolute inset-0 flex items-center justify-center transition-transform duration-300 group-hover:-translate-y-9 group-hover:translate-x-9"><Icon name="send" size={18} /></span>
        <span className="absolute inset-0 flex -translate-x-9 translate-y-9 items-center justify-center transition-transform duration-300 group-hover:translate-x-0 group-hover:translate-y-0"><Icon name="send" size={18} /></span>
      </span>
    </button>
  );
}

export function FieldError({ id, children }: { id: string; children?: ReactNode }) {
  return (
    <AnimatePresence initial={false}>
      {children && (
        <motion.span
          id={id}
          role="alert"
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          className="flex items-start gap-1.5 overflow-hidden text-[13px] leading-5 text-bad"
        >
          <Icon name="alert" size={14} className="mt-[3px] shrink-0" />
          <span>{children}</span>
        </motion.span>
      )}
    </AnimatePresence>
  );
}

type InputProps = InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string | null; hint?: ReactNode; right?: ReactNode };

export function TextField({ label, error, hint, right, id: idProp, className, ...rest }: InputProps) {
  const auto = useId();
  const id = idProp ?? auto;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="font-display text-[18px] font-semibold leading-[22px]">{label}</label>
        {right}
      </div>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-err` : undefined}
        className={cx(
          "h-11 w-full rounded-[14px] border-2 bg-surface px-4 text-base text-fg outline-none transition placeholder:text-muted focus:ring-3",
          error ? "border-bad focus:ring-bad-bg" : "border-line-strong focus:border-accent focus:ring-accent-weak",
          className,
        )}
        {...rest}
      />
      <FieldError id={`${id}-err`}>{error}</FieldError>
      {hint}
    </div>
  );
}

export function PasswordField(props: Omit<InputProps, "type">) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <TextField {...props} type={show ? "text" : "password"} className="pr-12" />
      <button
        type="button"
        onClick={() => setShow(!show)}
        aria-label={show ? "Hide password" : "Show password"}
        className="absolute right-2 top-8 inline-flex size-9 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-fg"
      >
        <Icon name={show ? "eyeoff" : "eye"} size={18} />
      </button>
    </div>
  );
}

const strengthLabel = ["", "Too short", "OK", "Good", "Strong"];
const strengthColor = ["bg-warn", "bg-warn", "bg-ok", "bg-ok", "bg-ok"];

export function PasswordStrength({ password }: { password: string }) {
  const s = passwordStrength(password);
  const ok = passwordOk(password);
  if (!password) return null;
  return (
    <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="mt-1 flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <div className="grid flex-1 grid-cols-4 gap-1" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-1.5 overflow-hidden rounded-full bg-surface-2">
              <motion.div className={cx("h-full", strengthColor[s])} initial={false} animate={{ width: i < s ? "100%" : "0%" }} transition={{ duration: 0.25 }} />
            </div>
          ))}
        </div>
        <span className="w-16 text-right text-xs font-medium text-muted" aria-live="polite">{strengthLabel[s]}</span>
      </div>
      <p className={cx("flex items-center gap-1.5 text-xs transition-colors", ok ? "text-ok" : "text-muted")}>
        <Icon name={ok ? "check" : "dot"} size={13} strokeWidth={2.4} />
        At least 8 characters
      </p>
    </motion.div>
  );
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

function LinkedInMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
      <rect width="24" height="24" rx="4" fill="#0A66C2" />
      <path fill="#fff" d="M7.1 9.4H4.6V19h2.5V9.4zM5.9 8.2a1.5 1.5 0 1 0 0-2.9 1.5 1.5 0 0 0 0 2.9zM19.4 19h-2.5v-4.7c0-1.1 0-2.6-1.6-2.6s-1.8 1.2-1.8 2.5V19H11V9.4h2.4v1.3c.3-.6 1.2-1.3 2.4-1.3 2.6 0 3.1 1.7 3.1 3.9V19z" />
    </svg>
  );
}

/** Google / LinkedIn buttons: plain links into the server's OAuth flow. Hidden if not configured; says so if the server is down. */
export function OAuthButtons({ verb }: { verb: "Continue" | "Sign up" }) {
  const { providers, serverDown } = useAuth();
  if (serverDown) return <FormAlert>Can't reach the server. Make sure it's running, then refresh this page.</FormAlert>;
  if (!providers.google && !providers.linkedin) return null;
  const btn = "inline-flex h-12 w-full items-center justify-center gap-2.5 rounded-full border-2 border-line-strong bg-surface font-display text-[19px] font-semibold leading-none text-fg transition hover:bg-surface-2";
  return (
    <>
      <div className="flex flex-col gap-2.5">
        {providers.google && (
          <motion.a whileTap={{ scale: 0.98 }} href={apiUrl("/api/auth/google")} className={btn}>
            <GoogleMark /> {verb} with Google
          </motion.a>
        )}
        {providers.linkedin && (
          <motion.a whileTap={{ scale: 0.98 }} href={apiUrl("/api/auth/linkedin")} className={btn}>
            <LinkedInMark /> {verb} with LinkedIn
          </motion.a>
        )}
      </div>
      <div className="my-4 flex items-center gap-3 font-display text-[17px] font-medium leading-5 text-muted">
        <span className="h-px flex-1 bg-line" /> or with email <span className="h-px flex-1 bg-line" />
      </div>
    </>
  );
}

export function FormAlert({ tone = "bad", children }: { tone?: "bad" | "ok" | "info"; children?: ReactNode }) {
  const t = { bad: "bg-bad-bg text-bad", ok: "bg-ok-bg text-ok", info: "bg-accent-weak text-accent-text" }[tone];
  return (
    <AnimatePresence initial={false}>
      {children && (
        <motion.div
          role={tone === "bad" ? "alert" : "status"}
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          className={cx("mb-5 flex items-start gap-2.5 rounded-xl px-4 py-3 text-sm leading-5", t)}
        >
          <Icon name={tone === "ok" ? "check" : tone === "info" ? "info" : "alert"} size={17} className="mt-px shrink-0" />
          <div className="min-w-0 flex-1">{children}</div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
