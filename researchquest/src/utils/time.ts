const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const UTC_MIDNIGHT_REGEX = /^(\d{4}-\d{2}-\d{2})T00:00:00(?:\.0+)?(?:Z|\+00(?::?00)?)$/;

/**
 * `tasks.due_date` is TIMESTAMPTZ but the app writes calendar days, which the
 * database returns as UTC midnight. That value means the day, not the instant:
 * read as an instant it is the previous day anywhere west of UTC.
 */
const calendarDay = (value: string) => value.replace(UTC_MIDNIGHT_REGEX, "$1");

/**
 * Canonical "today" key (`YYYY-MM-DD`) — the single date authority (item 42).
 *
 * Every "is it still today / fetch today's rows" decision in the app must
 * derive from this function: daily missions, `daily_logs` lookups, and
 * dashboard day math.
 *
 * Local-vs-UTC decision: LOCAL calendar day (device timezone), consistent
 * with `parseDateInput`'s local handling of date-only strings and the
 * `daily_logs.date` DATE-column semantics (a calendar day, not an instant).
 * This deliberately differs from `new Date().toISOString().split("T")[0]`
 * (UTC day), which would roll missions/XP over at the wrong local hour for
 * users away from UTC around midnight.
 *
 * STREAK AUTHORITY (server parity): this local day is the single authority
 * for streak math on BOTH sides. The client passes it as `p_local_day` to
 * the `award_xp` RPC, which validates it (+-1 day around the server UTC date
 * to cover all timezones + clock skew, UTC fallback otherwise) and uses it
 * for streak transitions, `daily_logs` upserts, and daily-cap windows. The
 * legacy client fallback path in `awardXP` uses the same key. Never let the
 * server default to UTC-day streaks while the UI shows local days.
 */
export function todayKey(now: Date = new Date()): string {
  const year = String(now.getFullYear()).padStart(4, "0");
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export const parseDateInput = (
  value: string | undefined | null,
): Date | null => {
  if (!value) {
    return null;
  }
  const dateString = calendarDay(value);

  if (DATE_ONLY_REGEX.test(dateString)) {
    const [year, month, day] = dateString.split("-").map(Number);
    if (year === 0) {
      return null;
    }
    // An ISO timestamp without an offset uses local time and keeps years 0001–0099 literal.
    const local = new Date(`${dateString}T00:00:00`);
    if (
      local.getFullYear() !== year ||
      local.getMonth() !== month - 1 ||
      local.getDate() !== day
    ) {
      return null;
    }
    return local;
  }

  // Native parsing also accepts loose calendar dates such as "2027-2-3".
  if (/^\s*\d+-\d+-\d+\s*$/.test(dateString)) return null;

  const parsed = new Date(dateString);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

/** A stored date as the `YYYY-MM-DD` a date input needs, or "" without one. */
export const dateInputValue = (value: string | undefined | null): string => {
  const parsed = parseDateInput(value);
  return parsed ? todayKey(parsed) : "";
};

export const formatTimeUntil = (dateString: string) => {
  const due = parseDateInput(dateString);
  if (!due) {
    return "unknown";
  }

  const now = new Date();
  const diffMs = due.getTime() - now.getTime();

  if (diffMs <= 0) {
    return "due now";
  }

  const diffMinutes = Math.floor(diffMs / (1000 * 60));
  if (diffMinutes < 60) {
    return `${diffMinutes}m`;
  }

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return `${diffHours}h`;
  }

  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d`;
};

export const formatDateLabel = (dateString: string) => {
  const due = parseDateInput(dateString);
  if (!due) {
    return "N/A";
  }

  return due.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
};

const DATE_ONLY_DUE_FORMAT: Intl.DateTimeFormatOptions = {
  month: "short",
  day: "numeric",
};

/** Date-only dues render as a calendar day, never a UTC-midnight clock time. */
export function formatDueDate(dateString: string): string {
  const due = parseDateInput(dateString);
  if (!due) {
    return "N/A";
  }

  return due.toLocaleDateString(undefined, DATE_ONLY_DUE_FORMAT);
}

export function formatDueCaption(
  dateString: string | undefined | null,
): string {
  if (!dateString) {
    return "No due date";
  }
  const formatted = formatDueDate(dateString);
  if (formatted === "N/A") {
    return "No due date";
  }
  return `Due ${formatted}`;
}

/** Overdue only after the local calendar day has passed — due today is not overdue. */
export function isOverdue(
  dueDate: string | undefined | null,
  now: Date = new Date(),
): boolean {
  const parsed = parseDateInput(dueDate);
  if (!parsed) return false;
  return todayKey(parsed) < todayKey(now);
}
