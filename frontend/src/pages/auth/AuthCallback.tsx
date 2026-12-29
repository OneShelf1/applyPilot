import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { AuthLayout, FormAlert } from "@/components/auth-ui";
import { PlaneButton } from "@/components/plane-button";
import { useAuth } from "@/lib/auth";
import { notify } from "@/lib/notify";

const reasons: Record<string, string> = {
  cancelled: "Sign-in was cancelled.",
  email_not_verified: "Your Google/LinkedIn email isn't verified. Verify it there, or sign up with email.",
  provider_not_configured: "This sign-in option isn't set up on the server yet.",
  invalid_state: "The sign-in took too long or was started in another tab. Please try again.",
  invalid_nonce: "The sign-in couldn't be verified. Please try again.",
};

/** Google/LinkedIn send the user here. The session is already in the httpOnly cookie. */
export default function AuthCallback() {
  const params = new URLSearchParams(useLocation().search);
  const { completeOAuth } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(params.get("status") === "error" ? (reasons[params.get("reason") ?? ""] ?? "Sign-in failed. Please try again.") : null);
  const ran = useRef(false);

  useEffect(() => {
    if (error || ran.current) return;
    ran.current = true;
    completeOAuth().then((ok) => {
      if (ok) {
        notify({ title: "Signed in", tone: "ok" });
        navigate("/dashboard", { replace: true });
      } else setError("Sign-in failed. Please try again.");
    });
  }, [error, completeOAuth, navigate]);

  return error ? (
    <AuthLayout title="Couldn't sign you in">
      <FormAlert>{error}</FormAlert>
      <PlaneButton href="/login">Back to log in</PlaneButton>
    </AuthLayout>
  ) : (
    <AuthLayout title="Signing you in…" />
  );
}
