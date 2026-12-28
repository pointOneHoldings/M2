const DAY_MS = 24 * 60 * 60 * 1000;

/** The date this many weekdays from now. Holidays aren't counted, so call it an estimate. */
export function addWeekdays(from: Date, days: number) {
  const date = new Date(from);
  for (let left = days; left > 0;) {
    date.setTime(date.getTime() + DAY_MS);
    if (date.getUTCDay() !== 0 && date.getUTCDay() !== 6) left--;
  }
  return date;
}
