import * as React from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, ChevronRight, MoreHorizontal } from "lucide-react";

import { useMediaQuery } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { IconButton } from "./IconButton";

const TriggerContext = React.createContext<React.RefObject<HTMLButtonElement | null>>({ current: null });

const surface =
  "z-tooltip max-h-(--radix-dropdown-menu-content-available-height) min-w-[min(12rem,calc(100vw-1rem))] max-w-[min(22rem,calc(100vw-1rem))] overflow-y-auto rounded-surface border border-border-subtle bg-bg-surface p-1 shadow-md animate-fade-in";
const item =
  "control-size relative flex w-full cursor-pointer select-none items-center gap-2 rounded-control px-3 py-1 text-small text-text-primary outline-none data-disabled:cursor-not-allowed data-disabled:opacity-50 data-highlighted:bg-primary-50 forced-colors:data-highlighted:bg-[Highlight] forced-colors:data-highlighted:text-[HighlightText] forced-colors:forced-color-adjust-none [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-text-secondary";

export interface MenuProps {
  /** The element that opens the menu. It must take a ref and spread its props. */
  trigger: React.ReactElement;
  children: React.ReactNode;
  align?: "start" | "center" | "end" | undefined;
  side?: "top" | "right" | "bottom" | "left" | undefined;
  /** Names the menu when the trigger's own text does not. */
  label?: string | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
  className?: string | undefined;
}

export function Menu({ trigger, children, align = "end", side, label, onOpenChange, className }: MenuProps) {
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  return (
    // Not modal: the page stays readable and one click both closes the menu and does its own job.
    <DropdownMenu.Root modal={false} onOpenChange={onOpenChange}>
      <DropdownMenu.Trigger ref={triggerRef} asChild>
        {trigger}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align={align}
          side={side}
          sideOffset={4}
          collisionPadding={8}
          aria-label={label}
          className={cn(surface, className)}
          onCloseAutoFocus={(event) => {
            // The chosen item may have opened a dialog or moved focus itself.
            const active = document.activeElement;
            if (active && active !== document.body && active !== triggerRef.current) event.preventDefault();
          }}
        >
          <TriggerContext.Provider value={triggerRef}>{children}</TriggerContext.Provider>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** Everything a view can do besides its one primary action. */
export function MoreMenu({ children, label = "More", ...props }: Omit<MenuProps, "trigger">) {
  return (
    <Menu trigger={<Button type="button" variant="ghost">{label}</Button>} {...props}>
      {children}
    </Menu>
  );
}

const hint = (keys?: string) => keys && <kbd aria-hidden="true" className="font-sans text-caption text-text-tertiary">{keys}</kbd>;

export interface MenuItemProps {
  children: React.ReactNode;
  onSelect: () => void;
  icon?: React.ReactNode;
  /** Shown on the right, for example "?" */
  shortcut?: string | undefined;
  disabled?: boolean | undefined;
  destructive?: boolean | undefined;
}

export function MenuItem({ children, onSelect, icon, shortcut, disabled, destructive }: MenuItemProps) {
  const trigger = React.useContext(TriggerContext);
  return (
    <DropdownMenu.Item
      disabled={disabled}
      className={cn(item, destructive && "text-destructive [&_svg]:text-destructive")}
      onSelect={() => {
        // Whatever this opens returns focus to where it was: make that the trigger, not this vanishing item.
        trigger.current?.focus({ preventScroll: true });
        onSelect();
      }}
    >
      {icon}
      <span className="min-w-0 flex-1">{children}</span>
      {hint(shortcut)}
    </DropdownMenu.Item>
  );
}

/** A link in a menu, so it can also be opened in a new tab. */
export function MenuLink({ children, href, icon, external }: { children: React.ReactNode; href: string; icon?: React.ReactNode; external?: boolean }) {
  return (
    <DropdownMenu.Item asChild className={item}>
      <a href={href} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
        {icon}
        <span className="min-w-0 flex-1">{children}</span>
      </a>
    </DropdownMenu.Item>
  );
}

const check = (
  <DropdownMenu.ItemIndicator className="absolute left-3">
    <Check aria-hidden="true" />
  </DropdownMenu.ItemIndicator>
);

/** One choice out of several. Choosing keeps the menu open unless `closeOnSelect`. */
export function MenuRadioGroup<T extends string>({ label, value, onChange, options, closeOnSelect }: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly { value: T; label: React.ReactNode }[];
  closeOnSelect?: boolean | undefined;
}) {
  return (
    <DropdownMenu.RadioGroup aria-label={label} value={value} onValueChange={(next) => onChange(next as T)}>
      {options.map((option) => (
        <DropdownMenu.RadioItem
          key={option.value}
          value={option.value}
          onSelect={(event) => { if (!closeOnSelect) event.preventDefault(); }}
          className={cn(item, "pl-9")}
        >
          {check}
          {option.label}
        </DropdownMenu.RadioItem>
      ))}
    </DropdownMenu.RadioGroup>
  );
}

export function MenuCheckbox({ children, checked, onChange, shortcut }: { children: React.ReactNode; checked: boolean; onChange: (checked: boolean) => void; shortcut?: string }) {
  return (
    <DropdownMenu.CheckboxItem checked={checked} onCheckedChange={onChange} className={cn(item, "pl-9")}>
      {check}
      <span className="min-w-0 flex-1">{children}</span>
      {hint(shortcut)}
    </DropdownMenu.CheckboxItem>
  );
}

/** A second level. One is enough: never nest further. */
export function MenuSub({ label, icon, children }: { label: string; icon?: React.ReactNode; children: React.ReactNode }) {
  // A phone has no room beside the first level, so there the second opens in place:
  // laid over the first, it closes as soon as a mouse leaves what opened it.
  const beside = useMediaQuery("(min-width: 768px)");
  const [open, setOpen] = React.useState(false);
  if (!beside) return (
    <>
      <DropdownMenu.Item
        className={item}
        aria-expanded={open}
        onSelect={(event) => {
          event.preventDefault();
          setOpen(!open);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowRight" || event.key === "ArrowLeft") setOpen(event.key === "ArrowRight");
        }}
      >
        {icon}
        <span className="flex-1">{label}</span>
        <ChevronRight aria-hidden="true" className={open ? "rotate-90" : undefined} />
      </DropdownMenu.Item>
      {open && <DropdownMenu.Group aria-label={label} className="pl-4">{children}</DropdownMenu.Group>}
    </>
  );
  return (
    <DropdownMenu.Sub>
      <DropdownMenu.SubTrigger className={cn(item, "data-[state=open]:bg-primary-50")}>
        {icon}
        <span className="flex-1">{label}</span>
        <ChevronRight aria-hidden="true" />
      </DropdownMenu.SubTrigger>
      <DropdownMenu.Portal>
        <DropdownMenu.SubContent collisionPadding={8} className={surface}>{children}</DropdownMenu.SubContent>
      </DropdownMenu.Portal>
    </DropdownMenu.Sub>
  );
}

export function MenuLabel({ children }: { children: React.ReactNode }) {
  return <DropdownMenu.Label className="px-3 py-1.5 text-caption text-text-secondary">{children}</DropdownMenu.Label>;
}

export function MenuSeparator() {
  return <DropdownMenu.Separator className="my-1 h-px bg-border-subtle" />;
}

/** The "…" at the end of a row. `record` is the row's title, so twenty of them do not sound the same. */
export const RecordMenu = React.forwardRef<HTMLButtonElement, { record: string; children: React.ReactNode; tabIndex?: number }>(
  ({ record, children, tabIndex }, ref) => (
    <Menu
      trigger={
        <IconButton ref={ref} label={`More actions: ${record}`} tabIndex={tabIndex}>
          <MoreHorizontal aria-hidden="true" />
        </IconButton>
      }
    >
      {children}
    </Menu>
  ),
);
RecordMenu.displayName = "RecordMenu";
