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

// Chat-list timestamp: the time today, the weekday this week, the date before that. time: epoch ms
export function formatListTime(time: number, now = new Date()): string {
  const date = new Date(time);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());

  if (day.getTime() === today.getTime()) {
    return formatTime(time);
  }

  // after the day a week ago, counted in calendar days so a clock change does not shift it
  if (Math.round((today.getTime() - day.getTime()) / DAY_MS) < 7) {
    return date.toLocaleDateString(undefined, { weekday: "short" });
  }

  return date.toLocaleDateString(undefined, { dateStyle: "short" });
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

  let day = new Date(time).toLocaleDateString(undefined, { dateStyle: "medium" });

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

  return new Date(day).toLocaleDateString(undefined, { dateStyle: "medium" });
}
