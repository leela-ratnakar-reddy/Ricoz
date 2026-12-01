/**
 * Pure TypeScript Zero-Dependency PDF 1.4 Generator
 * Produces valid downloadable PDF documents for KRAFTYN Contracts and Invoices.
 */

function escapePdfString(input: string): string {
  return input
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function wrapLine(text: string, maxChars = 84): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    if ((current + " " + w).trim().length > maxChars) {
      if (current) lines.push(current.trim());
      current = w;
    } else {
      current = (current + " " + w).trim();
    }
  }
  if (current) lines.push(current.trim());
  return lines.length > 0 ? lines : [""];
}

export function generateSimplePdfBuffer(title: string, rawLines: string[]): Buffer {
  const formattedLines: string[] = [];
  formattedLines.push("KRAFTYN MARKETPLACE — OFFICIAL RECORD");
  formattedLines.push(title.toUpperCase());
  formattedLines.push("--------------------------------------------------------------------------------");
  for (const line of rawLines) {
    if (!line.trim()) {
      formattedLines.push("");
    } else {
      formattedLines.push(...wrapLine(line, 84));
    }
  }

  // Paginate at ~48 lines per page (Letter 612 x 792)
  const pages: string[][] = [];
  for (let i = 0; i < formattedLines.length; i += 48) {
    pages.push(formattedLines.slice(i, i + 48));
  }
  if (pages.length === 0) pages.push([title]);

  const objects: string[] = [];
  // Obj 1: Catalog
  objects.push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
  // Placeholder for Obj 2: Pages
  objects.push("");
  // Obj 3: Font
  objects.push(`3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`);

  const pageObjIds: number[] = [];
  let nextObjId = 4;

  for (const pageLines of pages) {
    const contentObjId = nextObjId++;
    const pageObjId = nextObjId++;
    pageObjIds.push(pageObjId);

    let stream = "BT\n/F1 10 Tf\n48 745 Td\n14 TL\n";
    pageLines.forEach((ln, idx) => {
      const safe = escapePdfString(ln);
      if (idx === 0) {
        stream += `(${safe}) Tj\n`;
      } else {
        stream += `T* (${safe}) Tj\n`;
      }
    });
    stream += "ET\n";

    objects.push(
      `${contentObjId} 0 obj\n<< /Length ${Buffer.byteLength(stream, "utf8")} >>\nstream\n${stream}endstream\nendobj\n`
    );
    objects.push(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`
    );
  }

  objects[1] = `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageObjIds.length} >>\nendobj\n`;

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, "utf8");
}
