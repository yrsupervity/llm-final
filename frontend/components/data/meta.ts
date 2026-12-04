import {
  Award,
  CalendarCheck,
  FileBadge,
  FileCode,
  FileJson,
  FileSpreadsheet,
  FileText,
  FileType2,
  Globe,
  Library,
  RotateCcw,
  Ticket,
  TicketPlus,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import type { ChipTone } from "../ui";

/** Words that read better spelled out than split from a file name ("it" only as the first word: it_security_policy). */
const WORDS: Record<string, string> = { id: "ID", hr: "HR", faq: "FAQ", gpa: "GPA", sgpa: "SGPA", cgpa: "CGPA", antiragging: "anti-ragging" };

/** "docs/attendance_policy.txt" → "Attendance policy"; "add_drop_courses.txt" → "Add/drop courses" */
export function prettyName(file: string) {
  const base = file.split("/").pop() ?? file;
  const stem = base
    .replace(/\.[^.]+$/, "")
    .replace(/(^|[_\-\s])add[_-]drop(?=$|[_\-\s])/i, "$1add/drop")
    .replace(/[_-]+/g, " ")
    .trim()
    .split(/\s+/)
    .map((w, i) => (i === 0 && w.toLowerCase() === "it" ? "IT" : (WORDS[w.toLowerCase()] ?? w)))
    .join(" ");
  return stem ? stem.charAt(0).toUpperCase() + stem.slice(1) : base;
}

export const extOf = (file: string) => file.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";

const FILE_KIND: Record<string, { icon: LucideIcon; tone: ChipTone; label: string }> = {
  txt: { icon: FileText, tone: "blue", label: "Text" },
  md: { icon: FileCode, tone: "violet", label: "Markdown" },
  pdf: { icon: FileType2, tone: "pink", label: "PDF" },
  docx: { icon: FileText, tone: "teal", label: "Word" },
  html: { icon: Globe, tone: "orange", label: "HTML" },
  htm: { icon: Globe, tone: "orange", label: "HTML" },
  json: { icon: FileJson, tone: "slate", label: "JSON" },
  csv: { icon: FileSpreadsheet, tone: "green", label: "CSV" },
};

export function fileKind(file: string) {
  const ext = extOf(file);
  return FILE_KIND[ext] ?? { icon: FileText, tone: "slate" as ChipTone, label: ext ? ext.toUpperCase() : "File" };
}

/** Policy areas, matched from the file name. Order matters: "supplementary_exams" is an exam document
 *  before it is anything else. Anything unmatched is "Other". */
const DOC_TOPICS: { label: string; re: RegExp }[] = [
  { label: "Exams", re: /exam|hall_|supplementary/i },
  { label: "Results & grading", re: /result|grad(e|ing)|revaluation|marks/i },
  { label: "Attendance & courses", re: /attendance|add_drop|course|elective|timetable/i },
  { label: "Student services", re: /certificate|bonafide|transcript|id_card|scholarship|support|fee/i },
  { label: "Campus life", re: /hostel|library|campus|wi-?fi|canteen|transport|sports/i },
  { label: "Conduct & welfare", re: /integrity|grievance|ragging|conduct|discipline|harass/i },
];
export const OTHER_TOPIC = "Other";

export function docTopic(file: string) {
  const name = file.split("/").pop() ?? file;
  return DOC_TOPICS.find((t) => t.re.test(name))?.label ?? OTHER_TOPIC;
}

export type ToolMeta = { title: string; desc: string; data: string; write?: boolean; icon: LucideIcon; tone: ChipTone };

/** The tools Atlas declares to Gemini (assistant.py TOOL_DECLS) and the record set each one uses in
 *  tools_stub.py. Descriptions paraphrase the declarations. Names not listed here still show, with a
 *  generic icon, so a different stub file never breaks the page. */
export const ATLAS_TOOLS: Record<string, ToolMeta> = {
  check_attendance: {
    title: "Attendance",
    desc: "Course-wise and overall attendance of one student.",
    data: "Attendance records",
    icon: CalendarCheck,
    tone: "teal",
  },
  check_result_status: {
    title: "Result status",
    desc: "Whether a semester result is declared, with grades and SGPA.",
    data: "Result records",
    icon: Award,
    tone: "orange",
  },
  check_revaluation_status: {
    title: "Revaluation status",
    desc: "Status and outcome of a revaluation request (REV-…).",
    data: "Revaluation requests",
    icon: RotateCcw,
    tone: "orange",
  },
  check_library_dues: {
    title: "Library dues",
    desc: "Outstanding library dues in INR and what they are for.",
    data: "Library dues ledger",
    icon: Library,
    tone: "pink",
  },
  get_ticket_status: {
    title: "Ticket status",
    desc: "Status of a support ticket (TKT-…).",
    data: "Support tickets",
    icon: Ticket,
    tone: "violet",
  },
  request_certificate: {
    title: "Request certificate",
    desc: "Creates a bonafide or transcript request. Called only when the student asks for one.",
    data: "Certificate requests",
    write: true,
    icon: FileBadge,
    tone: "green",
  },
  raise_ticket: {
    title: "Raise ticket",
    desc: "Logs a support ticket with the Academic Office. Called only when the student asks.",
    data: "Support tickets",
    write: true,
    icon: TicketPlus,
    tone: "violet",
  },
};

const ORDER = Object.keys(ATLAS_TOOLS);

export function toolMeta(name: string): ToolMeta {
  return ATLAS_TOOLS[name] ?? { title: name.replace(/_/g, " "), desc: "Declared by the assistant.", data: "tools_stub.py", icon: Wrench, tone: "slate" };
}

/** Look-ups first, then write actions, then anything unknown, keeping the declared order. */
export function sortTools(names: string[]) {
  const rank = (n: string) => {
    const i = ORDER.indexOf(n);
    return i < 0 ? 1000 : (ATLAS_TOOLS[n].write ? 100 : 0) + i;
  };
  return [...names].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/** Friendly name for a pandas dtype, with the raw dtype kept for the tooltip. */
export function dtypeLabel(dtype: string) {
  const d = dtype.toLowerCase();
  if (d.startsWith("int") || d.startsWith("uint")) return "integer";
  if (d.startsWith("float")) return "decimal";
  if (d.startsWith("bool")) return "boolean";
  if (d.startsWith("datetime")) return "date";
  if (d === "object" || d === "string" || d.startsWith("str")) return "text";
  if (d === "category") return "category";
  return dtype;
}
