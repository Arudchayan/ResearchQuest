/**
 * Channel options for a subscription that recovers from gaps: report
 * SUBSCRIBED only once changes are streaming, otherwise a change could fall
 * between the recovery read and the first event.
 */
export const GAP_AWARE_CHANNEL = { config: { postgres_changes_options: { wait: true } } };

/**
 * Subscribe callback. Changes made while a channel was down are never
 * replayed, so call `refetch` once it is back.
 */
export function afterGap(refetch: () => void) {
  let missed = false;
  return (status: string) => {
    if (status !== "SUBSCRIBED") missed = true;
    else if (missed) {
      missed = false;
      refetch();
    }
  };
}
