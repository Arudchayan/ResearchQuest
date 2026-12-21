import { useEffect, useState } from "react";
import { todayKey } from "../utils/time";

/** Current local calendar day, refreshed at local midnight and on tab return. */
export function useLocalDayKey(): string {
  const [day, setDay] = useState(() => todayKey());

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sync = () => setDay((current) => {
      const next = todayKey();
      return next === current ? current : next;
    });
    const schedule = () => {
      const now = new Date();
      const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(() => {
        sync();
        schedule();
      }, Math.max(1000, nextMidnight.getTime() - now.getTime() + 50));
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        sync();
        clearTimeout(timer);
        schedule();
      }
    };
    schedule();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return day;
}
