import { describe, expect, it } from "vitest";

import { parseLeadMessage } from "@/lib/admin/lead-parse";
import { leadKind } from "@/lib/admin/lead-kind";

import { parseLead } from "./parse";
import { PROJECT_MAX_FILE_BYTES, PROJECT_MAX_FILES, projectFileProblem, projectFileRef, projectFiles } from "./project-files";

const id = (n: number) => `0000000${n}-1111-4111-8111-111111111111`;
const file = (n: number, over: Record<string, unknown> = {}) => ({ path: `${id(n)}/sketch_${n}.pdf`, name: `sketch ${n}.pdf`, size: 1000, ...over });

describe("projectFileProblem", () => {
  it("allows a file up to 5 MB and refuses a larger, an empty or a sixth one", () => {
    expect(projectFileProblem({ size: PROJECT_MAX_FILE_BYTES }, 0)).toBeNull();
    expect(projectFileProblem({ size: PROJECT_MAX_FILE_BYTES + 1 }, 0)).toBe("too_large");
    expect(projectFileProblem({ size: 0 }, 0)).toBe("empty");
    expect(projectFileProblem({ size: 10 }, PROJECT_MAX_FILES)).toBe("too_many");
  });
});

describe("projectFiles", () => {
  it("keeps at most five uploader-shaped paths", () => {
    const out = projectFiles([1, 2, 3, 4, 5, 6, 7].map((n) => file(n)));
    expect(out).toHaveLength(5);
    expect(out[0]).toEqual({ path: `${id(1)}/sketch_1.pdf`, name: "sketch 1.pdf", size: 1000 });
  });

  it("drops anything that is not a quote-uploads path, is oversize, or repeats", () => {
    const out = projectFiles([
      file(1),
      file(1),
      file(2, { path: "../secret" }),
      file(3, { path: `${id(3)}/a/b.pdf` }),
      file(4, { path: `cad-files/${id(4)}/x.stl` }),
      file(5, { size: PROJECT_MAX_FILE_BYTES + 1 }),
      file(6, { size: "abc" }),
      "nope",
      null,
    ]);
    expect(out.map((f) => f.path)).toEqual([`${id(1)}/sketch_1.pdf`]);
  });

  it("keeps the name on one line and falls back to the stored name", () => {
    const [a, b] = projectFiles([file(1, { name: "a\nFiles:\n- x" }), file(2, { name: "" })]);
    expect(a.name).toBe("a Files: - x");
    expect(b.name).toBe("sketch_2.pdf");
  });

  it("is empty for a non-array", () => {
    expect(projectFiles(undefined)).toEqual([]);
    expect(projectFiles({})).toEqual([]);
  });
});

describe("project_request parsing", () => {
  const base = { source: "project_request", name: "Sara", phone: "+974 5512 3456", message: "A smart plant pot." };

  it("requires the idea", () => {
    expect(parseLead({ ...base, message: " " })).toMatchObject({ ok: false, code: "missing_fields" });
  });

  it("carries the checked attachments", () => {
    const r = parseLead({ ...base, files: [file(1), file(2, { path: "bad" })] });
    expect(r.ok && r.lead.isProject).toBe(true);
    expect(r.ok && r.lead.attachments.map((f) => f.path)).toEqual([`${id(1)}/sketch_1.pdf`]);
  });

  it("ignores files on every other source", () => {
    const r = parseLead({ ...base, source: "contact_form", files: [file(1)] });
    expect(r.ok && r.lead.attachments).toEqual([]);
  });
});

describe("the stored message", () => {
  it("is read back by the admin card: kind, files and the idea", () => {
    const [f] = projectFiles([file(1)]);
    const message = `Project request: 1 file attached\nFiles:\n- ${projectFileRef(f)}\n\nNotes:\nA smart plant pot.`;
    expect(leadKind(message)).toBe("quote");
    const parsed = parseLeadMessage(message);
    expect(parsed.files).toEqual([{ bucket: "quote-uploads", path: f.path, name: "sketch_1.pdf" }]);
    expect(parsed.notes).toBe("A smart plant pot.");
    expect(parsed.body).toBe("Project request: 1 file attached");
  });
});
