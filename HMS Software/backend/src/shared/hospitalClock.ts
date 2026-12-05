export const DEFAULT_HOSPITAL_TIMEZONE = 'Asia/Karachi';

export function hospitalClock(now = new Date(), timezone = DEFAULT_HOSPITAL_TIMEZONE) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const get = (type: string) => parts.find(p => p.type === type)!.value;
  return { date: `${get('year')}-${get('month')}-${get('day')}`, minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

export function addCalendarDays(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function dateOnlyUtc(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

export function postingTimeMinutes(value: unknown): number {
  const match = typeof value === 'string' && /^(\d{1,2}):(\d{2})(?: (AM|PM))?$/i.exec(value);
  if (!match) throw new Error('Invalid IPD daily posting time');
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  if (minute > 59 || hour > (match[3] ? 12 : 23) || (match[3] && hour < 1)) throw new Error('Invalid IPD daily posting time');
  if (match[3]) hour = hour % 12 + (match[3].toUpperCase() === 'PM' ? 12 : 0);
  return hour * 60 + minute;
}
