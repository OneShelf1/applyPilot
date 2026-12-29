import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { AuthLayout, FormAlert } from "@/components/auth-ui";
import { PlaneButton } from "@/components/plane-button";
import { Icon } from "@/components/icons";
import { Link } from "@/components/link";
import { Button } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { notify } from "@/lib/notify";

/**
 * Two modes:
 *  - /verify-email?sent=1&email=…  "Check your inbox" after sign-up, with a resend button.
 *  - /verify-email?token=…         The link from the email: confirms and signs in.
 */
export default function VerifyEmail() {
  const params = new URLSearchParams(useLocation().search);
  const token = params.get("token");
  const email = params.get("email") ?? "";
  const { verifyEmail, resendVerification } = useAuth();
  const navigate = useNavigate();
  const [state, setState] = useState<"idle" | "verifying" | "error">(token ? "verifying" : "idle");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const ran = useRef(false);

  useEffect(() => {
    if (!token || ran.current) return; // links are single-use: never submit twice (StrictMode)
    ran.current = true;
    verifyEmail(token)
      .then(() => {
        notify({ title: "Email confirmed", body: "Welcome to ApplyPilot. Start by checking your profile.", tone: "ok" });
        navigate("/onboarding", { replace: true });
      })
      .catch((e: ApiError) => {
        setState("error");
        setError(e.message);
      });
  }, [token, verifyEmail, navigate]);

  useEffect(() => {
    if (!cooldown) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function resend() {
    try {
      setInfo(await resendVerification(email));
      setCooldown(60);
    } catch (e) {
      setError((e as ApiError).message);
    }
  }

  if (state === "verifying") {
    return (
      <AuthLayout title="Confirming your email…">
        <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1, ease: "linear" }} className="size-8 rounded-full border-[3px] border-accent-weak border-t-accent" aria-label="Loading" />
      </AuthLayout>
    );
  }

  if (state === "error") {
    return (
      <AuthLayout title="That link didn't work" sub="Links expire after 24 hours and work only once.">
        <FormAlert>{error}</FormAlert>
        <div className="flex flex-col items-start gap-3">
          <PlaneButton href="/login">Log in to get a new link</PlaneButton>
          <Link href="/signup" className="py-1 font-medium text-accent-text underline">Sign up again</Link>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Check your inbox" sub={<>We sent a confirmation link to <strong className="text-fg">{email || "your email"}</strong>. Click it to finish creating your account.</>}>
      <motion.div initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 260, damping: 18 }} className="mb-6 inline-flex size-16 items-center justify-center rounded-2xl bg-accent-weak text-accent-text">
        <Icon name="mail" size={30} />
      </motion.div>
      <FormAlert tone="ok">{info}</FormAlert>
      <FormAlert>{error}</FormAlert>
      <ul className="mb-6 flex flex-col gap-2 text-sm text-muted">
        <li>• The link expires in 24 hours.</li>
        <li>• Can't find it? Check spam or promotions.</li>
        <li>• Wrong address? <Link href="/signup" className="text-accent-text underline">Sign up again</Link>.</li>
      </ul>
      {email && (
        <Button variant="secondary" full className="!rounded-full" onClick={resend} disabled={cooldown > 0}>
          {cooldown > 0 ? `Resend available in ${cooldown}s` : "Resend the link"}
        </Button>
      )}
    </AuthLayout>
  );
}
