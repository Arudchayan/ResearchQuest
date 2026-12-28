import { useRef } from "react";
import { X } from "lucide-react";

import { IconButton } from "../../ui/IconButton";
import { Input } from "../../ui/input";

/** A lookup field that can be emptied in one press. Pair it with a Label. */
export function ClearableInput({ id, value, onChange, placeholder }: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className="relative min-w-0 flex-1">
      <Input ref={ref} id={id} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className="truncate pr-11" />
      {value && (
        <IconButton
          label="Clear"
          onClick={() => {
            onChange("");
            ref.current?.focus();
          }}
          className="absolute right-0 top-1/2 -translate-y-1/2"
        >
          <X aria-hidden="true" />
        </IconButton>
      )}
    </div>
  );
}
