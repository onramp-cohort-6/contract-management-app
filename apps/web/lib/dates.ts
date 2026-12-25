import { format, addDays, differenceInCalendarDays, parseISO } from 'date-fns'
export const dateFromNow = (days: number) =>
  format(addDays(new Date(), days), 'yyyy-MM-dd')

export const formatDate = (date: string) =>
  date
    ? parseISO(date).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : '?'

export const daysUntil = (date: string, now = new Date()) =>
  date ? differenceInCalendarDays(parseISO(date), now) : null

export const today = () => dateFromNow(0)
