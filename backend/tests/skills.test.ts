import { describe, expect, it } from "vitest";
import { norm, scorePosting } from "../src/shared/skills.js";

const score = (text: string, skills: string[]) => scorePosting({ title: "Developer", company: "Acme", text, requirements: [] }, "Fits", skills);

describe("6: different spellings of a skill match", () => {
  it.each([
    ["React.js", "React"], ["ReactJS", "React"], ["React", "React.js"], ["NodeJS", "Node.js"], ["Node", "Node.js"], ["Express", "Express.js"],
    ["Express.js", "Node.js, Express, MongoDB"], ["Postgres", "PostgreSQL"], ["Next.js", "NextJS"], ["Tailwind", "Tailwind CSS"], [".NET", "ASP and .NET"], ["K8s", "Kubernetes"],
  ])("%s on the resume matches %s in a job", (skill, posting) => {
    const r = score(`We use ${posting}.`, [skill]);
    expect(r.matched).toEqual([skill]);
    expect(r.gaps.filter((g) => norm(g) === norm(skill))).toEqual([]);
  });
  it("doesn't read ordinary English as a skill", () => {
    const r = score("Please express interest. Net salary is paid monthly by American Express.", ["Express", ".NET"]);
    expect(r.matched).toEqual([]);
    expect(r.score).toBeUndefined();
  });
});
