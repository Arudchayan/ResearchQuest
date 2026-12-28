import * as React from "react";

import { usingKeyboard } from "@/lib/recordFocus";
import { Button, type ButtonProps } from "./button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./tooltip";

export interface IconButtonProps extends Omit<ButtonProps, "size" | "aria-label" | "title"> {
  /** Names the button and is its tooltip. */
  label: string;
}

/**
 * An icon without words. Only for close, search, back and more; everything
 * else is a Button with text.
 */
export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ label, variant = "ghost", type = "button", ...props }, ref) => (
    <TooltipProvider delayDuration={400}>
      <Tooltip>
        <TooltipTrigger
          asChild
          // A click that hands focus back here should not pop the name up again.
          onFocus={(event) => { if (!usingKeyboard()) event.preventDefault(); }}
        >
          <Button ref={ref} type={type} variant={variant} size="icon" aria-label={label} {...props} />
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  ),
);
IconButton.displayName = "IconButton";
