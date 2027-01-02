/** The value of a field for date and time, in the zone of this device. */
export function toLocalInput(seconds: number): string {
  const date = new Date(seconds * 1000)
  const pad = (value: number) => String(value).padStart(2, '0')
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  return `${day}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** In seconds, 0 for an empty field. */
export function fromLocalInput(value: string): number {
  const time = new Date(value).getTime()
  return Number.isFinite(time) ? Math.floor(time / 1000) : 0
}

/** A day from now at a full hour. */
export function dayAt(days: number, hour: number, now = new Date()): number {
  return Math.floor(
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour).getTime() / 1000,
  )
}

/** Times that people want most often, without those that are over or nearly here. */
export function laterTimes(now = new Date()): { name: 'today' | 'tomorrow' | 'monday'; at: number }[] {
  const untilMonday = (8 - now.getDay()) % 7 || 7
  const all = [
    { name: 'today' as const, at: dayAt(0, 19, now) },
    { name: 'tomorrow' as const, at: dayAt(1, 9, now) },
    { name: 'monday' as const, at: dayAt(untilMonday, 9, now) },
  ]
  const soon = now.getTime() / 1000 + 600
  return all.filter((item, index) => item.at > soon && all.findIndex((one) => one.at === item.at) === index)
}
