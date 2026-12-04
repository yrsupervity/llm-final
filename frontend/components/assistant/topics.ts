import { Award, BarChart3, Building2, CalendarCheck, FileBadge, FileText, GraduationCap, Search, Sparkles, Ticket, type LucideIcon } from "lucide-react";
import type { ChipTone } from "../ui";

export type Topic = { label: string; icon: LucideIcon; tone: ChipTone };

/** Short titles and icons for the quick-action tiles, matched from the sample question's words.
 *  Order matters: "hall ticket" is an exam question, so exams are tested before tickets. */
const TOPICS: (Topic & { re: RegExp })[] = [
  { re: /appear|eligib|hall ticket|\bexams?\b/i, label: "Exam eligibility", icon: GraduationCap, tone: "blue" },
  { re: /\bticket\b|TKT-/i, label: "Ticket status", icon: Ticket, tone: "violet" },
  { re: /transcript|certificate|bonafide|\bfees?\b|cost|pay/i, label: "Certificates & fees", icon: FileBadge, tone: "green" },
  { re: /result|declared|grade|revaluation|marks/i, label: "Results", icon: Award, tone: "orange" },
  { re: /attendance|\bmiss\b|classes|absent/i, label: "Attendance", icon: CalendarCheck, tone: "teal" },
  { re: /hostel|wi-?fi|library|campus|canteen|id card/i, label: "Campus life", icon: Building2, tone: "pink" },
];

const FALLBACK: { icon: LucideIcon; tone: ChipTone }[] = [
  { icon: Sparkles, tone: "blue" },
  { icon: Search, tone: "violet" },
  { icon: BarChart3, tone: "green" },
  { icon: FileText, tone: "orange" },
];

export function topicFor(question: string, index: number): Topic {
  const hit = TOPICS.find((t) => t.re.test(question));
  if (hit) return hit;
  const words = question.replace(/[?.!]/g, "").split(/\s+/).slice(0, 4).join(" ");
  return { label: words, ...FALLBACK[index % FALLBACK.length] };
}
