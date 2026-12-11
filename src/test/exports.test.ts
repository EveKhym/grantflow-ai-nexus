import { describe, expect, it } from "vitest";
import { crc32, makeZip, readZip, safeZipName } from "@/lib/zip";
import { documentXml, makeDocx } from "@/lib/docx";
import {
  answerLength, directTotal, indirectLine, limitState, packageDocBlocks, packageMarkdown, placeholdersIn, questionProgress, userQuestionId,
  type Question,
} from "@/lib/application";

const dec = new TextDecoder();

describe("zip", () => {
  it("crc32 matches the standard check value", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });
  it("round-trips entries, de-duplicates names and blocks traversal", () => {
    const z = makeZip([{ name: "a.txt", data: "hello" }, { name: "../../etc/a.txt", data: "x" }, { name: "dir/b.bin", data: new Uint8Array([0, 1, 2]) },
      { name: "a.txt", data: "again" }]);
    const files = readZip(z);
    expect(files.map((f) => f.name)).toEqual(["a.txt", "etc/a.txt", "dir/b.bin", "a (2).txt"]);
    expect(dec.decode(files[0].data)).toBe("hello");
    expect([...files[2].data]).toEqual([0, 1, 2]);
  });
  it("sanitizes names", () => {
    expect(safeZipName('..\\x/<bad>:"name?.pdf')).toBe("x/_bad___name_.pdf");
    expect(safeZipName("..")).toBe("file");
  });
});

describe("docx", () => {
  it("is a valid package with escaped text", () => {
    const files = readZip(makeDocx([{ type: "heading", text: "A & B <c>" }, { type: "paragraph", text: "line1\nline2\u0001" },
      { type: "table", header: ["H1", "H2"], rows: [["x"]] }], "T"));
    expect(files.map((f) => f.name)).toContain("[Content_Types].xml");
    const doc = dec.decode(files.find((f) => f.name === "word/document.xml")!.data);
    expect(doc).toContain("A &amp; B &lt;c&gt;");
    expect(doc).toContain("<w:br/>");
    expect(doc).not.toContain("\u0001");
    expect(doc.match(/<w:tc>/g)?.length).toBe(4);   // header row + padded data row
    expect(() => new DOMParser().parseFromString(doc, "application/xml").documentElement.nodeName).not.toThrow();
    expect(new DOMParser().parseFromString(doc, "application/xml").getElementsByTagName("parsererror").length).toBe(0);
  });
  it("ignores unsafe colours", () => {
    expect(documentXml([{ type: "paragraph", text: "x", color: '"/><evil' }])).not.toContain("evil");
  });
});

describe("questions", () => {
  const qs: Question[] = [
    { id: "q:1", question: "Describe the need.", limit: { type: "words", value: 10 }, answer: "We serve [MISSING: clients served] people in King County.", status: "draft", origin: "solicitation" },
    { id: "q:2", question: "Who leads?", answer: "one two three four five six seven eight nine ten eleven", limit: { type: "words", value: 10 }, status: "draft", origin: "user" },
    { id: "q:3", question: "Budget?", status: "final", answer: "Done.", origin: "user" },
  ];
  it("counts and flags limits like the database", () => {
    expect(answerLength(" a  b\nc ", "words")).toBe(3);
    expect(answerLength("ab c", "characters")).toBe(4);
    expect(limitState(qs[0].answer, qs[0].limit)).toBe("ok");
    expect(limitState(qs[1].answer, qs[1].limit)).toBe("over");
    expect(limitState("x", null)).toBeNull();
    expect(placeholdersIn(qs[0].answer)).toEqual(["clients served"]);
    expect(questionProgress(qs)).toEqual({ total: 3, final: 1, over: 1, missing: 1 });
    expect(userQuestionId("Who leads?", [])).toMatch(/^q:[A-Za-z0-9_.-]{1,60}$/);
  });
  it("adds indirect costs on direct costs only", () => {
    const b = { lines: [{ category: "personnel" as const, description: "PM", amount: 10000 }, { category: "indirect" as const, description: "old", amount: 999 }] };
    expect(directTotal(b)).toBe(10000);
    expect(indirectLine(b, 10)?.amount).toBe(1000);
    expect(indirectLine(b, 0)).toBeNull();
    expect(indirectLine(b, 150)).toBeNull();
  });
  it("puts questions into the Word and Markdown packages, marked draft until approved", () => {
    const input = { name: "Grant", kind: "grant", draft: { statement_of_need: "Need." }, requirements: [], budget: {}, plan: {}, questions: qs };
    const md = packageMarkdown(input);
    expect(md).toContain("## Application questions");
    expect(md).toContain("### 2. Who leads?");
    expect(md).toContain("this answer: 11 words");
    const blocks = packageDocBlocks(input);
    expect(blocks.some((b) => b.type === "paragraph" && b.text.startsWith("DRAFT"))).toBe(true);
    expect(blocks.filter((b) => b.type === "heading" && b.level === 3)).toHaveLength(3);
    expect(packageDocBlocks({ ...input, approvedAt: "2026-12-01T00:00:00Z" }).some((b) => b.type === "paragraph" && b.text.startsWith("DRAFT"))).toBe(false);
  });
});
