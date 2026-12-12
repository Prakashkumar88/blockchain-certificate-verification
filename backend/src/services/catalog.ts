import { decodeBytes32String, encodeBytes32String } from "ethers";

// College-specific catalog. Codes are written on-chain as bytes32 short strings
// (e.g. "EXAM_CELL"), so a verifier can read them without trusting this server.

export const DEPARTMENTS = {
  EXAM_CELL: "Examination Cell",
  ACCOUNTS: "Accounts (Fee Section)",
  ACADEMIC: "Academic Section",
  LIBRARY: "Central Library",
  HOSTEL: "Hostel Office",
} as const;
export type DepartmentCode = keyof typeof DEPARTMENTS;
export const DEPARTMENT_CODES = Object.keys(DEPARTMENTS) as DepartmentCode[];

export interface FieldSpec {
  name: string;
  label: string;
  /** Who fills it: the student when requesting, or the department when preparing the document. */
  by: "student" | "department";
  required: boolean;
  max: number;
  placeholder?: string;
}

export interface DocumentTypeSpec {
  code: DocumentTypeCode;
  name: string;
  description: string;
  department: DepartmentCode;
  /** Days the document stays valid after its issue date; 0 = never expires. */
  validityDays: number;
  /** Departments that must also approve on-chain before the document is valid. */
  coSigners: DepartmentCode[];
  /** Issued in bulk by the department rather than requested by students. */
  batch: boolean;
  fields: FieldSpec[];
}

export const DOCUMENT_TYPES = {
  BONAFIDE: {
    code: "BONAFIDE",
    name: "Bonafide Certificate",
    description: "Confirms that you are a bona fide student of the institute (bank loans, scholarships, passports, internships).",
    department: "EXAM_CELL",
    validityDays: 180,
    coSigners: [],
    batch: false,
    fields: [
      { name: "academicYear", label: "Academic year", by: "department", required: true, max: 20, placeholder: "2026-27" },
      { name: "currentSemester", label: "Current semester", by: "department", required: true, max: 10, placeholder: "7" },
    ],
  },
  FEE_RECEIPT: {
    code: "FEE_RECEIPT",
    name: "Fee Receipt (Attested)",
    description: "An attested receipt for fees you have paid, for reimbursement, education loans or scholarships.",
    department: "ACCOUNTS",
    validityDays: 0,
    coSigners: [],
    batch: false,
    fields: [
      { name: "semester", label: "Semester", by: "student", required: true, max: 10, placeholder: "7" },
      { name: "paymentReference", label: "Payment reference / UTR", by: "student", required: true, max: 60 },
      { name: "paymentDate", label: "Payment date", by: "student", required: true, max: 10, placeholder: "YYYY-MM-DD" },
      { name: "amount", label: "Amount received (INR)", by: "department", required: true, max: 20, placeholder: "95000" },
      { name: "feeHead", label: "Fee head", by: "department", required: true, max: 60, placeholder: "Tuition + Hostel" },
    ],
  },
  SEMESTER_RESULT: {
    code: "SEMESTER_RESULT",
    name: "Semester Result",
    description: "Official semester grade sheet published by the Examination Cell.",
    department: "EXAM_CELL",
    validityDays: 0,
    coSigners: [],
    batch: true,
    fields: [
      { name: "semester", label: "Semester", by: "student", required: true, max: 10, placeholder: "6" },
      { name: "sgpa", label: "SGPA", by: "department", required: true, max: 6, placeholder: "8.72" },
      { name: "cgpa", label: "CGPA", by: "department", required: true, max: 6, placeholder: "8.45" },
      { name: "result", label: "Result", by: "department", required: true, max: 20, placeholder: "PASS" },
    ],
  },
  NO_DUES: {
    code: "NO_DUES",
    name: "No Dues Certificate",
    description: "Confirms no pending dues with the Library, Hostel and Accounts. Each department signs on-chain.",
    department: "ACADEMIC",
    validityDays: 90,
    coSigners: ["LIBRARY", "HOSTEL", "ACCOUNTS"],
    batch: false,
    fields: [],
  },
} as const satisfies Record<string, Omit<DocumentTypeSpec, "code"> & { code: string }>;
export type DocumentTypeCode = keyof typeof DOCUMENT_TYPES;
export const DOCUMENT_TYPE_CODES = Object.keys(DOCUMENT_TYPES) as DocumentTypeCode[];

export function documentType(code: string): DocumentTypeSpec | undefined {
  return (DOCUMENT_TYPES as Record<string, DocumentTypeSpec>)[code];
}

export const toBytes32 = (code: string) => encodeBytes32String(code).toLowerCase();

/** Decodes an on-chain bytes32 code; unreadable values are shown as raw hex. */
export function fromBytes32(value: string) {
  try {
    return decodeBytes32String(value);
  } catch {
    return value;
  }
}

export function departmentName(code: string) {
  return (DEPARTMENTS as Record<string, string>)[code] ?? code;
}

export function documentTypeName(code: string) {
  return documentType(code)?.name ?? code;
}

/** Public catalog for the frontend. */
export function catalog() {
  return {
    departments: DEPARTMENT_CODES.map((code) => ({ code, name: DEPARTMENTS[code] })),
    documentTypes: DOCUMENT_TYPE_CODES.map((code) => DOCUMENT_TYPES[code]),
  };
}
