/**
 * Notifications via react-toastify. Every store action calls `notify` with a title, an optional
 * body and a tone; the tone maps to a toastify type so colours and icons stay consistent.
 */
import { toast, type TypeOptions } from "react-toastify";

export interface ToastMsg {
  title: string;
  body?: string;
  tone?: "ok" | "info" | "warn" | "bad";
}

const typeFor: Record<NonNullable<ToastMsg["tone"]>, TypeOptions> = {
  ok: "success",
  info: "info",
  warn: "warning",
  bad: "error",
};

function ToastBody({ title, body }: { title: string; body?: string }) {
  return (
    <div className="min-w-0 text-sm leading-5">
      <strong className="block font-semibold text-fg">{title}</strong>
      {body && <span className="text-muted">{body}</span>}
    </div>
  );
}

export function notify({ title, body, tone = "ok" }: ToastMsg) {
  toast(<ToastBody title={title} body={body} />, { type: typeFor[tone] });
}
