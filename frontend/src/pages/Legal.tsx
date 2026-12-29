import type { ReactNode } from "react";
import { DataRoutes } from "@/components/data-routes";
import { SiteFooter, SiteHeader } from "@/components/site-header";

/** The sections are given as data so the page can list them beside the text. */
function LegalPage({ title, intro, top, parts }: { title: string; intro: string; top?: ReactNode; parts: { title: string; items: string[] }[] }) {
  const id = (t: string) => t.toLowerCase().replace(/[^a-z]+/g, "-");
  return (
    <>
      <SiteHeader />
      <main>
        <div className="sky overflow-x-clip">
          <div className="mx-auto max-w-[1200px] px-5 pb-16 pt-10 md:px-10 md:pb-20 md:pt-14">
            <h1 className="font-display text-[40px] font-bold leading-none tracking-[-0.02em] md:text-[58px]">{title}</h1>
            <p className="mt-4 max-w-[52ch] text-[17px] leading-7 text-muted">{intro}</p>
            {top && <div className="mt-10 md:mt-12">{top}</div>}
          </div>
        </div>
        <div className="mx-auto grid max-w-[1200px] gap-x-16 px-5 py-14 md:px-10 md:py-20 lg:grid-cols-[250px_minmax(0,1fr)]">
          <nav aria-label="On this page" className="sticky top-28 flex flex-col gap-3 self-start text-[15px] max-lg:hidden">
            {parts.map((p) => <a key={p.title} href={`#${id(p.title)}`} className="text-muted hover:text-fg">{p.title}</a>)}
          </nav>
          <div className="flex max-w-[68ch] flex-col gap-12">
            {parts.map((p) => (
              <section key={p.title} id={id(p.title)} className="scroll-mt-28">
                <h2 className="font-display text-[28px] font-semibold leading-8">{p.title}</h2>
                <ul className="mt-4 flex flex-col gap-3.5 text-base leading-7">
                  {p.items.map((i) => <li key={i} className="relative pl-6 before:absolute before:left-0 before:top-[11px] before:size-2 before:rounded-full before:bg-[#ffb627]">{i}</li>)}
                </ul>
              </section>
            ))}
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

export function Privacy() {
  return (
    <LegalPage title="Privacy policy" intro="What ApplyPilot stores, where it goes, and how to remove it." top={<DataRoutes />} parts={[
      { title: "What we store", items: [
        "Your account: name, email address, and a hashed password or your linked Google or LinkedIn sign-in.",
        "Your resume PDF and the profile made from it. Both are encrypted at rest.",
        "Your job preferences, the jobs found for you, your drafts and your activity log.",
        "If you connect a mailbox: its server details and your app password, which is encrypted and never shown again.",
      ] },
      { title: "Who it's shared with", items: [
        "Google Gemini, when AI is on: your resume PDF to read it, and your resume lines, the job posting and your letter to write and fact-check drafts.",
        "An employer, only when you approve that exact application: your letter and, if you uploaded one, your resume PDF, sent from your own mailbox.",
        "Job sites (Adzuna, Jooble, and Naukri through Apify): your target roles and cities are used as search terms. Your name and resume are not sent.",
        "We don't sell your data or use it for advertising.",
      ] },
      { title: "Cookies", items: ["Only cookies needed for signing in and staying signed in. There are no advertising or tracking cookies."] },
      { title: "Your choices", items: [
        "Download everything as a file from Settings & privacy.",
        "Turn AI off in Preferences. Nothing more is then sent to Gemini when drafting. Uploading a resume still uses it if this server has AI set up.",
        "Delete everything from Settings & privacy. Emails already sent to employers can't be recalled.",
      ] },
    ]} />
  );
}

export function Terms() {
  return (
    <LegalPage title="Terms of use" intro="The rules for using ApplyPilot, in plain language." parts={[
      { title: "What ApplyPilot does", items: [
        "It finds job postings, scores them against your profile and drafts cover letters.",
        "It emails an application only when you approve it and the job has an email address. Application forms are always submitted by you.",
      ] },
      { title: "Your part", items: [
        "Give accurate information, and only information about yourself.",
        "Read every letter before you approve it. You are responsible for what is sent in your name.",
        "Only connect a mailbox that belongs to you, and don't use ApplyPilot to send spam.",
      ] },
      { title: "What we can't promise", items: [
        "AI can make mistakes, and the fact-checker can miss some. It helps you check; it doesn't replace reading the letter.",
        "Postings come from other sites and may be out of date or wrong. Fit scores are estimates.",
        "Using ApplyPilot doesn't guarantee interviews or job offers.",
      ] },
      { title: "Ending your use", items: ["You can delete your account and all its data at any time in Settings & privacy."] },
    ]} />
  );
}
