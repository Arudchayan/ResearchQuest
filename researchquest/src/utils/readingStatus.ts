import type { ReadingStatus } from "../types/database";

const TEXT: Record<ReadingStatus, string> = { "To Read": "To read", Reading: "Reading", Read: "Read" };

export const READING_STATUSES = Object.keys(TEXT) as ReadingStatus[];

/** The reading status as the interface says it. */
export const readingStatusText = (status: ReadingStatus) => TEXT[status];
