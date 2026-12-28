import { siteConfig } from "@/lib/site";

const calendarDay = new Intl.DateTimeFormat("en-CA", { timeZone: siteConfig.timeZone });

/**
 * Counts Monday to Friday, from the day after `from`. Holidays aren't skipped.
 * Returns 17:00 UTC, which is the same calendar day everywhere we ship.
 */
export function addBusinessDays(from: Date, days: number): Date {
  const day = new Date(`${calendarDay.format(from)}T17:00:00Z`);
  for (let left = days; left > 0; ) {
    day.setUTCDate(day.getUTCDate() + 1);
    if (day.getUTCDay() % 6 !== 0) left--;
  }
  return day;
}
