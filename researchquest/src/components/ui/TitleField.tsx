import type { ComponentPropsWithoutRef } from "react";

import { cn } from "@/lib/utils";

type TitleFieldProps = Omit<ComponentPropsWithoutRef<"textarea">, "onChange" | "value"> & {
  value: string;
  onChange: (title: string) => void;
  /** Enter goes on to the text below, as a title has one line however far it wraps. */
  onEnter: () => void;
};

/** The title of a note while it is written: large, and as tall as the title is long, as far as that leaves room to write. */
export function TitleField({ value, onChange, onEnter, className, ...props }: TitleFieldProps) {
  return (
    <textarea
      rows={1}
      dir="auto"
      data-view-heading=""
      {...props}
      value={value}
      onChange={(event) => onChange(event.target.value.replace(/\s*\n\s*/g, " "))}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        onEnter();
      }}
      className={cn("field-sizing-content max-h-[min(4lh,30dvh)] min-w-0 resize-none bg-transparent font-serif text-record font-semibold text-text-primary wrap-break-word placeholder:text-text-tertiary focus-visible:-outline-offset-2", className)}
    />
  );
}
