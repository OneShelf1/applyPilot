import { useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { AuthLayout, FormAlert, PasswordField, PasswordStrength, SubmitButton } from "@/components/auth-ui";
import { PlaneButton } from "@/components/plane-button";
import { Link } from "@/components/link";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { notify } from "@/lib/notify";
import { passwordOk } from "@/lib/validation";

export default function ResetPassword() {
  const token = new URLSearchParams(useLocation().search).get("token") ?? "";
  const { resetPassword } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
    return (
      <AuthLayout title="That link isn't valid" sub="Request a new password-reset link.">
        <PlaneButton href="/forgot-password">Get a new link</PlaneButton>
      </AuthLayout>
    );
  }

  const passErr = touched && !passwordOk(password) ? "Use at least 8 characters." : (error?.fields.password ?? null);
  const confirmErr = touched && confirm !== password ? "The passwords don't match." : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    setError(null);
    if (!passwordOk(password) || confirm !== password) return;
    setBusy(true);
    try {
      await resetPassword(token, password);
      notify({ title: "Password changed", body: "You're signed in. Other devices were signed out.", tone: "ok" });
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setError(err as ApiError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout title="Choose a new password" sub="This signs you out on every other device." footer={<Link href="/login" className="text-accent underline decoration-2 underline-offset-4">Back to log in</Link>}>
      <FormAlert>{error && !Object.keys(error.fields).length && error.message}</FormAlert>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <div>
          <PasswordField label="New password" autoComplete="new-password" value={password} maxLength={128} onChange={(e) => setPassword(e.target.value)} error={passErr} />
          <PasswordStrength password={password} />
        </div>
        <PasswordField label="Confirm new password" autoComplete="new-password" value={confirm} maxLength={128} onChange={(e) => setConfirm(e.target.value)} error={confirmErr} />
        <SubmitButton busy={busy}>{busy ? "Saving…" : "Save new password"}</SubmitButton>
      </form>
    </AuthLayout>
  );
}
