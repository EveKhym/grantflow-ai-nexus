// Text from an uploaded or fetched solicitation document. The file type is decided by its bytes (magic numbers), not by
// its name or declared type. Only PDF, DOCX, HTML and plain text are read; nothing in a file is executed (pdf.js runs
// with eval disabled; DOCX is read as XML from the ZIP with a size cap against ZIP bombs; macros are never touched).
import { extractText as pdfText, getDocumentProxy } from "npm:unpdf@1.4.0";
import { strFromU8, unzipSync } from "npm:fflate@0.8.2";
import { decodeEntities } from "../discovery/util.ts";
import { htmlToLines } from "./extract.ts";

export type DocKind = "pdf" | "docx" | "html" | "text" | "unsupported";
export const MAX_TEXT = 400_000;

export function sniff(bytes: Uint8Array): DocKind {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  if (head.startsWith("%PDF-")) return "pdf";
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    return "docx"; // a ZIP; documentText() accepts it only if it contains word/document.xml
  }
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) return "unsupported";           // legacy .doc/.xls (OLE): not read
  if (bytes.subarray(0, 1024).some((b) => b === 0)) return "unsupported";      // other binary
  return /<\s*(html|body|head|div|p|table|!doctype)\b/i.test(head) ? "html" : "text";
}

export class DocumentRefused extends Error {}

/** Refuses a document with too little readable text to describe an opportunity (empty file, image-only page, cover sheet). */
export function requireReadable(text: string): string {
  if (text.replace(/\s/g, "").length < 80) {
    throw new DocumentRefused("This file has almost no readable text (it may be empty, scanned or image-only). Paste the announcement text instead.");
  }
  return text;
}

export async function documentText(bytes: Uint8Array): Promise<{ kind: DocKind; text: string; pages?: number; htmlTitle?: string }> {
  const kind = sniff(bytes);
  if (kind === "pdf") {
    const pdf = await getDocumentProxy(new Uint8Array(bytes), { isEvalSupported: false, disableFontFace: true, useSystemFonts: false });
    const { totalPages, text } = await pdfText(pdf, { mergePages: false });
    const joined = (Array.isArray(text) ? text : [text]).join("\n\n");
    if (joined.replace(/\s/g, "").length < 40) {
      throw new DocumentRefused("This PDF has no readable text (it may be a scan). Paste the text instead, or upload a text-based PDF.");
    }
    return { kind, text: joined.slice(0, MAX_TEXT), pages: totalPages };
  }
  if (kind === "docx") {
    let files: Record<string, Uint8Array>;
    try {
      files = unzipSync(bytes, {
        filter: (f) => {
          if (f.name !== "word/document.xml") return false;
          if (f.originalSize > 25 * 1024 * 1024) throw new DocumentRefused("This document expands to an unusually large size and was not read.");
          return true;
        },
      });
    } catch (e) {
      if (e instanceof DocumentRefused) throw e;
      throw new DocumentRefused("This file is not a readable Word (.docx) document.");
    }
    const xml = files["word/document.xml"];
    if (!xml) throw new DocumentRefused("This file is not a Word (.docx) document.");
    const text = decodeEntities(strFromU8(xml)
      .replace(/<w:tab\/>/g, "\t").replace(/<w:br[^>]*\/>/g, "\n").replace(/<\/w:p>/g, "\n").replace(/<[^>]+>/g, ""))
      .replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
    return { kind, text: text.slice(0, MAX_TEXT) };
  }
  if (kind === "html") {
    const html = new TextDecoder("utf-8").decode(bytes);
    const htmlTitle = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
    const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1];
    const clean = (s?: string) => (s ? decodeEntities(s.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim() : undefined);
    return { kind, text: htmlToLines(html).slice(0, MAX_TEXT), htmlTitle: clean(h1) || clean(htmlTitle) };
  }
  if (kind === "text") return { kind, text: new TextDecoder("utf-8").decode(bytes).slice(0, MAX_TEXT) };
  throw new DocumentRefused("Only PDF, Word (.docx), web pages and text files can be read.");
}
