import { useState, type FormEvent } from "react";
import { useStore } from "@/lib/store";
import { Dialog } from "./dialog";
import { Button, Field } from "./ui";

const blank = { title: "", company: "", location: "", recipient: "", url: "", description: "" };

/** Add a job by hand. With a recruiter's email, the approved letter is sent from the user's mailbox. */
export function AddJobDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { addJob } = useStore();
  const [f, setF] = useState(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const bind = (k: keyof typeof blank) => ({
    id: `aj-${k}`,
    value: f[k],
    error: errors[k],
    onChange: (e: { target: { value: string } }) => {
      setF({ ...f, [k]: e.target.value });
      setErrors({ ...errors, [k]: "" });
    },
  });

  async function submit(e: FormEvent) {
    e.preventDefault();
    const url = f.url.trim();
    const missing: Record<string, string> = {};
    if (!f.title.trim()) missing.title = "Enter the job title.";
    if (!f.company.trim()) missing.company = "Enter the company.";
    if (!f.recipient.trim() && !url) missing.recipient = "Add an email address or a link, so there's a way to apply.";
    setErrors(missing);
    if (Object.keys(missing).length) return;
    setBusy(true);
    const problems = await addJob({
      title: f.title.trim(), company: f.company.trim(), location: f.location.trim(), description: f.description,
      ...(f.recipient.trim() ? { recipient: f.recipient.trim() } : {}),
      ...(url ? { url: /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}` } : {}),
    });
    setBusy(false);
    if (problems) return setErrors(problems);
    setF(blank);
    onClose();
  }

  return (
    <Dialog open={open} onClose={onClose} labelledBy="aj-title-h">
      <h2 id="aj-title-h" className="text-lg font-semibold">Add a job</h2>
      <p className="mt-1 text-[13px] leading-5 text-muted">With a recruiter&apos;s email, ApplyPilot can send your approved letter from your own mailbox. With only a link, you submit it yourself.</p>
      <form noValidate onSubmit={submit} className="mt-4 flex flex-col gap-3.5">
        <Field label="Job title" {...bind("title")} maxLength={160} />
        <Field label="Company" {...bind("company")} maxLength={120} />
        <Field label="Location (optional)" {...bind("location")} maxLength={160} />
        <Field label="Recruiter's email" type="email" autoCapitalize="none" {...bind("recipient")} maxLength={254} />
        <Field label="Link to the posting" type="url" placeholder="https://" {...bind("url")} maxLength={2000} />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="aj-description" className="text-[13px] font-medium">Job description</label>
          <textarea
            id="aj-description"
            rows={5}
            maxLength={20000}
            value={f.description}
            onChange={(e) => setF({ ...f, description: e.target.value })}
            className="w-full rounded-[9px] border border-line-strong bg-surface px-3 py-2 text-sm outline-none focus:border-accent"
          />
          <span className="text-xs text-muted">Paste the full text: it&apos;s used for your fit score and letter.</span>
        </div>
        <div className="mt-1 flex justify-end gap-2.5">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" icon="plus" disabled={busy}>{busy ? "Adding…" : "Add job"}</Button>
        </div>
      </form>
    </Dialog>
  );
}
