import { useRef, useState, type ReactNode } from "react";

import { evidenceBySide, evidenceSummary, STANCE_LABEL, type Evidence } from "../../lib/ideaEvidence";
import { focusRecord } from "../../lib/recordFocus";
import type { Idea, IdeaEvidenceStance } from "../../types/database";
import { useRowFocus } from "../../hooks/useRowFocus";
import type { EvidenceRequest } from "../evidence/evidenceEntry";
import { useLinkedSources } from "../evidence/linkedSources";
import { missingSource, useSourceLookup } from "../evidence/sources";
import { useEvidenceActions } from "../evidence/useEvidenceActions";
import { Button } from "../ui/button";
import { MenuItem, MenuSeparator, RecordMenu } from "../ui/Menu";
import { Section } from "../ui/Section";
import { LongText } from "./LongText";

/** What the parts of a ledger need to show an entry and to act on it. */
interface Book {
  find: ReturnType<typeof useSourceLookup>;
  judge: (evidence: Evidence, stance: IdeaEvidenceStance | undefined) => void;
  edit: (evidence: Evidence) => void;
  remove: (evidence: Evidence) => void;
}

const SIDES = ["supports", "challenges"] as const;

/** "Liu 2024, p. 4" over the paper's title, or the title of a note. The link opens it. */
function Source({ evidence: { kind, id, locator }, find, linkIsMain }: { evidence: Evidence; find: Book["find"]; linkIsMain: boolean }) {
  const source = find({ kind, id });
  const paper = kind === "paper";
  return (
    <div className="min-w-0 flex-1">
      <p className="wrap-break-word">
        {source ? (
          <a href={source.href} {...(linkIsMain && { "data-row-main": "" })} className="font-semibold text-primary-500 underline-offset-2 hover:underline">
            {paper ? source.cite : source.title}
          </a>
        ) : missingSource({ kind, id })}
        {locator && <span className="text-text-secondary">, {locator}</span>}
      </p>
      {source && (paper
        ? <p className="line-clamp-2 wrap-break-word font-serif text-small text-text-secondary">{source.title}</p>
        : <p className="text-caption text-text-secondary">Your note</p>)}
    </div>
  );
}

function EntryMenu({ evidence, book, name }: { evidence: Evidence; book: Book; name: string }) {
  return (
    <RecordMenu record={name}>
      <MenuItem onSelect={() => book.edit(evidence)}>Edit evidence</MenuItem>
      {SIDES.filter((side) => side !== evidence.stance).map((side) => (
        <MenuItem key={side} onSelect={() => book.judge(evidence, side)}>Change to {STANCE_LABEL[side]}</MenuItem>
      ))}
      {evidence.stance && <MenuItem onSelect={() => book.judge(evidence, undefined)}>Change to {STANCE_LABEL.unjudged}</MenuItem>}
      <MenuSeparator />
      <MenuItem destructive onSelect={() => book.remove(evidence)}>Remove from this idea</MenuItem>
    </RecordMenu>
  );
}

/** Judging one source after another: the focus goes from the first button here to the first of the next. */
function Judge({ evidence, book, name }: { evidence: Evidence; book: Book; name: string }) {
  return (
    <div className="flex flex-wrap gap-2 @max-xl:order-last @max-xl:mt-2 @max-xl:w-full">
      {SIDES.map((side, index) => (
        <Button
          key={side}
          type="button"
          variant="outline"
          size="sm"
          aria-label={`${STANCE_LABEL[side]}: ${name}`}
          {...(index === 0 && { "data-row-main": "" })}
          onClick={() => book.judge(evidence, side)}
        >
          {STANCE_LABEL[side]}
        </Button>
      ))}
    </div>
  );
}

/** One source and what the user says about it: which, why, and the passage. */
function Entry({ evidence, book }: { evidence: Evidence; book: Book }) {
  const { id, kind, stance, rationale, quote } = evidence;
  const name = book.find({ kind, id })?.title ?? missingSource({ kind, id });
  return (
    <li data-row-key={id} className="border-b border-border-subtle py-3 first:pt-0 last:border-b-0 last:pb-0">
      <div className="flex items-start gap-x-2 @max-xl:flex-wrap">
        <Source evidence={evidence} find={book.find} linkIsMain={Boolean(stance)} />
        {!stance && <Judge evidence={evidence} book={book} name={name} />}
        <EntryMenu evidence={evidence} book={book} name={name} />
      </div>
      {rationale && <LongText what="reason" className="mt-1 whitespace-pre-wrap">{rationale}</LongText>}
      {quote && (
        <LongText what="quotation" className="mt-2 border-l-4 border-highlight pl-3">
          <blockquote className="whitespace-pre-wrap font-serif text-reading">{quote}</blockquote>
        </LongText>
      )}
      {stance && !rationale && !quote && (
        <Button type="button" variant="ghost" size="sm" aria-label={`Add reason: ${name}`} className="-ml-2" onClick={() => book.edit(evidence)}>Add reason</Button>
      )}
    </li>
  );
}

function Entries({ title, entries, book, className }: { title: string; entries: Evidence[]; book: Book; className?: string }) {
  return (
    <Section title={title} count={entries.length} className={className}>
      {entries.length > 0
        ? <ul aria-label={title}>{entries.map((evidence) => <Entry key={evidence.id} evidence={evidence} book={book} />)}</ul>
        : <p className="text-text-secondary">Nothing recorded yet.</p>}
    </Section>
  );
}

/**
 * The evidence of an idea as a ledger: what speaks for it beside what speaks
 * against it, then what has still to be judged. It counts, and never concludes.
 */
export function EvidenceLedger({ idea, ask }: { idea: Idea; ask: (request: EvidenceRequest) => void }) {
  const { supports, challenges, unjudged } = evidenceBySide(idea);
  const empty = supports.length + challenges.length + unjudged.length === 0;
  useLinkedSources([...supports, ...challenges, ...unjudged]);
  const find = useSourceLookup();
  const actions = useEvidenceActions();
  const [moved, setMoved] = useState("");
  const ledger = useRef<HTMLDivElement>(null);
  useRowFocus(ledger);

  /** The entry to go on to once this one has left "Not yet judged", or itself in its new place. */
  const after = ({ id, stance }: Evidence) => {
    const index = stance ? -1 : unjudged.findIndex((other) => other.id === id);
    return (index < 0 ? undefined : unjudged[index + 1] ?? unjudged[index - 1])?.id;
  };
  const nameOf = (evidence: Evidence) => find(evidence)?.title ?? missingSource(evidence);

  const book: Book = {
    find,
    edit: ({ kind, id }) => ask({ source: { kind, id }, ideaId: idea.id }),
    judge: (evidence, stance) => {
      const next = after(evidence) ?? evidence.id;
      void actions.judge(idea, evidence, stance).then((saved) => {
        if (!saved) return;
        setMoved(`${nameOf(evidence)}: ${STANCE_LABEL[stance ?? "unjudged"]}`);
        focusRecord(next);
      });
    },
    remove: (evidence) => {
      const side = { supports, challenges, unjudged }[evidence.stance ?? "unjudged"];
      const index = side.indexOf(evidence);
      const next = side[index + 1] ?? side[index - 1];
      void actions.remove(idea, evidence, evidence.id).then((removed) => { if (removed) focusRecord(next?.id ?? ""); });
    },
  };

  const add = (
    <Button type="button" variant="outline" size="sm" onClick={() => ask({ ideaId: idea.id })}>Add evidence</Button>
  );
  const sides: ReactNode = !empty && (
    <div className="mt-4 grid gap-y-6 @xl:grid-cols-2">
      <Entries title="For" entries={supports} book={book} className="mt-0 @xl:pr-6" />
      <Entries title="Against" entries={challenges} book={book} className="mt-0 @xl:border-l @xl:border-border-subtle @xl:pl-6" />
    </div>
  );
  return (
    <Section title="Evidence" action={add}>
      <div ref={ledger} className="@container">
        <p>{evidenceSummary(idea)}</p>
        {empty && <p className="mt-1 text-text-secondary">Add a paper or a note, and say whether it supports or challenges this idea, and why.</p>}
        {sides}
        {unjudged.length > 0 && <Entries title="Not yet judged" entries={unjudged} book={book} />}
        <p role="status" className="sr-only">{moved}</p>
      </div>
    </Section>
  );
}
