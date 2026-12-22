export interface NoteTemplate {
  readonly label: string;
  readonly title: string;
  readonly body: string;
}

const template = (label: string, title: string, sections: readonly string[]): NoteTemplate => ({
  label,
  title,
  body: `# ${title}\n\n${sections.map((section) => `## ${section}\n\n`).join("")}`,
});

/** Starting text only: the user edits it and confirms before a note exists. */
export const NOTE_TEMPLATES: readonly NoteTemplate[] = [
  template("Lab", "Lab notebook entry", ["Objective", "Materials and setup", "Procedure", "Observations", "Results", "Next steps"]),
  template("Meeting", "Research meeting", ["Attendees", "Agenda", "Discussion", "Decisions", "Action items"]),
  template("Synthesis", "Literature synthesis", ["Question", "Sources", "Key findings", "Disagreements and gaps", "My position"]),
];
