// The AI drafting pipeline with the AI mocked: what the server does with the model's answer.
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/lib/ai.js", () => ({
  aiReady: () => true,
  writeLetter: vi.fn(async () => ({
    greeting: "Dear Acme hiring team,",
    paragraphs: [
      { sentences: [{ text: "I'm applying for the Frontend Engineer role.", kind: "posting", ref: "" }] },
      {
        sentences: [
          { text: "I rebuilt our editor in React, cutting load time by 38%.", kind: "resume", ref: "r2" },
          { text: "I led a team of 40 engineers.", kind: "resume", ref: "R2" },
          { text: "I also hold a PhD.", kind: "resume", ref: "R99" },
          { text: "I love your mission.", kind: "none", ref: "" },
          { text: "Thank you for reading.", kind: "none", ref: "" },
        ],
      },
    ],
    signoff: "Thank you for your time,\nMaya",
  })),
  factCheck: vi.fn(async (items: { id: string; text: string }[]) =>
    new Map(items.map((i) => [i.id, /love your mission/.test(i.text) ? { supported: false, note: "Not in the posting." } : i.text.includes("40 engineers") ? { supported: false, note: "The line doesn't mention leading 40 engineers." } : { supported: true, note: "" }])),
  ),
}));

const { buildDraft } = await import("../src/services/drafting.js");
const { factCheck } = await import("../src/lib/ai.js");

const profile = {
  name: "Maya", headline: "", email: "", phone: "", location: "", link: "", skills: [],
  experience: [{ id: "e1", title: "Engineer", company: "Fieldnote", location: "", dates: "2022–now", lines: [{ ref: "R2", text: "Rebuilt the editor in React; cut load time by 38%." }] }],
  education: [],
};
const job = { _id: {} as never, title: "Frontend Engineer", company: "Acme", about: "We build tools.", requirements: [{ text: "React" }] };

describe("AI drafts are checked before anyone can send them", () => {
  it("keeps proven sentences, and flags unknown lines, failed fact-checks and untraced claims", async () => {
    const d = await buildDraft(job, profile, "claude");
    expect(d.writer).toBe("claude");
    const s = d.fields.paragraphs.flatMap((p) => p.sentences);
    expect(s.map((x) => x.id)).toEqual(["s1", "s2", "s3", "s4", "s5", "s6"]);
    expect(s[0].cite).toEqual({ kind: "posting" });
    expect(s[1].cite).toMatchObject({ kind: "resume", ref: "R2" }); // ref matched case-insensitively
    expect(s[2].cite).toMatchObject({ kind: "none", note: expect.stringMatching(/40 engineers/) }); // fact-check said no
    expect(s[3].cite).toMatchObject({ kind: "none", note: expect.stringMatching(/R99.*isn't on your resume/) });
    expect(s[4].cite.kind).toBe("none");
    expect(s[5].cite).toEqual({ kind: "posting" }); // no claim in it, so the checker clears it

    // The fact-checker saw each sourced sentence next to the exact text it cites.
    const items = vi.mocked(factCheck).mock.calls[0][0];
    expect(items.map((i) => i.id)).toEqual(["s1", "s2", "s3", "s5", "s6"]);
    expect(items[1].source).toContain("cut load time by 38%");
  });

  it("uses resume lines as written when the user turned AI off", async () => {
    const d = await buildDraft(job, profile, "off");
    expect(d.writer).toBe("resume");
    expect(d.notice).toMatch(/AI is off/);
  });

  it("refuses to draft without resume lines", async () => {
    await expect(buildDraft(job, { ...profile, experience: [] }, "claude")).rejects.toThrow(/Add your experience/);
  });
});
