import * as React from "react";

import { cn } from "@/lib/utils";
import { Label } from "./label";

export interface FieldProps {
  label: string;
  /** What to enter, when the label and an example are not enough. */
  hint?: React.ReactNode;
  /** What is wrong and how to fix it. Marks the control invalid and is read out. */
  error?: React.ReactNode;
  className?: string | undefined;
  /** One Input, Textarea or Select. */
  children: React.ReactElement<React.AriaAttributes & { id?: string }>;
}

/** A labelled control with its hint or error, wired together for assistive technology. */
export function Field({ label, hint, error, className, children }: FieldProps) {
  const generated = React.useId();
  const id = children.props.id ?? generated;
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <Label htmlFor={id}>{label}</Label>
      {React.cloneElement(children, {
        id,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": error || hint ? `${id}-note` : undefined,
      })}
      {error ? (
        <p id={`${id}-note`} role="alert" className="text-small text-destructive">{error}</p>
      ) : (
        hint && <p id={`${id}-note`} className="text-caption text-text-secondary">{hint}</p>
      )}
    </div>
  );
}
