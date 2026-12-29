import { useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { AuthLayout, FormAlert, OAuthButtons, PasswordField, SubmitButton, TextField } from "@/components/auth-ui";
import { Link } from "@/components/link";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { safeNext } from "@/lib/next";
import { emailError } from "@/lib/validation";

export { safeNext };

export default function Login() {
  const { login, resendVerification } = useAuth();
  const navigate = useNavigate();
  const params = new URLSearchParams(useLocation().search);
  const next = safeNext(params.get("next"));

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(params.get("reason") === "expired" ? "Your session ended. Please log in again." : null);
  const [busy, setBusy] = useState(false);

  const emailErr = touched ? emailError(email) : null;
  const passErr = touched && !password ? "Enter your password." : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    setError(null);
    setNotice(null);
    if (emailError(email) || !password) return;
    setBusy(true);
    try {
      await login(email.trim(), password);
      navigate(next, { replace: true });
    } catch (err) {
      setError(err as ApiError);
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setNotice(await resendVerification(email.trim()).catch((e: ApiError) => e.message));
    setError(null);
  }

  return (
    <AuthLayout headline={["Pick up", "where you", "left off"]} stops={[{ label: "Email", done: !emailError(email) }, { label: "Password", done: !!password }]} leaving={busy} title="Welcome back" sub="Log in to review your drafts." footer={<>New to ApplyPilot? <Link href="/signup" className="text-accent underline decoration-2 underline-offset-4">Create an account</Link></>}>
      <OAuthButtons verb="Continue" />
      <FormAlert tone="info">{notice}</FormAlert>
      <FormAlert>
        {error && (
          <>
            {error.message}
            {error.code === "email_not_verified" && (
              <button type="button" onClick={resend} className="ml-1 font-medium underline">Resend link</button>
            )}
            {error.code === "account_locked" && (
              <Link href="/forgot-password" className="ml-1 font-medium underline">Reset password</Link>
            )}
          </>
        )}
      </FormAlert>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <TextField label="Email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} value={email} maxLength={254} onChange={(e) => setEmail(e.target.value)} error={emailErr} />
        <PasswordField
          label="Password"
          autoComplete="current-password"
          value={password}
          maxLength={128}
          onChange={(e) => setPassword(e.target.value)}
          error={passErr}
          right={<Link href="/forgot-password" className="text-sm text-accent-text underline">Forgot password?</Link>}
        />
        <SubmitButton busy={busy}>{busy ? "Logging in…" : "Log in"}</SubmitButton>
      </form>
    </AuthLayout>
  );
}
