import * as React from "react"
import { ChevronDown } from "lucide-react"

import { cn } from "@/lib/utils"

/* 16px text below 768px: iOS zooms the page into any smaller field. */
const field =
  "rounded-control border border-border-moderate bg-bg-surface text-small text-text-primary hover:border-border-strong focus-visible:outline-offset-0 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive max-md:text-reading"

const Input = React.forwardRef<HTMLInputElement, React.ComponentPropsWithoutRef<"input">>(
  ({ className, ...props }, ref) => (
    <input ref={ref} className={cn(field, "control-size w-full px-3 py-1", className)} {...props} />
  )
)
Input.displayName = "Input"

const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentPropsWithoutRef<"textarea">>(
  ({ className, ...props }, ref) => (
    <textarea ref={ref} className={cn(field, "w-full px-3 py-2", className)} {...props} />
  )
)
Textarea.displayName = "Textarea"

/** The platform's own select, so it works with every keyboard and phone. `className` sizes the box. */
const Select = React.forwardRef<HTMLSelectElement, React.ComponentPropsWithoutRef<"select">>(
  ({ className, ...props }, ref) => (
    <span className={cn("relative inline-flex min-w-0", className)}>
      <select ref={ref} className={cn(field, "control-size w-full cursor-pointer appearance-none truncate py-1 pl-3 pr-8")} {...props} />
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-text-secondary" />
    </span>
  )
)
Select.displayName = "Select"

/** A checkbox whose whole label is the target. Pass `aria-label` instead of children when the row names it. */
const Checkbox = React.forwardRef<HTMLInputElement, React.ComponentPropsWithoutRef<"input">>(
  ({ className, children, ...props }, ref) => (
    <label className={cn(children ? "control-size gap-2 text-small" : "control-square justify-center", "inline-flex cursor-pointer items-center", className)}>
      <input ref={ref} type="checkbox" className="relative z-1 size-4 shrink-0 cursor-pointer accent-primary-500 disabled:cursor-not-allowed" {...props} />
      {children}
    </label>
  )
)
Checkbox.displayName = "Checkbox"

export { Checkbox, Input, Select, Textarea }
