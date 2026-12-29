import { AnimatePresence, MotionConfig } from "motion/react";
import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { Navigate, Route, Routes, useLocation, useOutlet, type Location } from "react-router-dom";
import { Slide, ToastContainer } from "react-toastify";
import { PageTransition } from "@/components/motion";
import { Sidebar } from "@/components/shell";
import { Button, EmptyState, Skeleton } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { safeNext } from "@/lib/next";
import { useStore } from "@/lib/store";
import Landing from "@/pages/Landing";
import { Privacy, Terms } from "@/pages/Legal";

const Activity = lazy(() => import("@/pages/Activity"));
const Dashboard = lazy(() => import("@/pages/Dashboard"));
const DraftReview = lazy(() => import("@/pages/DraftReview"));
const Jobs = lazy(() => import("@/pages/Jobs"));
const NotFound = lazy(() => import("@/pages/NotFound"));
const Onboarding = lazy(() => import("@/pages/Onboarding"));
const Preferences = lazy(() => import("@/pages/Preferences"));
const Queue = lazy(() => import("@/pages/Queue"));
const Settings = lazy(() => import("@/pages/Settings"));
const Login = lazy(() => import("@/pages/auth/Login"));
const Signup = lazy(() => import("@/pages/auth/Signup"));
const VerifyEmail = lazy(() => import("@/pages/auth/VerifyEmail"));
const ForgotPassword = lazy(() => import("@/pages/auth/ForgotPassword"));
const ResetPassword = lazy(() => import("@/pages/auth/ResetPassword"));
const AuthCallback = lazy(() => import("@/pages/auth/AuthCallback"));

const titles: Record<string, string> = {
  "/login": "Log in · ApplyPilot",
  "/signup": "Sign up · ApplyPilot",
  "/verify-email": "Confirm your email · ApplyPilot",
  "/forgot-password": "Reset password · ApplyPilot",
  "/reset-password": "New password · ApplyPilot",
  "/": "ApplyPilot — Apply smarter, never blindly",
  "/privacy": "Privacy policy · ApplyPilot",
  "/terms": "Terms · ApplyPilot",
  "/onboarding": "Profile & resume · ApplyPilot",
  "/dashboard": "Dashboard · ApplyPilot",
  "/jobs": "Jobs · ApplyPilot",
  "/queue": "Approval queue · ApplyPilot",
  "/activity": "Activity log · ApplyPilot",
  "/preferences": "Preferences · ApplyPilot",
  "/settings": "Settings & privacy · ApplyPilot",
};

/** Skeleton shown while a page's code loads. */
function PageLoading() {
  return (
    <div className="flex flex-col gap-4 px-4 pt-7 md:px-8" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-7 w-56" />
      <Skeleton className="h-32 w-full" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

function FullScreenLoading() {
  return (
    <div className="flex min-h-screen items-center justify-center" aria-busy="true" aria-label="Loading">
      <div className="size-8 animate-spin rounded-full border-[3px] border-accent-weak border-t-accent" />
    </div>
  );
}

const nextParam = (l: Location) => `?next=${encodeURIComponent(l.pathname + l.search)}`;

/** Signed-in users only; waits for the data to load. */
function RequireAuth({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const { ready, loadError, reload } = useStore();
  const location = useLocation();
  if (status === "loading") return <FullScreenLoading />;
  if (status === "guest") return <Navigate to={`/login${nextParam(location)}`} replace />;
  if (loadError) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <EmptyState icon="alert" title="Couldn't load your data" body={loadError} action={<Button size="sm" icon="refresh" onClick={reload}>Try again</Button>} />
      </div>
    );
  }
  if (!ready) return <FullScreenLoading />;
  return <>{children}</>;
}

/** Log in / sign up pages: skip them when already signed in. */
function GuestOnly({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const location = useLocation();
  if (status === "loading") return <FullScreenLoading />;
  // Signing in flips status to "authed" before the page's own navigate(next) runs, so honour ?next= here too.
  if (status === "authed") return <Navigate to={safeNext(new URLSearchParams(location.search).get("next"))} replace />;
  return <>{children}</>;
}

const screen = (el: ReactNode) => <PageTransition><Suspense fallback={<FullScreenLoading />}>{el}</Suspense></PageTransition>;

/** Sidebar stays put; only the content column animates between routes. */
function AppLayout() {
  const location = useLocation();
  const outlet = useOutlet(); // captured per render, so the exiting page keeps its own content
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <AnimatePresence mode="wait" initial={false}>
          <PageTransition key={location.pathname}>
            <Suspense fallback={<PageLoading />}>
              {outlet}
            </Suspense>
          </PageTransition>
        </AnimatePresence>
      </div>
    </div>
  );
}

export default function App() {
  const location = useLocation();
  useEffect(() => {
    document.title = location.pathname.startsWith("/drafts/") ? "Review draft · ApplyPilot" : (titles[location.pathname] ?? "ApplyPilot");
    window.scrollTo(0, 0);
  }, [location.pathname]);

  // Top-level key: landing/onboarding/app swap as whole screens; inside the app only the outlet animates.
  const inApp = /^\/(dashboard|jobs|drafts|queue|activity|preferences|settings)(\/|$)/.test(location.pathname);
  const top = inApp ? "app" : location.pathname;

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence mode="wait">
        <Routes location={location} key={top}>
          <Route path="/" element={<PageTransition><Landing /></PageTransition>} />
          <Route path="/privacy" element={<PageTransition><Privacy /></PageTransition>} />
          <Route path="/terms" element={<PageTransition><Terms /></PageTransition>} />
          <Route path="/login" element={screen(<GuestOnly><Login /></GuestOnly>)} />
          <Route path="/signup" element={screen(<GuestOnly><Signup /></GuestOnly>)} />
          <Route path="/forgot-password" element={screen(<GuestOnly><ForgotPassword /></GuestOnly>)} />
          <Route path="/verify-email" element={screen(<VerifyEmail />)} />
          <Route path="/reset-password" element={screen(<ResetPassword />)} />
          <Route path="/auth/callback" element={screen(<AuthCallback />)} />
          <Route path="/onboarding" element={screen(<RequireAuth><Onboarding /></RequireAuth>)} />
          <Route element={<RequireAuth><AppLayout /></RequireAuth>}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/jobs" element={<Jobs />} />
            <Route path="/drafts/:id" element={<DraftReview />} />
            <Route path="/drafts" element={<Navigate to="/queue" replace />} />
            <Route path="/queue" element={<Queue />} />
            <Route path="/activity" element={<Activity />} />
            <Route path="/preferences" element={<Preferences />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </AnimatePresence>
      <ToastContainer position="bottom-right" autoClose={4500} newestOnTop transition={Slide} closeOnClick={false} pauseOnFocusLoss theme="colored" toastClassName="ap-toast" />
    </MotionConfig>
  );
}
