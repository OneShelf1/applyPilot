import { useReducedMotion } from "motion/react";
import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { Closing } from "@/components/closing";
import { Hero } from "@/components/hero";
import { HowItWorks } from "@/components/how-it-works";
import { Never } from "@/components/never";
import { SiteFooter, SiteHeader } from "@/components/site-header";
import { useAuth } from "@/lib/auth";

export default function Landing() {
  const signedIn = useAuth().status === "authed";
  const { hash, key } = useLocation();
  const still = useReducedMotion();
  // Section links work from other pages too, and again when the same link is clicked twice.
  useEffect(() => {
    if (!hash) return;
    // The hero measures itself just after mounting and the fonts change its height. Scroll once both have settled.
    let left = false;
    const settled = new Promise((done) => setTimeout(done, 120));
    void Promise.all([settled, document.fonts.ready]).then(() => {
      if (!left) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: still ? "auto" : "smooth" });
    });
    return () => {
      left = true;
    };
  }, [hash, key, still]);

  return (
    <>
      <SiteHeader />
      <main>
        <div className="sky overflow-x-clip"><Hero signedIn={signedIn} /></div>
        <HowItWorks />
        <Never />
        <Closing signedIn={signedIn} />
      </main>
      <SiteFooter />
    </>
  );
}
