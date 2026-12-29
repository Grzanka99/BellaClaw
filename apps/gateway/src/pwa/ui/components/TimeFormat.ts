import { strings } from "../../strings";

const DAY_MS = 86_400_000;

// time of day in the user's 12/24-hour setting, e.g. "14:01". time: epoch ms
export function formatTime(time: number): string {
  return new Date(time).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

// the local midnight of time's day
export function dayOf(time: number): Date {
  const date = new Date(time);

  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

// calendar days from today's midnight to day's, so a clock change does not shift it
function daysFrom(today: Date, day: Date): number {
  return Math.round((day.getTime() - today.getTime()) / DAY_MS);
}

// a date in the locale's medium style, e.g. "28 Nov 2026". time: epoch ms
export function formatDate(time: number): string {
  return new Date(time).toLocaleDateString(undefined, { dateStyle: "medium" });
}

// A coming moment: "today 20:00", "tomorrow 9:00", the weekday within a week ("Sat 20:00"), else the
// date and time. time: epoch ms
export function formatEndTime(time: number, now = Date.now()): string {
  const days = daysFrom(dayOf(now), dayOf(time));
  const clock = formatTime(time);

  if (days === 0) {
    return strings.time_today(clock);
  }

  if (days === 1) {
    return strings.time_tomorrow(clock);
  }

  let day = formatDate(time);

  if (days < 7) {
    day = new Date(time).toLocaleDateString(undefined, { weekday: "short" });
  }

  return strings.time_day(day, clock);
}

// A chat's day row: Today, Yesterday, else the date. day: epoch ms
export function formatDay(day: number, now = Date.now()): string {
  const days = daysFrom(dayOf(now), dayOf(day));

  if (days === 0) {
    return strings.day_today;
  }

  if (days === -1) {
    return strings.day_yesterday;
  }

  return formatDate(day);
}
