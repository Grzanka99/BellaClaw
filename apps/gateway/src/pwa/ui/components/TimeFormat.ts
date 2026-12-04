const DAY_MS = 86_400_000;

// Chat-list timestamp: the time today, the weekday this week, the date before that. time: epoch ms
export function formatListTime(time: number, now = new Date()): string {
  const date = new Date(time);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());

  if (day.getTime() === today.getTime()) {
    return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  }

  // after the day a week ago, counted in calendar days so a clock change does not shift it
  if (Math.round((today.getTime() - day.getTime()) / DAY_MS) < 7) {
    return date.toLocaleDateString(undefined, { weekday: "short" });
  }

  return date.toLocaleDateString(undefined, { dateStyle: "short" });
}
