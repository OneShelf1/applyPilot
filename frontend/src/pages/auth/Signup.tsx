import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { AuthLayout, FieldError, FormAlert, OAuthButtons, PasswordField, PasswordStrength, SubmitButton, TextField } from "@/components/auth-ui";
import { Link } from "@/components/link";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { emailError, emailSuggestion, nameError, passwordOk } from "@/lib/validation";

export default function Signup() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [terms, setTerms] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [serverFields, setServerFields] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  const errors = {
    name: nameError(name),
    email: emailError(email),
    password: !password ? "Choose a password." : passwordOk(password) ? null : "Use at least 8 characters.",
    terms: terms ? null : "Please accept the terms to continue.",
  };
  const show = (k: keyof typeof errors) => (touched[k] ? errors[k] : null) ?? serverFields[k] ?? null;
  const suggestion = emailSuggestion(email);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTouched({ name: true, email: true, password: true, terms: true });
    setFormError(null);
    setServerFields({});
    if (Object.values(errors).some(Boolean)) return;
    setBusy(true);
    try {
      await register(name.trim(), email.trim(), password);
      navigate(`/verify-email?sent=1&email=${encodeURIComponent(email.trim().toLowerCase())}`);
    } catch (err) {
      const ae = err as ApiError;
      setServerFields(ae.fields ?? {});
      if (!Object.keys(ae.fields ?? {}).length) setFormError(ae);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout
      headline={["Set up once,", "wake up", "to jobs"]}
      stops={[{ label: "Name", done: !errors.name }, { label: "Email", done: !errors.email }, { label: "Password", done: !errors.password }, { label: "Terms", done: terms }]}
      leaving={busy}
      title="Create your account" sub="You approve every application yourself." footer={<>Already have an account? <Link href="/login" className="text-accent underline decoration-2 underline-offset-4">Log in</Link></>}>
      <OAuthButtons verb="Sign up" />
      <FormAlert>
        {formError && (
          <>
            {formError.message}
            {formError.code === "account_exists" && (
              <span className="mt-1 flex gap-4 font-medium">
                <Link href="/login" className="underline">Log in</Link>
                <Link href="/forgot-password" className="underline">Forgot password?</Link>
              </span>
            )}
          </>
        )}
      </FormAlert>
      <form noValidate onSubmit={submit} className="flex flex-col gap-3">
        <TextField
          label="Full name"
          autoComplete="name"
          value={name}
          maxLength={100}
          onChange={(e) => { setName(e.target.value); setServerFields((f) => ({ ...f, name: "" })); }}
          onBlur={() => setTouched((t) => ({ ...t, name: true }))}
          error={show("name")}
        />
        <TextField
          label="Email"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          value={email}
          maxLength={254}
          onChange={(e) => { setEmail(e.target.value); setFormError(null); setServerFields((f) => ({ ...f, email: "" })); }}
          onBlur={() => setTouched((t) => ({ ...t, email: true }))}
          error={show("email")}
          hint={
            suggestion && (
              <button type="button" onClick={() => setEmail(suggestion)} className="self-start text-[13px] text-accent-text underline">
                Did you mean {suggestion}?
              </button>
            )
          }
        />
        <div>
          <PasswordField
            label="Password"
            autoComplete="new-password"
            value={password}
            maxLength={128}
            onChange={(e) => { setPassword(e.target.value); setServerFields((f) => ({ ...f, password: "" })); }}
            onBlur={() => setTouched((t) => ({ ...t, password: true }))}
            error={show("password")}
          />
          <PasswordStrength password={password} />
        </div>
        <div>
          <label className="flex cursor-pointer items-start gap-2.5 text-sm leading-5">
            <input type="checkbox" checked={terms} onChange={(e) => { setTerms(e.target.checked); setTouched((t) => ({ ...t, terms: true })); }} className="mt-0.5 size-[18px] shrink-0 accent-[var(--accent)]" />
            <span className="text-muted">I agree to the <a href="/terms" target="_blank" rel="noreferrer" className="text-accent-text underline">Terms</a> and <a href="/privacy" target="_blank" rel="noreferrer" className="text-accent-text underline">Privacy Policy</a>. ApplyPilot never sends anything without my approval.</span>
          </label>
          <FieldError id="terms-err">{show("terms")}</FieldError>
        </div>
        <SubmitButton busy={busy}>{busy ? "Creating account…" : "Create account"}</SubmitButton>
      </form>
    </AuthLayout>
  );
}
