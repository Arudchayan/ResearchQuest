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
  { id: "focus", label: "Focus", icon: Target },
] as const;

export const libraryItems = [
  { id: "papers", label: "Papers", icon: BookOpen },
  { id: "notes", label: "Notes", icon: FileText },
  { id: "ideas", label: "Ideas", icon: Lightbulb },
  { id: "topics", label: "Topics", icon: Hash },
  { id: "feeds", label: "Feeds", icon: Inbox },
] as const;

/** Reached from the account menu and the command palette. */
export const insightsItem = { id: "insights", label: "Insights", icon: BarChart3 } as const;
