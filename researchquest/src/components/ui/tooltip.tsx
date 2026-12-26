import * as React from "react"
import * as TooltipPrimitive from "@radix-ui/react-tooltip"

import { cn } from "../../lib/utils"

// package.json pins this package's dismissable layer to its own copy. Sharing
// the dialogs' copy would put an open tooltip on top of their layer stack, so
// Escape would close only the tooltip and a dialog would need a second press.
const TooltipProvider = TooltipPrimitive.Provider

const Tooltip = TooltipPrimitive.Root

const TooltipTrigger = TooltipPrimitive.Trigger

const TooltipContent = React.forwardRef<
  React.ElementRef<typeof TooltipPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Content>
>(({ className, sideOffset = 4, ...props }, ref) => (
  <TooltipPrimitive.Content
    ref={ref}
    sideOffset={sideOffset}
    // Unmount on close so an exiting tooltip cannot consume Escape from a dialog.
    className={cn(
      "z-tooltip overflow-hidden rounded-control bg-text-primary px-2 py-1 text-caption text-bg-base animate-fade-in data-[state=closed]:animate-none",
      className
    )}
    {...props}
  />
))
TooltipContent.displayName = TooltipPrimitive.Content.displayName

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider }
