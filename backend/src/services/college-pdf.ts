import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import QRCode from "qrcode";
import type { Config } from "../config/index.js";
import type { DocumentRequest } from "../storage/store.js";
import { departmentName, type DocumentTypeSpec } from "./catalog.js";
import { encodable, fit, wrap } from "./ai.js";

const NAVY = rgb(0.06, 0.09, 0.16);
const TEAL = rgb(0.05, 0.58, 0.53);
const SLATE = rgb(0.39, 0.45, 0.55);
const LIGHT = rgb(0.95, 0.97, 0.98);
const RULE = rgb(0.85, 0.88, 0.91);

export const INSTITUTION = "Indian Institute of Information Technology, Lucknow";

export interface CollegeDocumentInput {
  spec: DocumentTypeSpec;
  request: Pick<
    DocumentRequest,
    "studentName" | "rollNumber" | "programme" | "batch" | "purpose" | "studentEmail"
  >;
  fields: Record<string, string>;
  issueDate: string;
  validUntil: number;
  certificateId: string;
}

export function verifyUrl(config: Pick<Config, "APP_ORIGIN">, certificateId: string) {
  return `${config.APP_ORIGIN}/?id=${certificateId}`;
}

function formatDate(date: Date) {
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Fixed wording per document type: the department supplies facts, not prose. */
function body(input: CollegeDocumentInput) {
  const { spec, request: r, fields: f } = input;
  const who = `${r.studentName} (Roll No. ${r.rollNumber}), ${r.programme}, batch ${r.batch}`;
  switch (spec.code) {
    case "BONAFIDE":
      return `This is to certify that ${who}, is a bona fide student of this institute, currently studying in semester ${f.currentSemester} of the academic year ${f.academicYear}. This certificate is issued at the request of the student for the purpose stated below.`;
    case "FEE_RECEIPT":
      return `This is to certify that the institute has received a payment of INR ${f.amount} from ${who}, towards ${f.feeHead} for semester ${f.semester}. The payment was made on ${f.paymentDate} with reference ${f.paymentReference}.`;
    case "SEMESTER_RESULT":
      return `This is to certify that ${who}, appeared in the end-semester examinations of semester ${f.semester} and has obtained the result stated below.`;
    case "NO_DUES":
      return `This is to certify that ${who}, has no outstanding dues with the departments listed below. Each department records its clearance on the blockchain; the document is valid only after every listed department has approved it.`;
    default:
      return `This document is issued to ${who}.`;
  }
}

function details(input: CollegeDocumentInput): [string, string][] {
  const { spec, request: r, fields: f } = input;
  const rows: [string, string][] = [
    ["Student", r.studentName],
    ["Roll number", r.rollNumber],
    ["Programme / batch", `${r.programme} / ${r.batch}`],
  ];
  for (const field of spec.fields)
    if (f[field.name]) rows.push([field.label, f[field.name]!]);
  if (spec.code !== "SEMESTER_RESULT") rows.push(["Purpose", r.purpose]);
  return rows;
}

/** Draws the QR code as merged horizontal runs of dark modules. */
function drawQr(page: PDFPage, text: string, x: number, y: number, size: number) {
  const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
  const n = qr.modules.size;
  const quiet = 2;
  const cell = size / (n + quiet * 2);
  page.drawRectangle({ x, y, width: size, height: size, color: rgb(1, 1, 1) });
  for (let row = 0; row < n; row++) {
    let col = 0;
    while (col < n) {
      if (!qr.modules.get(row, col)) {
        col++;
        continue;
      }
      const start = col;
      while (col < n && qr.modules.get(row, col)) col++;
      page.drawRectangle({
        x: x + (quiet + start) * cell,
        y: y + size - (quiet + row + 1) * cell,
        width: (col - start) * cell,
        height: cell,
        color: NAVY,
      });
    }
  }
}

function text(page: PDFPage, font: PDFFont, value: string, x: number, y: number, size: number, color = NAVY) {
  page.drawText(encodable(font, value), { x, y, size, font, color });
}

/**
 * Renders a college document (A4 portrait). Output is deterministic for the same input, so the
 * SHA-256 anchored on-chain can always be reproduced from the stored request data.
 */
export async function renderCollegeDocument(
  config: Pick<Config, "APP_ORIGIN">,
  input: CollegeDocumentInput,
): Promise<Uint8Array> {
  const { spec, issueDate, validUntil, certificateId } = input;
  const doc = await PDFDocument.create();
  const date = new Date(issueDate + "T00:00:00Z");
  doc.setTitle(`${spec.name} - ${input.request.studentName}`);
  doc.setAuthor(`${INSTITUTION} - ${departmentName(spec.department)}`);
  doc.setSubject(spec.name);
  doc.setCreator("CertiVerify college documents");
  doc.setProducer("CertiVerify");
  doc.setCreationDate(date);
  doc.setModificationDate(date);

  const page = doc.addPage([595, 842]);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);
  const { width, height } = page.getSize();
  const left = 56,
    right = width - 56,
    contentWidth = right - left;

  // Letterhead
  page.drawRectangle({ x: 0, y: height - 108, width, height: 108, color: NAVY });
  page.drawRectangle({ x: 0, y: height - 112, width, height: 4, color: TEAL });
  text(page, bold, INSTITUTION.toUpperCase(), left, height - 52, fit(bold, INSTITUTION.toUpperCase(), 15, contentWidth), rgb(1, 1, 1));
  text(page, regular, departmentName(spec.department), left, height - 74, 12, rgb(0.6, 0.9, 0.86));
  text(page, italic, "Digitally issued and verifiable on the blockchain", left, height - 92, 9, rgb(0.75, 0.8, 0.86));

  // Reference and date
  const year = issueDate.slice(0, 4);
  const reference = `IIITL/${spec.department}/${year}/${certificateId.slice(2, 10).toUpperCase()}`;
  text(page, regular, `Ref: ${reference}`, left, height - 145, 10, SLATE);
  const dated = `Date: ${formatDate(date)}`;
  text(page, regular, dated, right - regular.widthOfTextAtSize(dated, 10), height - 145, 10, SLATE);

  // Title
  const title = spec.name.toUpperCase();
  const titleSize = 20;
  text(page, bold, title, (width - bold.widthOfTextAtSize(title, titleSize)) / 2, height - 192, titleSize);
  page.drawRectangle({ x: width / 2 - 40, y: height - 204, width: 80, height: 2.5, color: TEAL });

  // Body
  let y = height - 240;
  for (const line of wrap(regular, body(input), 11.5, contentWidth)) {
    text(page, regular, line, left, y, 11.5);
    y -= 17;
  }

  // Details table
  y -= 12;
  const rows = details(input);
  const rowHeight = 22;
  page.drawRectangle({ x: left, y: y - rows.length * rowHeight + 6, width: contentWidth, height: rows.length * rowHeight, color: LIGHT });
  for (const [label, value] of rows) {
    text(page, bold, label, left + 12, y - 9, 10, SLATE);
    const shown = wrap(regular, value, 10.5, contentWidth - 180)[0] ?? "";
    text(page, regular, shown, left + 170, y - 9, 10.5);
    y -= rowHeight;
    page.drawLine({ start: { x: left, y: y + 6 }, end: { x: right, y: y + 6 }, thickness: 0.5, color: RULE });
  }

  // Validity
  y -= 18;
  const validity = validUntil
    ? `Valid until ${formatDate(new Date(validUntil * 1000))}. After this date verification reports it as expired.`
    : "This document does not expire unless it is revoked by the issuing department.";
  for (const line of wrap(italic, validity, 10, contentWidth)) {
    text(page, italic, line, left, y, 10, SLATE);
    y -= 14;
  }

  // Co-signing departments
  if (spec.coSigners.length) {
    y -= 10;
    text(page, bold, "Clearance required from", left, y, 11);
    y -= 18;
    for (const code of spec.coSigners) {
      page.drawRectangle({ x: left, y: y - 3, width: 9, height: 9, borderColor: TEAL, borderWidth: 1 });
      text(page, regular, `${departmentName(code)} - approval recorded on-chain`, left + 16, y - 2, 10.5);
      y -= 17;
    }
  }

  // Signature + QR block
  const qrSize = 112;
  const qrY = 92;
  drawQr(page, verifyUrl(config, certificateId), right - qrSize, qrY, qrSize);
  text(page, regular, "Scan to verify", right - qrSize + 26, qrY - 12, 8.5, SLATE);

  text(page, bold, `Issued by: ${departmentName(spec.department)}`, left, qrY + 78, 11);
  text(page, regular, INSTITUTION, left, qrY + 62, 9.5, SLATE);
  for (const [i, line] of wrap(
    regular,
    "This document carries no handwritten signature. The issuing department signed its SHA-256 fingerprint with its authorised wallet on the CertiVerify blockchain registry.",
    8.5,
    contentWidth - qrSize - 30,
  ).entries())
    text(page, regular, line, left, qrY + 40 - i * 11, 8.5, SLATE);

  // Footer
  page.drawLine({ start: { x: left, y: 66 }, end: { x: right, y: 66 }, thickness: 0.5, color: RULE });
  text(page, regular, `Certificate ID: ${certificateId}`, left, 52, 7.5, SLATE);
  text(page, regular, `Verify: ${verifyUrl(config, "<certificate ID>")}`, left, 40, 7.5, SLATE);
  return doc.save({ useObjectStreams: false });
}
