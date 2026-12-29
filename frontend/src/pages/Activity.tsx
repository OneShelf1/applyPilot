
import { useState } from "react";
import { Icon } from "@/components/icons";
import { PageBody, Topbar } from "@/components/shell";
import { Badge, Button, Card, CompanyMark, EmptyState, Select, StatusBadge } from "@/components/ui";
import { dayLabel, handedBack, logKind } from "@/lib/format";
import { isToday } from "@/lib/gate";
import { useStore } from "@/lib/store";


const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export default function Activity() {
  const { log, apps, jobById, toast } = useStore();
  const [method, setMethod] = useState("All methods");
  const shown = log.filter((l) => method === "All methods" || (method === "Email" ? l.method === "email" : l.method === "form"));
  const groups = [
    { label: "Today", items: shown.filter((l) => isToday(l.at)) },
    { label: "Earlier", items: shown.filter((l) => !isToday(l.at)) },
  ].filter((g) => g.items.length);
  const sent = log.filter((l) => l.kind === "sent");
  const emailed = sent.filter((l) => l.receipt.startsWith("Message ID"));

  const exportCsv = () => {
    const rows = [["time", "result", "method", "company", "role", "detail", "approval", "receipt"]];
    for (const l of log) {
      const app = apps.find((a) => a.id === l.appId);
      const job = app && jobById(app.jobId);
      rows.push([new Date(l.at).toISOString(), { sent: l.receipt === "Applied by you" ? "applied by you" : "sent", blocked: "handed to you", failed: "failed", cap: "queued" }[logKind(l)], l.method, job?.company ?? "", job?.title ?? "", l.detail, l.approval, l.receipt]);
    }
    const url = URL.createObjectURL(new Blob([rows.map((r) => r.map(csvCell).join(",")).join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `applypilot-activity-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast({ title: "Log exported", body: `${log.length} entries saved as CSV.`, tone: "ok" });
  };

  return (
    <>
      <Topbar title="Activity log" crumb="Every send, who approved it, and how it went" />
      <PageBody>
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(200px,1fr))]">
          <Card className="p-[18px]"><div className="text-[13px] text-muted">Sent or applied</div><div className="mt-1.5 text-[28px] font-semibold">{sent.length}</div></Card>
          <Card className="p-[18px]">
            <div className="text-[13px] text-muted">Approved by you</div>
            <div className="mt-1.5 flex items-center gap-2 text-[28px] font-semibold">{sent.length} of {sent.length}<span className="text-ok"><Icon name="usercheck" size={22} /></span></div>
          </Card>
          <Card className="p-[18px]"><div className="text-[13px] text-muted">Emailed from your mailbox</div><div className="mt-1.5 text-[28px] font-semibold">{emailed.length}</div></Card>
          <Card className="p-[18px]"><div className="text-[13px] text-muted">Handed back to you</div><div className="mt-1.5 text-[28px] font-semibold">{handedBack(log, apps)}</div></Card>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="w-48"><Select id="a-m" label="Method" options={["All methods", "Email", "Form"]} value={method} onChange={setMethod} /></div>
          <div className="ml-auto">
            <Button variant="secondary" icon="download" disabled={!log.length} onClick={exportCsv}>Export log (CSV)</Button>
          </div>
        </div>

        {groups.length === 0 && <EmptyState icon="clock" title="Nothing sent yet" body="Every application you approve shows up here with how it went, when, and its receipt." />}

        {groups.map((g) => (
          <section key={g.label} aria-label={g.label}>
            <h2 className="mb-3.5 text-[15px] font-semibold">{g.label}</h2>
            <ol>
              {g.items.map((l, i) => {
                const app = apps.find((a) => a.id === l.appId);
                const job = app && jobById(app.jobId);
                return (
                  <li key={l.id} className="relative flex items-start">
                    {i < g.items.length - 1 && <span aria-hidden className="absolute bottom-[-14px] left-[70px] top-[26px] w-0.5 bg-line" />}
                    <time dateTime={l.at} className="w-[58px] shrink-0 pt-1 text-right text-xs font-medium tabular-nums text-muted">
                      {new Date(l.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                      {g.label === "Earlier" && <span className="block font-normal">{dayLabel(l.at)}</span>}
                    </time>
                    <span aria-hidden className={`mx-[18px] ml-1.5 mt-[7px] size-3 shrink-0 rounded-full shadow-[0_0_0_4px_var(--bg)] ${{ failed: "bg-bad", blocked: "bg-warn", sent: "bg-ok", cap: "bg-ok" }[logKind(l)]}`} />
                    <Card className="mb-3.5 flex-1 p-[18px]">
                      <div className="flex flex-wrap items-start gap-5">
                        <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            {logKind(l) === "failed" ? <Badge tone="bad" icon="alert">Not sent</Badge> : <StatusBadge status={l.kind === "blocked" ? "manual" : "sent"} />}
                            <Badge icon={l.method === "email" ? "mail" : "form"}>{l.method === "email" ? "Email" : "Form (you submit)"}</Badge>
                          </div>
                          {job && (
                            <div className="flex items-center gap-2.5">
                              <CompanyMark name={job.company} size={28} />
                              <div><span className="text-[15px] font-semibold">{job.title}</span><span className="text-muted"> · {job.company}</span></div>
                            </div>
                          )}
                          <div className="text-[13px] leading-5">{l.detail}</div>
                          <div className="flex items-center gap-1.5 text-[13px] text-muted"><Icon name="usercheck" size={15} />{l.approval}</div>
                        </div>
                        <div className="flex flex-col items-end gap-2 text-right">
                          <span className="max-w-[260px] break-all font-mono text-xs text-muted">{l.receipt}</span>
                        </div>
                      </div>
                    </Card>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </PageBody>
    </>
  );
}
