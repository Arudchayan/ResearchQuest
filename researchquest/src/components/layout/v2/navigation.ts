import {
  BarChart3,
  BookOpen,
  CheckSquare,
  FileText,
  Hash,
  Inbox,
  LayoutDashboard,
  Lightbulb,
  Target,
} from "lucide-react";

export const planItems = [
  { id: "dashboard", label: "Today", icon: LayoutDashboard },
  { id: "tasks", label: "Tasks", icon: CheckSquare },
  { id: "focus", label: "Focus Studio", icon: Target },
] as const;

export const libraryItems = [
  { id: "notes", label: "Notes", icon: FileText },
  { id: "papers", label: "Papers", icon: BookOpen },
  { id: "ideas", label: "Ideas", icon: Lightbulb },
  { id: "topics", label: "Topics", icon: Hash },
  { id: "feeds", label: "Feeds", icon: Inbox },
  { id: "insights", label: "Insights", icon: BarChart3 },
] as const;
