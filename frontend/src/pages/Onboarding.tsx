
import { Link } from "@/components/link";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { LogoLink } from "@/components/logo";
import { ThemeToggle } from "@/components/theme";
import { Badge, Button, ButtonLink, Card, CardHeader, Cite, Field, Notice, Skeleton, cx } from "@/components/ui";
import { SampleBanner } from "@/components/shell";
import { useStore } from "@/lib/store";
import type { Profile } from "@/lib/types";

const steps = ["Resume", "Profile", "Preferences", "First search"];
type Role = Profile["experience"][number];
type Edu = Profile["education"][number];

const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Next free resume-line reference. R1 is the contact line; lines and education share the numbering. */
function nextRef(p: Profile, taken: string[] = []) {
  const nums = [...p.experience.flatMap((e) => e.lines.map((l) => l.ref)), ...p.education.map((e) => e.ref ?? ""), ...taken].map((r) => parseInt(r.replace(/^R/i, ""), 10)).filter(Number.isFinite);
  return `R${Math.max(1, ...nums) + 1}`;
}


export default function Onboarding() {
  const { profile, setProfile, toast, resumeFile, uploadResume, retryResume, removeResumeFile, status } = useStore();
  const [p, setP] = useState<Profile>(profile);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [skill, setSkill] = useState("");
  const [saved, setSaved] = useState(true);
  const [editingRole, setEditingRole] = useState<string | null>(null);
  const [editingEdu, setEditingEdu] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const aiReady = status?.ai.ready ?? false;
  const reading = uploading || resumeFile?.status === "reading";
  const read = resumeFile?.status === "read";
  const retry = async () => {
    if (!saved && !window.confirm("Reading your resume replaces the unsaved changes on this page. Continue?")) return;
    setUploading(true);
    await retryResume();
    setUploading(false);
  };

  // A new profile from the server (e.g. after an upload) replaces what's on screen.
  useEffect(() => {
    setP(profile);
    setSaved(true);
  }, [profile]);

  const accept = async (f?: File) => {
    if (!f) return;
    if (f.type !== "application/pdf") return toast({ title: "That isn't a PDF", body: "Upload your resume as a PDF up to 4 MB.", tone: "bad" });
    if (f.size > 4 * 1024 * 1024) return toast({ title: "File too large", body: "Resumes can be up to 4 MB.", tone: "bad" });
    if (!saved && !window.confirm("Uploading a resume replaces the unsaved changes on this page. Continue?")) return;
    setUploading(true);
    await uploadResume(f);
    setUploading(false);
    if (input.current) input.current.value = "";
  };

  const update = (next: Profile) => {
    setP(next);
    setSaved(false);
  };
  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => update({ ...p, [k]: v });
  const addSkill = () => {
    const v = skill.trim();
    if (v && !p.skills.some((s) => s.toLowerCase() === v.toLowerCase())) set("skills", [...p.skills, v]);
    setSkill("");
  };

  const setRole = (id: string, patch: Partial<Role>) => set("experience", p.experience.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  const addRole = () => {
    const id = `e${Date.now().toString(36)}`;
    update({ ...p, experience: [{ id, title: "", company: "", location: "", dates: "", lines: [{ ref: nextRef(p), text: "" }] }, ...p.experience] });
    setEditingRole(id);
  };
  const finishRole = (id: string) => {
    const role = p.experience.find((e) => e.id === id);
    if (role) setRole(id, { lines: role.lines.map((l) => ({ ...l, text: l.text.trim() })).filter((l) => l.text) });
    setEditingRole(null);
  };
  const setEdu = (i: number, patch: Partial<Edu>) => set("education", p.education.map((e, j) => (j === i ? { ...e, ...patch } : e)));
  const addEdu = () => {
    update({ ...p, education: [...p.education, { degree: "", school: "", dates: "", ref: nextRef(p) }] });
    setEditingEdu(p.education.length);
  };

  const save = async () => {
    const clean: Profile = {
      ...p,
      experience: p.experience.filter((e) => e.title.trim() || e.company.trim()).map((e) => ({ ...e, lines: e.lines.filter((l) => l.text.trim()) })),
      education: p.education.filter((e) => e.degree.trim() || e.school.trim()),
    };
    if (await setProfile(clean)) {
      setSaved(true);
      setEditingRole(null);
      setEditingEdu(null);
      toast({ title: "Profile saved", body: "Cover letters will cite these lines.", tone: "ok" });
    }
  };

  return (
    <div className="min-h-screen">
      <header className="flex flex-wrap items-center gap-4 border-b border-line bg-surface px-4 py-4 md:px-8">
        <LogoLink />
        <ol aria-label="Setup progress" className="mx-auto hidden items-center gap-2.5 md:flex">
          {steps.map((s, i) => (
            <li key={s} className="flex items-center gap-2.5" aria-current={i === 1 ? "step" : undefined}>
              {i > 0 && <span aria-hidden className="h-px w-8 bg-line-strong" />}
              <span
                className={cx(
                  "inline-flex size-6 items-center justify-center rounded-full text-xs font-semibold",
                  i === 0 && read ? "bg-accent text-on-accent" : i <= 1 ? "border-2 border-accent text-accent-text" : "border border-line-strong text-muted",
                )}
              >
                {i === 0 && read ? <Icon name="check" size={14} strokeWidth={2.5} /> : i + 1}
              </span>
              <span className={cx("text-[13px] font-medium", i > 1 && "text-muted")}>{s}</span>
            </li>
          ))}
        </ol>
        <div className="ml-auto flex items-center gap-2.5 md:ml-0">
          <ThemeToggle />
          <Link href="/dashboard" className="text-[13px] text-muted underline">Skip for now</Link>
        </div>
      </header>

      <main className="mx-auto flex max-w-[1120px] flex-col gap-6 px-4 pb-16 pt-9 md:px-8">
        <SampleBanner />
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[28px] font-semibold leading-9 tracking-tight">Your resume, read carefully</h1>
            <p className="mt-1.5 max-w-[620px] text-[15px] leading-6 text-muted">
              {aiReady ? "Gemini reads your PDF once. You correct anything it got wrong." : "Upload your PDF so it's attached to emailed applications, and enter your experience below."} Cover letters can only cite what you save here.
            </p>
          </div>
          <Badge tone="ok" icon="lock" big>Encrypted at rest</Badge>
        </div>

        <div className="flex flex-wrap gap-5">
          <label
            htmlFor="resume-file"
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); void accept(e.dataTransfer.files[0]); }}
            aria-disabled={reading}
            className={cx(
              "flex min-w-0 flex-[2_1_420px] cursor-pointer flex-col items-center justify-center gap-2.5 rounded-2xl border-2 border-dashed px-6 py-9 text-center transition-colors",
              dragging ? "border-accent bg-accent-weak" : "border-line-strong bg-surface",
              reading && "pointer-events-none opacity-60",
            )}
          >
            <span className="inline-flex size-12 items-center justify-center rounded-xl bg-accent-weak text-accent-text"><Icon name="upload" size={24} /></span>
            <span className="text-base font-semibold">{resumeFile ? "Drop a newer resume PDF here" : "Drag your resume PDF here"}</span>
            <span className="text-[13px] text-muted">or <span className="font-medium text-accent-text underline">browse files</span> · PDF up to 4 MB</span>
            <input ref={input} id="resume-file" type="file" accept="application/pdf" className="sr-only" disabled={reading} onChange={(e) => void accept(e.target.files?.[0])} />
          </label>
          {(reading || resumeFile) && (
            <Card className="flex-[1_1_300px] p-5">
              {reading ? (
                <div className="flex flex-col gap-3" aria-busy="true" aria-label="Reading your resume">
                  <div className="text-[13px] font-medium">{aiReady ? "Gemini is reading your resume…" : "Uploading…"}</div>
                  <Skeleton className="h-3 w-3/4" />
                  <Skeleton className="h-3 w-2/3" />
                  <Skeleton className="h-3 w-1/2" />
                  {aiReady && <div className="text-xs text-muted">This can take up to two minutes when the AI is busy.</div>}
                </div>
              ) : (
                resumeFile && (
                  <>
                    <div className="flex items-center gap-3">
                      <span className="inline-flex h-12 w-10 items-end justify-center rounded-md bg-bad-bg pb-1.5 text-[10px] font-bold text-bad">PDF</span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold">{resumeFile.name}</div>
                        <div className="text-xs text-muted">{kb(resumeFile.size)} · uploaded {new Date(resumeFile.uploadedAt).toLocaleDateString()}</div>
                      </div>
                    </div>
                    <ul className="mt-4 flex flex-col gap-2 text-[13px]">
                      <li className="flex items-center gap-2"><span className="text-ok"><Icon name="check" size={16} strokeWidth={2.2} /></span>Stored encrypted · attached to emailed applications</li>
                      <li className="flex items-center gap-2">
                        {read ? (
                          <><span className="text-ok"><Icon name="check" size={16} strokeWidth={2.2} /></span>Read into your profile: check every field below</>
                        ) : resumeFile.status === "failed" ? (
                          <><span className="text-bad"><Icon name="alert" size={16} strokeWidth={2} /></span><strong className="text-bad">Not read into your profile</strong></>
                        ) : (
                          <><span className="text-warn"><Icon name="alert" size={16} strokeWidth={2} /></span>{aiReady ? "Not confirmed as read: check the fields below, or read it again" : "Not read automatically (AI isn't set up): fill in below"}</>
                        )}
                      </li>
                    </ul>
                    {resumeFile.status === "failed" && (
                      <div role="alert" className="mt-3 rounded-[10px] bg-bad-bg px-3 py-2.5 text-[13px] leading-5 text-bad">
                        {resumeFile.error ?? "Something went wrong."} Your profile hasn&apos;t changed. Try again, or fill in the fields below by hand.
                      </div>
                    )}
                    <div className="mt-4 flex flex-wrap gap-2">
                      {!read && aiReady && <Button size="sm" icon="refresh" onClick={() => void retry()}>{resumeFile.status === "failed" ? "Retry" : "Read it again"}</Button>}
                      <Button variant="secondary" size="sm" icon="upload" onClick={() => input.current?.click()}>Replace file</Button>
                      <Button variant="ghost" size="sm" icon="trash" onClick={() => void removeResumeFile()}>Remove PDF</Button>
                    </div>
                  </>
                )
              )}
            </Card>
          )}
        </div>

        <Notice tone="accent" icon="spark">
          <strong>Check every field.</strong> Tags like <Cite cite={{ kind: "resume", ref: "R4" }} onClickHref="#exp" /> are resume line numbers. Cover letters cite them, so what you fix here is what employers read.
        </Notice>

        <div className="flex flex-wrap gap-5">
          <Card className="flex-[3_1_520px]">
            <CardHeader title="Basics" sub="Shown at the top of every application." />
            <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(220px,1fr))]">
              <Field id="f-name" label="Full name" value={p.name} onChange={(e) => set("name", e.target.value)} />
              <Field id="f-head" label="Headline" value={p.headline} onChange={(e) => set("headline", e.target.value)} hint="Also used as your search role if Preferences has none." />
              <Field id="f-email" label="Email" type="email" value={p.email} onChange={(e) => set("email", e.target.value)} />
              <Field id="f-phone" label="Phone" type="tel" value={p.phone} onChange={(e) => set("phone", e.target.value)} />
              <Field id="f-loc" label="Location" value={p.location} onChange={(e) => set("location", e.target.value)} />
              <Field id="f-link" label="Portfolio or GitHub" value={p.link} onChange={(e) => set("link", e.target.value)} />
            </div>
          </Card>

          <Card className="flex-[2_1_340px]">
            <CardHeader title="Skills" sub="Only these can appear as matched skills." right={<span className="text-[13px] text-muted">{p.skills.length} skills</span>} />
            <div className="flex flex-wrap gap-2">
              {p.skills.map((s) => (
                <span key={s} className="inline-flex h-8 items-center gap-1 rounded-full bg-accent-weak pl-3 pr-1 text-[13px] font-medium text-accent-text">
                  {s}
                  <button type="button" aria-label={`Remove ${s}`} onClick={() => set("skills", p.skills.filter((x) => x !== s))} className="inline-flex size-6 items-center justify-center rounded-full">
                    <Icon name="x" size={14} strokeWidth={2} />
                  </button>
                </span>
              ))}
              {!p.skills.length && <span className="text-[13px] text-muted">No skills yet.</span>}
            </div>
            <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); addSkill(); }}>
              <label htmlFor="f-skill" className="sr-only">Add a skill</label>
              <input id="f-skill" value={skill} onChange={(e) => setSkill(e.target.value)} placeholder="Add a skill" onBlur={addSkill} className="h-10 min-w-0 flex-1 rounded-[9px] border border-line-strong bg-surface px-3 text-sm outline-none focus:border-accent" />
              <Button type="submit" variant="secondary" icon="plus">Add</Button>
            </form>
            <p className="mt-3 text-xs text-muted">Add only skills you can show evidence for. The fact-checker flags letters that claim more.</p>
          </Card>
        </div>

        <div className="flex flex-wrap gap-5">
          <Card id="exp" className="flex-[2_1_520px]">
            <CardHeader title="Experience" sub="Most recent first. Each bullet is one citable resume line." right={<Button variant="secondary" size="sm" icon="plus" onClick={addRole}>Add role</Button>} />
            {!p.experience.length && <p className="text-[13px] text-muted">No roles yet. Upload your resume{aiReady ? "" : " PDF"} or click Add role. Drafts need at least one resume line.</p>}
            <ol>
              {p.experience.map((e, i) => (
                <li key={e.id} className="relative pb-7 pl-8">
                  {i < p.experience.length - 1 && <span aria-hidden className="absolute -bottom-1.5 left-[7px] top-[22px] w-0.5 bg-line" />}
                  <span aria-hidden className={cx("absolute left-0 top-1 size-4 rounded-full border-[3px] bg-surface", i === 0 ? "border-accent" : "border-line-strong")} />
                  {editingRole === e.id ? (
                    <div className="flex flex-col gap-3 rounded-xl border border-accent p-4">
                      <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(180px,1fr))]">
                        <Field id={`r-title-${e.id}`} label="Job title" value={e.title} onChange={(ev) => setRole(e.id, { title: ev.target.value })} />
                        <Field id={`r-co-${e.id}`} label="Company" value={e.company} onChange={(ev) => setRole(e.id, { company: ev.target.value })} />
                        <Field id={`r-loc-${e.id}`} label="Location" value={e.location} onChange={(ev) => setRole(e.id, { location: ev.target.value })} />
                        <Field id={`r-dates-${e.id}`} label="Dates" placeholder="Mar 2022 – Present" value={e.dates} onChange={(ev) => setRole(e.id, { dates: ev.target.value })} />
                      </div>
                      <div className="text-[13px] font-medium">Resume lines</div>
                      {e.lines.map((l, li) => (
                        <div key={l.ref} className="flex items-start gap-2">
                          <span className="mt-2.5"><Cite cite={{ kind: "resume", ref: l.ref }} onClickHref="#exp" /></span>
                          <label htmlFor={`r-line-${l.ref}`} className="sr-only">Resume line {l.ref}</label>
                          <textarea
                            id={`r-line-${l.ref}`}
                            rows={2}
                            value={l.text}
                            maxLength={500}
                            onChange={(ev) => setRole(e.id, { lines: e.lines.map((x, xi) => (xi === li ? { ...x, text: ev.target.value } : x)) })}
                            className="min-h-[44px] w-full min-w-0 flex-1 rounded-[9px] border border-line-strong bg-surface px-3 py-2 text-sm outline-none focus:border-accent"
                          />
                          <button type="button" aria-label={`Remove line ${l.ref}`} onClick={() => setRole(e.id, { lines: e.lines.filter((_, xi) => xi !== li) })} className="mt-1.5 inline-flex size-8 items-center justify-center rounded-lg text-muted hover:bg-surface-2">
                            <Icon name="trash" size={16} />
                          </button>
                        </div>
                      ))}
                      <div className="flex flex-wrap gap-2">
                        <Button variant="ghost" size="sm" icon="plus" onClick={() => setRole(e.id, { lines: [...e.lines, { ref: nextRef(p), text: "" }] })}>Add line</Button>
                        <span className="flex-1" />
                        <Button variant="ghost" size="sm" icon="trash" onClick={() => { set("experience", p.experience.filter((x) => x.id !== e.id)); setEditingRole(null); }}>Remove role</Button>
                        <Button variant="secondary" size="sm" icon="check" onClick={() => finishRole(e.id)}>Done</Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
                        <div>
                          <div className="text-[15px] font-semibold">{e.title || "Untitled role"}</div>
                          <div className="text-[13px] text-muted">{[e.company, e.location].filter(Boolean).join(" · ")}</div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[13px] tabular-nums text-muted">{e.dates}</span>
                          <button type="button" aria-label={`Edit ${e.title} at ${e.company}`} onClick={() => setEditingRole(e.id)} className="inline-flex size-8 items-center justify-center rounded-lg text-muted hover:bg-surface-2">
                            <Icon name="pencil" size={16} />
                          </button>
                        </div>
                      </div>
                      <ul className="mt-2.5 flex flex-col gap-1.5">
                        {e.lines.map((l) => (
                          <li key={l.ref} className="flex items-baseline gap-1 leading-[22px]">
                            <span className="flex-1">{l.text}</span>
                            <Cite cite={{ kind: "resume", ref: l.ref }} onClickHref="#exp" />
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </li>
              ))}
            </ol>
          </Card>

          <Card className="flex-[1_1_300px] self-start">
            <CardHeader title="Education" />
            <div className="flex flex-col gap-4">
              {p.education.map((ed, i) =>
                editingEdu === i ? (
                  <div key={ed.ref ?? i} className="flex flex-col gap-3 rounded-xl border border-accent p-4">
                    <Field id={`ed-deg-${i}`} label="Degree" value={ed.degree} onChange={(ev) => setEdu(i, { degree: ev.target.value })} />
                    <Field id={`ed-sch-${i}`} label="School" value={ed.school} onChange={(ev) => setEdu(i, { school: ev.target.value })} />
                    <Field id={`ed-dates-${i}`} label="Dates" value={ed.dates} onChange={(ev) => setEdu(i, { dates: ev.target.value })} />
                    <Field id={`ed-note-${i}`} label="Note (optional)" value={ed.note ?? ""} onChange={(ev) => setEdu(i, { note: ev.target.value })} />
                    <div className="flex gap-2">
                      <Button variant="ghost" size="sm" icon="trash" onClick={() => { set("education", p.education.filter((_, j) => j !== i)); setEditingEdu(null); }}>Remove</Button>
                      <span className="flex-1" />
                      <Button variant="secondary" size="sm" icon="check" onClick={() => setEditingEdu(null)}>Done</Button>
                    </div>
                  </div>
                ) : (
                  <div key={ed.ref ?? i} className="flex items-start gap-3">
                    <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-[9px] bg-surface-2 text-muted"><Icon name="file" /></span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[15px] font-semibold">{ed.degree || "Untitled"}{ed.ref && <Cite cite={{ kind: "resume", ref: ed.ref }} onClickHref="#exp" />}</div>
                      <div className="text-[13px] text-muted">{[ed.school, ed.dates].filter(Boolean).join(" · ")}</div>
                      {ed.note && <div className="mt-2 text-[13px]">{ed.note}</div>}
                    </div>
                    <button type="button" aria-label={`Edit ${ed.degree}`} onClick={() => setEditingEdu(i)} className="inline-flex size-8 items-center justify-center rounded-lg text-muted hover:bg-surface-2">
                      <Icon name="pencil" size={16} />
                    </button>
                  </div>
                ),
              )}
              {!p.education.length && <p className="text-[13px] text-muted">No education yet.</p>}
            </div>
            <div className="mt-4"><Button variant="ghost" size="sm" icon="plus" onClick={addEdu}>Add education</Button></div>
          </Card>
        </div>

        <div className="sticky bottom-3 flex flex-wrap items-center justify-between gap-4 rounded-[14px] border border-line bg-surface px-5 py-4 shadow-sm">
          <span className="inline-flex items-center gap-2 text-[13px] text-muted">
            <Icon name="lock" size={16} />
            {saved ? "Saved · encrypted at rest" : "Unsaved changes · nothing is used until you save"}
          </span>
          <div className="flex flex-wrap gap-2.5">
            <Button variant="ghost" disabled={saved} onClick={() => { setP(profile); setSaved(true); setEditingRole(null); setEditingEdu(null); }}>Discard changes</Button>
            <Button icon="check" disabled={saved} onClick={() => void save()}>Save profile</Button>
            <ButtonLink href="/preferences" variant="secondary" iconRight="chev">Next: preferences</ButtonLink>
          </div>
        </div>
      </main>
    </div>
  );
}
