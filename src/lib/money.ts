// Formato colombiano y utilidades de fecha (semanas empiezan el lunes).

export function formatCOP(n: number): string {
  const r = Math.round(n)
  const s = Math.abs(r).toLocaleString('es-CO')
  return (r < 0 ? '-$' : '$') + s
}

/** Convierte "1.500.000", "$15.000" o "15000" en número. */
export function parseCOP(text: string): number {
  const digits = text.replace(/[^\d]/g, '')
  return digits ? Number(digits) : 0
}

function pad(n: number) {
  return String(n).padStart(2, '0')
}

export function toISO(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function todayISO(): string {
  return toISO(new Date())
}

export function parseISO(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** dd/mm/aaaa */
export function fmtDate(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

/** "2026-12" */
export function monthKey(iso: string): string {
  return iso.slice(0, 7)
}

export function prevMonthKey(key: string): string {
  const [y, m] = key.split('-').map(Number)
  const d = new Date(y, m - 2, 1)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

export function monthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number)
  return `${MESES[m - 1]} ${y}`
}

/** Lunes de la semana de la fecha dada, en ISO. */
export function weekStart(iso: string): string {
  const d = parseISO(iso)
  const dow = (d.getDay() + 6) % 7 // lunes = 0
  d.setDate(d.getDate() - dow)
  return toISO(d)
}

export function addDays(iso: string, days: number): string {
  const d = parseISO(iso)
  d.setDate(d.getDate() + days)
  return toISO(d)
}
