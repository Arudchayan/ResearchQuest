import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  // The clear border is the edge of a filled button in forced colours, which drop its fill.
  "control-size inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-control border border-transparent px-3 text-small font-semibold disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        /** The one primary action of a view or dialog. */
        default: "bg-primary-500 text-bg-base hover:bg-primary-600",
        /** The main action of an open record, which stands beside the view's own. */
        main: "border-primary-500 text-primary-500 hover:bg-primary-50",
        destructive: "bg-destructive text-bg-base hover:bg-destructive-hover",
        outline:
          "border-border-moderate bg-bg-surface text-text-primary hover:border-border-strong hover:bg-bg-elevated",
        secondary: "bg-bg-elevated text-text-primary hover:bg-border-subtle",
        ghost: "text-text-secondary hover:bg-bg-elevated hover:text-text-primary",
        link: "border-0 px-0 text-primary-500 underline underline-offset-4 hover:text-primary-600",
      },
      size: {
        default: "",
        sm: "px-2",
        lg: "min-h-10 px-4 text-body",
        icon: "control-square px-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    )
  }
)
Button.displayName = "Button"

export { Button }
