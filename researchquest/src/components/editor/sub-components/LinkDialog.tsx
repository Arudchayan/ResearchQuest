import type React from "react";

import { Button } from "../../ui/button";
import { Dialog, DialogActions, DialogContent } from "../../ui/Dialog";
import { Field } from "../../ui/Field";
import { Input } from "../../ui/input";
import { NoteLinkPicker } from "./NoteLinkPicker";

interface LinkDialogProps {
  noteId: string;
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  linkText: string;
  setLinkText: (text: string) => void;
  linkUrl: string;
  setLinkUrl: (url: string) => void;
  error: string | null;
  inputRef: React.RefObject<HTMLInputElement | null>;
}

export function LinkDialog({ noteId, isOpen, onClose, onSubmit, linkText, setLinkText, linkUrl, setLinkUrl, error, inputRef }: LinkDialogProps) {
  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        title="Insert link"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          inputRef.current?.focus();
        }}
      >
        <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
          <Field label="Link text">
            <Input value={linkText} onChange={(event) => setLinkText(event.target.value)} />
          </Field>
          <NoteLinkPicker
            excludeId={noteId}
            url={linkUrl}
            onPick={(url, title) => {
              setLinkUrl(url);
              if (!linkText.trim()) setLinkText(title);
            }}
          />
          <Field label="URL" error={error}>
            <Input ref={inputRef} type="url" value={linkUrl} onChange={(event) => setLinkUrl(event.target.value)} required />
          </Field>
          <DialogActions>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit">Insert link</Button>
          </DialogActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}
