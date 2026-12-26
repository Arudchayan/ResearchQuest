import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import type { IdeaStage, ReadingStatus } from "@/types/database";

const TONES = {
  plain: "text-text-secondary",
  active: "font-semibold text-primary-500",
  success: "font-semibold text-success",
  warning: "font-semibold text-warning",
  destructive: "font-semibold text-destructive",
  mature: "font-semibold text-stage-mature",
} as const;

export type StatusTone = keyof typeof TONES;

/** A state said in words, coloured only when the state asks for attention. Not a pill. */
export function StatusLabel({ tone = "plain", detail, children, className }: {
  tone?: StatusTone;
  /** A fact beside the state, in plain weight: "p. 14". */
  detail?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={cn("whitespace-nowrap text-caption", className)}>
      <span className={TONES[tone]}>{children}</span>
      {detail && <span className="text-text-secondary"> {detail}</span>}
    </span>
  );
}

const READING = {
  "To Read": { text: "To read", tone: "plain" },
  Reading: { text: "Reading", tone: "active" },
  Read: { text: "Read", tone: "success" },
} satisfies Record<ReadingStatus, { text: string; tone: StatusTone }>;

/** The reading status as the interface says it. */
export const readingStatusText = (status: ReadingStatus) => READING[status].text;

export function ReadingStatusLabel({ status, detail }: { status: ReadingStatus; detail?: ReactNode }) {
  return <StatusLabel tone={READING[status].tone} detail={detail}>{READING[status].text}</StatusLabel>;
}

const STAGES = {
  Seed: "plain",
  Developing: "active",
  Supported: "success",
  Mature: "mature",
} satisfies Record<IdeaStage, StatusTone>;

/** An idea's stage, with four marks showing how far along it is. */
export function StageLabel({ stage }: { stage: IdeaStage }) {
  const reached = Object.keys(STAGES).indexOf(stage) + 1;
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap text-caption", TONES[STAGES[stage]])}>
      {stage}
      <span aria-hidden="true" className="inline-flex gap-0.5">
        {[1, 2, 3, 4].map((step) => (
          <span key={step} className={cn("size-1.5 rounded-full border border-current", step <= reached && "bg-current")} />
        ))}
      </span>
    </span>
  );
}
