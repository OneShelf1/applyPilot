
import { Link } from "@/components/link";
import { useParams } from "react-router-dom";
import { useMemo, useState } from "react";
import { Dialog } from "@/components/dialog";
import { Icon } from "@/components/icons";
import { PageBody, Topbar } from "@/components/shell";
import { Badge, Button, ButtonLink, Card, CardHeader, Cite, CompanyMark, EmptyState, Notice, ScoreRing, SourceLabel, StatusBadge, cx } from "@/components/ui";
import { formName, webLink } from "@/lib/format";
import { isEmptyLetter, uncheckedClaims, unsupportedClaims } from "@/lib/gate";
import { useStore } from "@/lib/store";

export default function DraftReview() {
  const { id = "" } = useParams<{ id: string }>();
  const { appById, jobById, profile, prefs, sentToday, removeSentence, editSentence, recheckDraft, rewriteDraft, approveAndSend, reject, status, resumeFile } = useStore();
  const app = appById(id);
  const job = app && jobById(app.jobId);

  const [editing, setEditing] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [attested, setAttested] = useState(false);
  const [sending, setSending] = useState(false);
  const [vouched, setVouched] = useState(false);
  const [saving, setSaving] = useState(0); // edits being saved and fact-checked
  const [busy, setBusy] = useState<"" | "check" | "rewrite">("");

  // Resume lines by reference (R1 = contact line), from the user's saved profile.
  const resumeLines = useMemo(() => {
    const m: Record<string, string> = { R1: [profile.name, profile.location, profile.email, profile.link].filter(Boolean).join(" · ") };
    for (const e of profile.experience) for (const l of e.lines) m[l.ref] = `${l.text} (${e.company})`;
    for (const ed of profile.education) if (ed.ref) m[ed.ref] = `${ed.degree}, ${ed.school}`;
    return m;
  }, [profile]);

  if (!app || !job) {
    return (
      <>
        <Topbar title="Draft not found" crumb={<Link href="/queue" className="underline">Approval queue</Link>} />
        <PageBody>
          <EmptyState icon="inbox" title="This draft doesn't exist anymore" body="It may have been deleted. Nothing was sent." action={<ButtonLink href="/queue" variant="secondary" size="sm">Back to the queue</ButtonLink>} />
        </PageBody>
      </>
    );
  }

  const flags = unsupportedClaims(app);
  const locked = app.status !== "drafted";
  const unchecked = uncheckedClaims(app);
  const empty = isEmptyLetter(app);
  const working = saving > 0 || busy !== "";
  const canCheck = prefs.provider === "claude" && !!status?.ai.ready;
  const posting = webLink(job.applyUrl);
  const canApprove = !locked && flags.length === 0 && !empty && !editing && !working && app.method !== "manual";
  const cited = [...new Set(app.paragraphs.flatMap((p) => p.sentences).flatMap((s) => (s.cite.kind === "resume" ? [s.cite.ref] : [])).concat("R1"))].sort(
    (a, b) => parseInt(a.slice(1)) - parseInt(b.slice(1)),
  );
  const mailbox = status?.mailbox;
  // Forms (and postings without an email address) are handed back to the user, never submitted for them.
  const handoff = app.method === "form" || !job.recipient;
  const sample = !handoff && isSampleAddress(job.recipient ?? "");
  const needsMailbox = !handoff && !sample && !mailbox?.connected;
  const willQueue = !handoff && sentToday >= prefs.dailyCap;

  const wants = job.requirements?.length ? job.requirements : [...job.matched.map((t) => ({ text: t, matched: true })), ...job.gaps.map((t) => ({ text: t, matched: false }))];

  const gate =
    app.status === "sent"
      ? { title: `Sent ${app.sentAt ? new Date(app.sentAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : ""} with your approval`, sub: "Logged in your activity log." }
      : app.status === "approved"
        ? { title: "Approved, waiting for tomorrow's cap", sub: "Cancel it from the approval queue." }
        : app.status === "rejected"
          ? { title: "Rejected. Nothing was sent.", sub: "Restore it from the approval queue." }
          : flags.length
            ? { title: `Resolve ${flags.length} flagged sentence${flags.length > 1 ? "s" : ""} to approve`, sub: "Nothing is sent until you confirm." }
            : empty
              ? { title: "This letter is empty", sub: "Rewrite the draft to approve it." }
            : working
              ? { title: busy === "rewrite" ? "Writing a new draft…" : "Checking your wording…", sub: "This can take a minute." }
            : editing
              ? { title: "Finish editing to approve", sub: "Each sentence you change is checked against your resume." }
              : { title: "Ready for your decision", sub: "Nothing is sent until you confirm." };

  const edit = async (sentenceId: string, text: string) => {
    setSaving((n) => n + 1);
    await editSentence(app.id, sentenceId, text);
    setSaving((n) => n - 1);
  };
  const run = async (what: "check" | "rewrite") => {
    if (what === "rewrite" && !window.confirm("Write this letter again from your current resume? Your edits to this draft are replaced.")) return;
    setEditing(false);
    setBusy(what);
    await (what === "check" ? recheckDraft(app.id) : rewriteDraft(app.id));
    setBusy("");
  };

  const send = async () => {
    setSending(true);
    const ok = await approveAndSend(app.id, { userConfirmed: true, attested, ...(unchecked.length ? { acceptUnchecked: vouched } : {}) });
    setSending(false);
    if (ok) setConfirmOpen(false);
  };

  return (
    <>
      <Topbar title="Review draft" crumb={<><Link href="/queue" className="text-accent-text underline">Approval queue</Link> / {job.company}</>} />
      <PageBody>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={app.status} big />
          {flags.length > 0 ? (
            <Badge tone="bad" icon="alert" big>{flags.length} unsupported claim{flags.length > 1 ? "s" : ""}</Badge>
          ) : empty ? (
            <Badge tone="bad" icon="alert" big>Letter is empty</Badge>
          ) : saving > 0 ? (
            <Badge tone="neutral" icon="clock" big>Checking your edit…</Badge>
          ) : unchecked.length > 0 ? (
            <Badge tone="warn" icon="alert" big>{unchecked.length} sentence{unchecked.length > 1 ? "s" : ""} edited by you, not checked</Badge>
          ) : (
            <Badge tone="ok" icon="shieldcheck" big>Every claim traced to your resume</Badge>
          )}
          <Badge tone="neutral" icon={app.method === "email" ? "mail" : "form"} big>
            {handoff ? `${formName(job.source)} · you submit it` : sample ? "Sample address · not emailed" : mailbox?.connected ? `Email from ${mailbox.user}` : "Email · mailbox not connected"}
          </Badge>
          <span className="ml-auto text-[13px] text-muted">
            Drafted {new Date(app.draftedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} · {app.writer === "claude" ? "Written by AI, fact-checked" : app.writer === "sample" ? "Sample draft" : "From your resume lines"}
          </span>
        </div>

        <div className="flex flex-wrap items-start gap-6">
          {/* Left: the posting */}
          <div className="min-w-0 flex-[5_1_380px] self-stretch">
            <Card id="posting" className="lg:sticky lg:top-6">
              <div className="flex items-start gap-3.5">
                <CompanyMark name={job.company} size={44} />
                <div className="min-w-0 flex-1">
                  <h2 className="text-lg font-semibold leading-[26px]">{job.title}</h2>
                  <div className="text-[13px] text-muted">{job.company} · {job.location}{job.salary && ` · ${job.salary}`}</div>
                </div>
                <ScoreRing score={job.score} size={52} stroke={5} />
              </div>
              <div className="mb-[18px] mt-3.5 flex flex-wrap items-center gap-2.5">
                <SourceLabel source={job.source} />
                {posting && <a href={posting} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-[13px] text-accent-text underline">Original posting<Icon name="ext" size={14} /></a>}
              </div>
              <div className="mb-5 rounded-[10px] bg-surface-2 px-3.5 py-3 text-[13px] leading-5">
                <strong>{job.score === undefined ? "Not scored" : `Why ${job.score}`}:</strong> {job.reason}
              </div>
              {job.about && (
                <>
                  <h3 className="mb-2 font-semibold">About the role</h3>
                  <p className="mb-5 leading-[22px]">{job.about}</p>
                </>
              )}
              {wants.length > 0 && <h3 className="mb-2.5 font-semibold">What they&apos;re looking for</h3>}
              <ul className="mb-5 flex flex-col gap-2">
                {wants.map((r) => (
                  <li key={r.text} className="flex gap-2.5 leading-[22px]">
                    <span className={cx("mt-[3px]", r.matched ? "text-ok" : "text-warn")}>
                      <Icon name={r.matched ? "check" : "gap"} size={15} strokeWidth={2.3} label={r.matched ? "On your resume" : "Not on your resume"} />
                    </span>
                    {r.text}
                  </li>
                ))}
              </ul>
              {job.recipient && (
                <>
                  <h3 className="mb-2 font-semibold">How to apply</h3>
                  <p className="leading-[22px]">Email {job.recipient} with a cover letter and resume.</p>
                </>
              )}
            </Card>
          </div>

          {/* Right: the letter */}
          <div className="flex min-w-0 flex-[7_1_560px] flex-col gap-5">
            <Card>
              <CardHeader
                title="Cover letter"
                right={
                  <div className="flex flex-wrap items-center gap-3.5 text-xs text-muted">
                    <span className="inline-flex items-center"><Cite cite={{ kind: "resume", ref: "R5" }} onClickHref="#src-r5" /><span className="ml-1.5">resume line</span></span>
                    <span className="inline-flex items-center"><Cite cite={{ kind: "posting" }} /><span className="ml-1.5">from the posting</span></span>
                    <span className="inline-flex items-center"><Cite cite={{ kind: "none", note: "" }} /><span className="ml-1.5">flagged, can&apos;t be sent</span></span>
                  </div>
                }
              />
              <div className="flex flex-col gap-3.5">
                {editing && (
                  <div className="flex items-center gap-2.5 rounded-[10px] bg-accent-weak px-3.5 py-2.5 text-[13px] text-accent-text">
                    <Icon name="pencil" size={16} />
                    <span className="flex-1">Click a sentence to change it. {canCheck ? "Each changed sentence is fact-checked against your resume when you click away." : "AI is off or not set up, so changed sentences are marked “not checked”."}</span>
                    <Button variant="secondary" size="sm" onClick={() => setEditing(false)}>Done editing</Button>
                  </div>
                )}
                {app.writer === "resume" && !locked && (
                  <Notice tone="warn" icon="pencil">
                    <strong>Basic letter, written without AI.</strong> It joins your closest resume lines together. Rewrite it in your own words before you approve it.
                  </Notice>
                )}
                {!locked && !editing && (
                  <div className="flex flex-wrap gap-2">
                    {canCheck && flags.length + unchecked.length > 0 && <Button variant="secondary" size="sm" icon="shieldcheck" disabled={working} onClick={() => void run("check")}>{busy === "check" ? "Checking…" : "Check again"}</Button>}
                    <Button variant="ghost" size="sm" icon="refresh" disabled={working} onClick={() => void run("rewrite")}>{busy === "rewrite" ? "Writing…" : "Rewrite draft"}</Button>
                  </div>
                )}
                <article className={cx("flex flex-col gap-4 rounded-xl bg-bg px-[22px] py-5 text-[15px] leading-7", editing ? "border-2 border-accent" : "border border-line")}>
                  <p>{app.greeting}</p>
                  {app.paragraphs.map((p) => (
                    <p key={p.id}>
                      {p.sentences.map((s) => (
                        <span key={s.id}>
                          {editing ? (
                            <span
                              key={s.text}
                              role="textbox"
                              aria-label="Sentence"
                              contentEditable
                              suppressContentEditableWarning
                              onBlur={(e) => void edit(s.id, e.currentTarget.textContent ?? s.text)}
                              className={cx("rounded px-0.5 outline-none focus:bg-accent-weak", s.cite.kind === "none" && "bg-bad-bg shadow-[inset_0_-2px_0_var(--red)]")}
                            >
                              {s.text}
                            </span>
                          ) : s.cite.kind === "none" ? (
                            <span className="rounded-[3px] bg-bad-bg px-0.5 shadow-[inset_0_-2px_0_var(--red)]">{s.text}</span>
                          ) : (
                            s.text
                          )}
                          <Cite cite={s.cite} />{" "}
                        </span>
                      ))}
                    </p>
                  ))}
                  <p className="whitespace-pre-line">
                    {app.signoff}
                    <Cite cite={{ kind: "resume", ref: "R1" }} />
                  </p>
                </article>

                {!locked &&
                  flags.map((s) => (
                    <div key={s.id} role="alert" className="flex flex-wrap items-start gap-3 rounded-xl border border-bad bg-bad-bg px-4 py-3.5">
                      <span className="mt-0.5 text-bad"><Icon name="alert" strokeWidth={2} /></span>
                      <div className="min-w-0 flex-[1_1_280px] leading-[21px]">
                        <strong className="text-bad">Fact-checker: unsupported claim</strong>
                        <div>{s.cite.kind === "none" ? s.cite.note : ""} Correct the wording, remove the sentence, or add the evidence to your profile and check again.</div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {!editing && <Button variant="secondary" size="sm" icon="pencil" disabled={working} onClick={() => setEditing(true)}>Edit</Button>}
                        <Button variant="danger" size="sm" icon="trash" disabled={working} onClick={() => removeSentence(app.id, s.id)}>Remove sentence</Button>
                        <ButtonLink href="/onboarding" variant="secondary" size="sm">Edit profile</ButtonLink>
                      </div>
                    </div>
                  ))}
              </div>
            </Card>

            {app.answers.length > 0 && <Card>
              <CardHeader level={3} title="Form answers" sub="Pre-filled from your profile and preferences." />
              {app.answers.map((a) => (
                <div key={a.id} className="flex flex-col gap-1.5 border-t border-line py-3.5">
                  <div className="text-[13px] font-medium text-muted">{a.question}</div>
                  <div className="leading-[22px]">
                    {a.answer}
                    <Cite cite={a.cite} />
                  </div>
                </div>
              ))}
            </Card>}

            <Card>
              <CardHeader level={3} title="Resume lines cited" sub={`${cited.length} lines from your saved resume`} />
              <ul>
                {cited.map((ref) => (
                  <li key={ref} id={`src-${ref.toLowerCase()}`} className="flex scroll-mt-24 items-baseline gap-2.5 border-t border-line py-2.5 text-[13px] leading-5 target:bg-accent-weak">
                    <span className="w-9 shrink-0 font-mono text-xs font-medium text-accent-text">{ref}</span>
                    <span>{resumeLines[ref] ?? "Line not in your saved resume"}</span>
                  </li>
                ))}
              </ul>
            </Card>

            <div className="sticky bottom-4 z-10 flex flex-wrap items-center gap-3 rounded-[14px] border border-line bg-surface px-5 py-4 shadow-card">
              <div className="flex min-w-0 flex-[1_1_260px] items-center gap-2.5 text-[13px] leading-[19px]">
                <span className="text-ok"><Icon name="usercheck" size={20} strokeWidth={1.9} /></span>
                <span>
                  <strong>{gate.title}</strong>
                  <br />
                  <span className="text-muted">{gate.sub}</span>
                </span>
              </div>
              <div className="flex flex-wrap gap-2.5">
                <Button variant="danger-ghost" icon="x" disabled={locked} onClick={() => reject(app.id)}>Reject</Button>
                <Button variant="secondary" icon="pencil" disabled={locked || busy !== ""} onClick={() => setEditing(!editing)}>{editing ? "Done editing" : "Edit"}</Button>
                <Button icon="send" disabled={!canApprove} onClick={() => { setAttested(false); setVouched(false); setConfirmOpen(true); }}>{handoff ? "Approve" : "Approve & send"}</Button>
              </div>
            </div>
          </div>
        </div>
      </PageBody>

      <Dialog open={confirmOpen} onClose={() => setConfirmOpen(false)} labelledBy="cf-title">
        <div className="flex items-start gap-3.5">
          <span className="inline-flex size-[42px] shrink-0 items-center justify-center rounded-[11px] bg-accent-weak text-accent-text"><Icon name="send" size={20} /></span>
          <div>
            <h2 id="cf-title" className="text-lg font-semibold leading-[26px]">{handoff ? "Approve, then submit it yourself?" : willQueue ? "Approve this application?" : "Send this application?"}</h2>
            <p className="mt-0.5 text-muted">
              {handoff
                ? "ApplyPilot never submits application forms for you. After you approve, it moves to Needs manual."
                : willQueue
                  ? "Today's cap is reached, so it sends first thing tomorrow."
                  : sample
                    ? "This is a sample address, so it's recorded but not emailed."
                    : "This can't be unsent. Please check the details."}
            </p>
          </div>
        </div>
        <dl className="mt-[18px]">
          <Row k="Role" v={`${job.title}, ${job.company}`} />
          {handoff ? (
            <Row k="How" v={`Open the posting from Needs manual, paste your letter, submit it there, then click Mark applied.`} />
          ) : (
            <>
              <Row k="To" v={`${job.recipient}${sample ? " (sample address: not emailed)" : ""}`} />
              <Row k="From" v={mailbox?.connected ? `${mailbox.user} (your mailbox)` : "Your mailbox (not connected)"} />
              <Row k="Attached" v={resumeFile ? `Cover letter, ${resumeFile.name}` : "Cover letter only (no resume PDF uploaded)"} />
            </>
          )}
          <Row k="Daily cap" v={handoff ? "Doesn't count toward your daily cap" : willQueue ? `${sentToday} of ${prefs.dailyCap} used · queued for tomorrow` : `This is send ${sentToday + 1} of ${prefs.dailyCap} today`} />
        </dl>
        {needsMailbox && (
          <div className="mt-4">
            <Notice tone="warn" icon="mail">
              Connect your mailbox in <Link href="/settings" className="underline">Settings</Link> first. Applications are emailed from your own address.
            </Notice>
          </div>
        )}
        <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-xl bg-surface-2 p-3.5 leading-[21px]">
          <input type="checkbox" checked={attested} onChange={(e) => setAttested(e.target.checked)} className="mt-0.5 size-[18px] shrink-0 accent-[var(--accent)]" />
          <span>I&apos;ve read this application, and everything in it is true about me.</span>
        </label>
        {unchecked.length > 0 && (
          <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-xl bg-warn-bg p-3.5 leading-[21px]">
            <input type="checkbox" checked={vouched} onChange={(e) => setVouched(e.target.checked)} className="mt-0.5 size-[18px] shrink-0 accent-[var(--accent)]" />
            <span>
              {unchecked.length === 1 ? "This sentence was" : "These sentences were"} not fact-checked. I vouch for {unchecked.length === 1 ? "it" : "them"} myself:
              {unchecked.map((s) => <span key={s.id} className="mt-1 block italic">“{s.text}”</span>)}
            </span>
          </label>
        )}
        <div className="mt-5 flex justify-end gap-2.5">
          <Button variant="secondary" onClick={() => setConfirmOpen(false)}>Cancel</Button>
          <Button icon="send" disabled={!attested || sending || needsMailbox || (unchecked.length > 0 && !vouched)} onClick={send}>{handoff || willQueue ? "Yes, approve" : sample ? "Yes, record it" : "Yes, send application"}</Button>
        </div>
      </Dialog>
    </>
  );
}

/** Same rule as the server: reserved example domains are never emailed. */
function isSampleAddress(email: string) {
  const d = (email.split("@")[1] ?? "").toLowerCase();
  return /(^|\.)example\.(com|net|org)$/.test(d) || /\.(example|test|invalid|localhost)$/.test(d) || d === "localhost";
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex gap-3 border-t border-line py-2.5">
      <dt className="w-[110px] shrink-0 text-muted">{k}</dt>
      <dd className="min-w-0 flex-1">{v}</dd>
    </div>
  );
}
