
import { useNavigate } from "react-router-dom";
import { useState } from "react";
import { Icon, type IconName } from "@/components/icons";
import { PageBody, Topbar } from "@/components/shell";
import { Badge, Button, Card, CardHeader, Field, Notice, Select } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { api, ApiError } from "@/lib/api";
import { useStore } from "@/lib/store";
import type { Mailbox } from "@/lib/types";

const CONFIRM = "DELETE MY DATA";

const presets: Record<string, { host: string; port: number; secure: boolean; help?: string }> = {
  Gmail: { host: "smtp.gmail.com", port: 587, secure: false, help: "Use an App Password (Google Account → Security → 2-Step Verification → App passwords), not your normal password." },
  "Outlook / Hotmail": { host: "smtp-mail.outlook.com", port: 587, secure: false, help: "Use an app password if your account has two-step verification." },
  Yahoo: { host: "smtp.mail.yahoo.com", port: 465, secure: true, help: "Generate an app password in Yahoo Account Security." },
  Zoho: { host: "smtp.zoho.com", port: 465, secure: true },
  Other: { host: "", port: 587, secure: false },
};

function MailboxCard({ mailbox, defaultEmail, defaultName, onChange }: { mailbox?: Mailbox; defaultEmail: string; defaultName: string; onChange: (m: Mailbox) => void }) {
  const { toast } = useStore();
  const [preset, setPreset] = useState(/@gmail\.com$/i.test(defaultEmail) ? "Gmail" : /@(outlook|hotmail|live)\./i.test(defaultEmail) ? "Outlook / Hotmail" : "Other");
  const [form, setForm] = useState({ host: presets[preset].host, port: presets[preset].port, secure: presets[preset].secure, user: defaultEmail, pass: "", fromName: defaultName });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<"" | "connect" | "test" | "disconnect">("");
  const [editing, setEditing] = useState(false);

  const pick = (name: string) => {
    setPreset(name);
    const p = presets[name];
    setForm((f) => ({ ...f, host: p.host || f.host, port: p.port, secure: p.secure }));
  };

  const connect = async () => {
    setBusy("connect");
    setErrors({});
    try {
      const r = await api<{ mailbox: Mailbox }>("/api/mailbox", { method: "PUT", body: form });
      onChange(r.mailbox);
      setForm((f) => ({ ...f, pass: "" }));
      setEditing(false);
      toast({ title: "Mailbox connected", body: `Your login worked. Approved applications will be emailed from ${r.mailbox.user}.`, tone: "ok" });
    } catch (e) {
      const err = e as ApiError;
      setErrors(err.fields ?? {});
      if (!Object.keys(err.fields ?? {}).length) toast({ title: "Not connected", body: err.message, tone: "bad" });
    } finally {
      setBusy("");
    }
  };
  const test = async () => {
    setBusy("test");
    try {
      const r = await api<{ sentTo: string }>("/api/mailbox/test", { method: "POST" });
      toast({ title: "Test email sent", body: `Check ${r.sentTo}. It came from your own mailbox.`, tone: "ok" });
    } catch (e) {
      toast({ title: "Test email failed", body: (e as Error).message, tone: "bad" });
    } finally {
      setBusy("");
    }
  };
  const disconnect = async () => {
    if (!window.confirm("Disconnect your mailbox? The saved app password is deleted. Approved applications won't be emailed until you connect again.")) return;
    setBusy("disconnect");
    try {
      await api("/api/mailbox", { method: "DELETE" });
      onChange({ connected: false });
      toast({ title: "Mailbox disconnected", body: "The saved password was deleted.", tone: "info" });
    } catch (e) {
      toast({ title: "Couldn't disconnect", body: (e as Error).message, tone: "bad" });
    } finally {
      setBusy("");
    }
  };

  if (mailbox?.connected && !editing) {
    return (
      <Card>
        <CardHeader title="Sending email" sub="Applications go out from your own mailbox, so recruiters hear from you, not a bot." right={<Badge tone="ok" icon="check" big>Connected</Badge>} />
        <dl className="grid gap-3 text-[13px] [grid-template-columns:repeat(auto-fit,minmax(180px,1fr))]">
          <div><dt className="text-muted">Sending address</dt><dd className="font-medium">{mailbox.user}</dd></div>
          <div><dt className="text-muted">SMTP server</dt><dd className="font-medium">{mailbox.host}:{mailbox.port} {mailbox.secure ? "(SSL)" : "(STARTTLS)"}</dd></div>
          <div><dt className="text-muted">Name shown</dt><dd className="font-medium">{mailbox.fromName || "—"}</dd></div>
          <div><dt className="text-muted">Password</dt><dd className="font-medium">Encrypted on the server · never shown</dd></div>
        </dl>
        <div className="mt-[18px] flex flex-wrap gap-2.5">
          <Button variant="secondary" icon="mail" disabled={!!busy} onClick={() => void test()}>{busy === "test" ? "Sending…" : "Send a test email to myself"}</Button>
          <Button variant="ghost" disabled={!!busy} onClick={() => { setForm((f) => ({ ...f, host: mailbox.host ?? f.host, port: mailbox.port ?? f.port, secure: mailbox.secure ?? f.secure, user: mailbox.user ?? f.user, fromName: mailbox.fromName ?? f.fromName })); setPreset("Other"); setEditing(true); }}>Change</Button>
          <Button variant="ghost" disabled={!!busy} onClick={() => void disconnect()}>Disconnect</Button>
        </div>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader title="Sending email" sub="Applications go out from your own mailbox, so recruiters hear from you, not a bot." right={<Badge tone="neutral" big>Not connected</Badge>} />
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void connect(); }}>
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(200px,1fr))]">
          <Select id="m-preset" label="Email provider" options={Object.keys(presets)} value={preset} onChange={pick} />
          <Field id="m-user" label="Email address" type="email" autoComplete="email" value={form.user} onChange={(e) => setForm({ ...form, user: e.target.value })} hint={errors.user} />
          <Field id="m-pass" label="App password" type="password" autoComplete="new-password" value={form.pass} onChange={(e) => setForm({ ...form, pass: e.target.value })} hint={errors.pass ?? "Stored encrypted. Never shown again."} />
          <Field id="m-name" label="Name shown to recipients" value={form.fromName} onChange={(e) => setForm({ ...form, fromName: e.target.value })} hint={errors.fromName} />
          <Field id="m-host" label="SMTP server" value={form.host} onChange={(e) => setForm({ ...form, host: e.target.value })} hint={errors.host} />
          <Select
            id="m-port"
            label="Port and security"
            options={["587 · STARTTLS", "465 · SSL", "2525 · STARTTLS", "25 · STARTTLS"]}
            value={`${form.port} · ${form.secure ? "SSL" : "STARTTLS"}`}
            onChange={(v) => { const [port, sec] = v.split(" · "); setForm({ ...form, port: Number(port), secure: sec === "SSL" }); }}
          />
        </div>
        {errors.port && <p className="text-[13px] text-bad">{errors.port}</p>}
        {presets[preset].help && <Notice tone="neutral" icon="key">{presets[preset].help}</Notice>}
        <div className="flex flex-wrap gap-2.5">
          <Button type="submit" icon="check" disabled={!!busy || !form.pass || !form.user || !form.host}>{busy === "connect" ? "Checking your login…" : "Connect mailbox"}</Button>
          {editing && <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>}
        </div>
        <p className="text-xs text-muted">We sign in to your provider once to check the details, then save them. Nothing is sent until you approve an application.</p>
      </form>
    </Card>
  );
}

export default function Settings() {
  const { profile, jobs, apps, log, deleteEverything, toast, status, setMailbox, resumeFile } = useStore();
  const { user, logout } = useAuth();
  const [typed, setTyped] = useState("");
  const navigate = useNavigate();
  const match = typed.trim() === CONFIRM;
  const [exporting, setExporting] = useState(false);

  async function downloadData() {
    setExporting(true);
    try {
      const data = await api<{ exportedAt: string }>("/api/export");
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `applypilot-data-${data.exportedAt.slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast({ title: "Export downloaded", body: "Your profile, preferences, jobs, drafts and activity log, as JSON.", tone: "ok" });
    } catch (e) {
      toast({ title: "Export failed", body: (e as Error).message, tone: "bad" });
    } finally {
      setExporting(false);
    }
  }

  const stored: { icon: IconName; label: string; n: string }[] = [
    { icon: "file", label: "Resume PDF", n: resumeFile ? `${resumeFile.name} · encrypted` : "Not uploaded" },
    { icon: "user", label: "Profile (parsed resume)", n: profile.name ? "Encrypted at rest" : "Empty" },
    { icon: "sliders", label: "Preferences", n: "1 record" },
    { icon: "brief", label: "Jobs and fit scores", n: `${jobs.length} postings` },
    { icon: "pencil", label: "Drafts and form answers", n: `${apps.length} drafts` },
    { icon: "clock", label: "Activity log", n: `${log.length} entries` },
    { icon: "mail", label: "Mailbox login", n: status?.mailbox.connected ? "Password encrypted at rest" : "Not connected" },
  ];

  return (
    <>
      <Topbar title="Settings & privacy" crumb="Setup" />
      <PageBody>
        <div className="flex flex-wrap items-start gap-6">
          <div className="flex min-w-0 flex-[3_1_600px] flex-col gap-5">
            <MailboxCard mailbox={status?.mailbox} defaultEmail={user?.email ?? profile.email} defaultName={profile.name || user?.name || ""} onChange={setMailbox} />

            <Card>
              <CardHeader title="API keys" sub="Set by whoever runs this ApplyPilot server, in its secret store. Never in the browser or the repo." />
              <div className="overflow-x-auto rounded-xl border border-line">
                <table className="w-full min-w-[680px] border-separate border-spacing-0 overflow-clip">
                  <thead>
                    <tr className="[&>th]:border-b [&>th]:border-line [&>th]:bg-surface-2 [&>th]:px-3.5 [&>th]:py-2.5 [&>th]:text-left [&>th]:text-xs [&>th]:font-semibold [&>th]:uppercase [&>th]:tracking-[0.04em] [&>th]:text-muted">
                      <th scope="col" style={{ width: "24%" }}>Key</th>
                      <th scope="col" style={{ width: "26%" }}>Value</th>
                      <th scope="col" style={{ width: "14%" }}>Status</th>
                      <th scope="col" style={{ width: "24%" }}>Notes</th>
                      <th scope="col" style={{ width: "12%" }}><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      { name: "Gemini API key", ok: !!status?.ai.ready, value: status?.ai.ready ? (status.ai.model ?? "Set") : "Not set", note: "Reads resumes, writes and fact-checks letters" },
                      { name: "Apify token", ok: !!status?.search.Naukri, value: status?.search.Naukri ? "Set" : "Not set", note: "Jobs from Naukri.com" },
                      { name: "Adzuna app ID + key", ok: !!status?.search.Adzuna, value: status?.search.Adzuna ? "Set" : "Not set", note: "Jobs in India from Adzuna" },
                      { name: "Jooble API key", ok: !!status?.search.Jooble, value: status?.search.Jooble ? "Set" : "Not set", note: "Jobs in India from Jooble" },
                    ].map((k) => (
                      <tr key={k.name} className="[&>*]:border-b [&>*]:border-line [&>*]:px-3.5 [&>*]:py-3 last:[&>*]:border-b-0">
                        <th scope="row" className="text-left font-medium">{k.name}</th>
                        <td><code className="whitespace-nowrap rounded-md bg-surface-2 px-2 py-0.5 font-mono text-[13px]">{k.value}</code></td>
                        <td><Badge tone={k.ok ? "ok" : "neutral"} dot>{k.ok ? "Ready" : "Not configured"}</Badge></td>
                        <td className="text-[13px] text-muted">{k.note}</td>
                        <td />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Your data"
                sub="What ApplyPilot stores and where it goes."
                right={<Button variant="secondary" size="sm" icon="download" disabled={exporting} onClick={downloadData}>{exporting ? "Preparing…" : "Download my data"}</Button>}
              />
              <ul>
                {stored.map((s) => (
                  <li key={s.label} className="flex items-center gap-3 border-t border-line py-[11px]">
                    <span className="text-muted"><Icon name={s.icon} size={17} /></span>
                    <span className="flex-1">{s.label}</span>
                    <span className="text-[13px] text-muted">{s.n}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-4">
                <Notice tone="neutral" icon="shieldcheck">
                  Your resume is sent only to <strong>Google Gemini</strong> (to read it, draft letters and fact-check them) and to <strong>the employer you approve</strong>. Nowhere else.
                </Notice>
              </div>
            </Card>

            <section id="delete" className="scroll-mt-6 rounded-[14px] border border-bad bg-surface p-6">
              <div className="flex items-start gap-3.5">
                <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-bad-bg text-bad"><Icon name="trash" size={20} /></span>
                <div>
                  <h2 className="text-base font-semibold leading-6 text-bad">Delete all my data</h2>
                  <p className="mt-1 leading-[22px]">
                    Permanently deletes your resume, profile, preferences, jobs, drafts, activity log and connected keys, then signs you out. Applications already sent can&apos;t be unsent. This can&apos;t be undone.
                  </p>
                </div>
              </div>
              <div className="mt-5 flex max-w-[560px] flex-col gap-2">
                <label htmlFor="del-confirm" className="font-medium">
                  Type <code className="rounded-[5px] bg-bad-bg px-1.5 py-0.5 font-mono text-bad">{CONFIRM}</code> to confirm
                </label>
                <input
                  id="del-confirm"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={CONFIRM}
                  aria-describedby="del-hint"
                  className="h-11 w-full rounded-[10px] border border-line-strong bg-surface px-3.5 font-mono text-sm outline-none focus:border-bad"
                />
                <span id="del-hint" className="text-xs text-muted">{match ? "Confirmed. The button is now active." : "The button stays disabled until the text matches exactly."}</span>
              </div>
              <Button
                variant="danger"
                size="lg"
                icon="trash"
                disabled={!match}
                className="mt-[18px] min-h-[52px] rounded-xl font-semibold"
                onClick={async () => {
                  if (await deleteEverything()) {
                    setTyped("");
                    navigate("/");
                  }
                }}
              >
                Delete all my data
              </Button>
            </section>
          </div>

          <div className="min-w-0 flex-[1_1_260px] self-stretch">
            <Card className="lg:sticky lg:top-6">
              <h2 className="mb-3 text-[15px] font-semibold">Privacy note</h2>
              <ul className="flex list-disc flex-col gap-2 pl-[18px] text-[13px] leading-5">
                <li>Your resume is encrypted at rest.</li>
                <li>Nothing is sent without your approval on that exact application.</li>
                <li>Forms are never submitted for you; you submit them yourself.</li>
                <li>LinkedIn and Indeed are never automated.</li>
                <li>Your mailbox password is stored encrypted and never shown again.</li>
              </ul>
              <div className="mt-5 border-t border-line pt-4">
                <div className="text-[13px] text-muted">Signed in as</div>
                <div className="font-medium [overflow-wrap:anywhere]">{user?.email ?? "—"}</div>
                {user && user.providers.length > 0 && (
                  <div className="mt-1 text-xs text-muted">Linked: {user.providers.map((p) => (p === "google" ? "Google" : "LinkedIn")).join(", ")}{user.hasPassword ? " · password" : ""}</div>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button variant="secondary" size="sm" icon="logout" onClick={async () => { await logout(); navigate("/"); }}>Sign out</Button>
                  <Button variant="ghost" size="sm" onClick={async () => { await logout(true); toast({ title: "Signed out everywhere", body: "Every device now needs to sign in again.", tone: "ok" }); navigate("/login"); }}>Sign out of all devices</Button>
                </div>
              </div>
            </Card>
          </div>
        </div>
      </PageBody>
    </>
  );
}
