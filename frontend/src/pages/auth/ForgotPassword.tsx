import { useState, type FormEvent } from "react";
import { AuthLayout, FormAlert, SubmitButton, TextField } from "@/components/auth-ui";
import { Link } from "@/components/link";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { emailError } from "@/lib/validation";

export default function ForgotPassword() {
  const { forgotPassword } = useAuth();
  const [email, setEmail] = useState("");
  const [touched, setTouched] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    setError(null);
    if (emailError(email)) return;
    setBusy(true);
    try {
      setSent(await forgotPassword(email.trim()));
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout title="Reset your password" sub="Enter your account's email and we'll send you a link." footer={<Link href="/login" className="text-accent underline decoration-2 underline-offset-4">Back to log in</Link>}>
      <FormAlert tone="ok">{sent && <>{sent} The link expires in 1 hour.</>}</FormAlert>
      <FormAlert>{error}</FormAlert>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <TextField label="Email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" value={email} maxLength={254} onChange={(e) => setEmail(e.target.value)} error={touched ? emailError(email) : null} />
        <SubmitButton busy={busy}>{busy ? "Sending…" : sent ? "Send again" : "Send reset link"}</SubmitButton>
      </form>
    </AuthLayout>
  );
}
