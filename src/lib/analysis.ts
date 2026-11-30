// Cálculos de la pantalla Análisis. Funciones puras (sin base de datos) para poder probarlas.
import type { BucketTx, Category, Movement } from './types'
import { historicAverages, signedAmount, spentByCategory, WATCHED, type Light } from './budget'
import { monthKey, parseISO, prevMonthKey, toISO } from './money'

export type PeriodKind = 'mes' | 'mes_anterior' | '3m' | '6m' | 'anio'

export const PERIOD_OPTIONS: { value: PeriodKind; label: string }[] = [
  { value: 'mes', label: 'Este mes' },
  { value: 'mes_anterior', label: 'Mes anterior' },
  { value: '3m', label: '3 meses' },
  { value: '6m', label: '6 meses' },
  { value: 'anio', label: 'Este año' },
]

/** Rango de fechas inclusivo (yyyy-mm-dd) que abarca `months` meses de calendario. */
export interface Range {
  start: string
  end: string
  months: number
}

/** Ahorro = aportes a estos bolsillos. */
export const SAVING_BUCKETS = ['colchon', 'emergencia', 'metas']

const lastDayOf = (y: number, m: number) => new Date(y, m + 1, 0).getDate()

/** Corre una fecha `n` meses hacia atrás. Si la fecha es fin de mes, cae en el fin del mes destino. */
function shiftMonths(iso: string, n: number): string {
  const d = parseISO(iso)
  const y = d.getFullYear()
  const m = d.getMonth()
  const isEnd = d.getDate() === lastDayOf(y, m)
  const target = new Date(y, m - n, 1)
  const ty = target.getFullYear()
  const tm = target.getMonth()
  const day = isEnd ? lastDayOf(ty, tm) : Math.min(d.getDate(), lastDayOf(ty, tm))
  return toISO(new Date(ty, tm, day))
}

const firstOfMonth = (iso: string, back = 0) => {
  const d = parseISO(iso)
  return toISO(new Date(d.getFullYear(), d.getMonth() - back, 1))
}

export function periodRange(kind: PeriodKind, today: string): Range {
  switch (kind) {
    case 'mes':
      return { start: firstOfMonth(today), end: today, months: 1 }
    case 'mes_anterior': {
      const start = firstOfMonth(today, 1)
      const s = parseISO(start)
      return { start, end: toISO(new Date(s.getFullYear(), s.getMonth(), lastDayOf(s.getFullYear(), s.getMonth()))), months: 1 }
    }
    case '3m':
      return { start: firstOfMonth(today, 2), end: today, months: 3 }
    case '6m':
      return { start: firstOfMonth(today, 5), end: today, months: 6 }
    case 'anio':
      return { start: `${today.slice(0, 4)}-01-01`, end: today, months: 12 }
  }
}

/** El periodo anterior de igual duración (mismos días del calendario, `months` meses antes). */
export function previousRange(r: Range): Range {
  return { start: shiftMonths(r.start, r.months), end: shiftMonths(r.end, r.months), months: r.months }
}

export function inRange<T extends { date: string }>(xs: T[], r: Range): T[] {
  return xs.filter((x) => x.date >= r.start && x.date <= r.end)
}

/** Variación relativa; null si no hay base para comparar. */
export function variation(cur: number, prev: number): number | null {
  if (!prev) return null
  return (cur - prev) / Math.abs(prev)
}

export interface Totals {
  entro: number
  salio: number
  neto: number
  ingresos: number // solo tipo "ingreso"
  gastos: number // solo tipo "gasto"
  ahorro: number
  tasaAhorro: number | null
}

/** Totales de un periodo. `movs` y `bucketTxs` ya deben estar filtrados al periodo. */
export function totals(movs: Movement[], bucketTxs: BucketTx[]): Totals {
  let entro = 0
  let salio = 0
  let ingresos = 0
  let gastos = 0
  for (const m of movs) {
    const s = signedAmount(m)
    if (s > 0) entro += s
    else salio -= s
    if (m.type === 'ingreso') ingresos += m.amount
    if (m.type === 'gasto') gastos += m.amount
  }
  const ahorro = bucketTxs.filter((t) => t.amount > 0 && SAVING_BUCKETS.includes(t.bucketId)).reduce((s, t) => s + t.amount, 0)
  return { entro, salio, neto: entro - salio, ingresos, gastos, ahorro, tasaAhorro: ingresos ? ahorro / ingresos : null }
}

export interface CategoryRow {
  id: string | null // null = sin categoría
  name: string
  amount: number
  share: number // fracción del gasto total del periodo
  prev: number
  delta: number | null
}

/** Gasto por categoría, de mayor a menor, con la variación frente al periodo anterior. */
export function byCategory(cur: Movement[], prev: Movement[], categories: Category[]): CategoryRow[] {
  const now = spentByCategory(cur)
  const before = spentByCategory(prev)
  const uncategorized = cur.filter((m) => m.type === 'gasto' && !m.categoryId).reduce((s, m) => s + m.amount, 0)
  const uncategorizedPrev = prev.filter((m) => m.type === 'gasto' && !m.categoryId).reduce((s, m) => s + m.amount, 0)
  const total = [...now.values()].reduce((s, v) => s + v, 0) + uncategorized
  const names = new Map(categories.map((c) => [c.id, c.name]))
  const rows: CategoryRow[] = [...now.entries()].map(([id, amount]) => {
    const p = before.get(id) ?? 0
    return { id, name: names.get(id) ?? id, amount, share: total ? amount / total : 0, prev: p, delta: variation(amount, p) }
  })
  if (uncategorized > 0)
    rows.push({
      id: null,
      name: 'Sin categoría',
      amount: uncategorized,
      share: total ? uncategorized / total : 0,
      prev: uncategorizedPrev,
      delta: variation(uncategorized, uncategorizedPrev),
    })
  return rows.sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name))
}

export const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
const WEEKDAY_LONG = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']
const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const MONTHS_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

/** 0 = lunes … 6 = domingo. */
export const weekdayIndex = (iso: string) => (parseISO(iso).getDay() + 6) % 7

/** Gasto por día de la semana (la semana empieza el lunes). */
export function byWeekday(movs: Movement[]): { day: number; label: string; total: number; count: number }[] {
  const out = WEEKDAYS.map((label, day) => ({ day, label, total: 0, count: 0 }))
  for (const m of movs) {
    if (m.type !== 'gasto') continue
    const w = out[weekdayIndex(m.date)]
    w.total += m.amount
    w.count++
  }
  return out
}

/** Las descripciones (personas o comercios) con más gasto. Agrupa sin distinguir mayúsculas ni espacios extra. */
export function topNotes(movs: Movement[], n = 8): { note: string; total: number; count: number }[] {
  const map = new Map<string, { note: string; total: number; count: number }>()
  for (const m of movs) {
    if (m.type !== 'gasto') continue
    const note = m.note.trim().replace(/\s+/g, ' ')
    if (!note) continue
    const key = note.toLocaleLowerCase('es-CO')
    const row = map.get(key) ?? { note, total: 0, count: 0 }
    row.total += m.amount
    row.count++
    map.set(key, row)
  }
  return [...map.values()].sort((a, b) => b.total - a.total || a.note.localeCompare(b.note)).slice(0, n)
}

/** Entradas y salidas por mes, de los `n` meses que terminan en `endMonth` (yyyy-mm), del más viejo al más nuevo. */
export function monthlySeries(movs: Movement[], endMonth: string, n = 6): { month: string; label: string; entradas: number; salidas: number }[] {
  const keys: string[] = [endMonth]
  while (keys.length < n) keys.unshift(prevMonthKey(keys[0]))
  const rows = new Map(keys.map((k) => [k, { month: k, label: MONTHS_SHORT[Number(k.slice(5, 7)) - 1], entradas: 0, salidas: 0 }]))
  for (const m of movs) {
    const row = rows.get(monthKey(m.date))
    if (!row) continue
    const s = signedAmount(m)
    if (s > 0) row.entradas += s
    else row.salidas -= s
  }
  return [...rows.values()]
}

/** El día con más gasto. En empate, el más reciente. */
export function mostExpensiveDay(movs: Movement[]): { date: string; total: number } | null {
  const map = new Map<string, number>()
  for (const m of movs) if (m.type === 'gasto') map.set(m.date, (map.get(m.date) ?? 0) + m.amount)
  let best: { date: string; total: number } | null = null
  for (const [date, total] of map) if (!best || total > best.total || (total === best.total && date > best.date)) best = { date, total }
  return best
}

/** Gastos e ingresos sin categoría. */
export function uncategorizedCount(movs: Movement[]): number {
  return movs.filter((m) => (m.type === 'gasto' || m.type === 'ingreso') && !m.categoryId).length
}

export interface AccountResult {
  ingresos: number
  gastos: number
  resultado: number
}

/** Resultado (ingresos − gastos) de lo personal y de los negocios. */
export function accountResults(movs: Movement[]): { personal: AccountResult; negocio: AccountResult } {
  const of = (acc: 'personal' | 'negocio'): AccountResult => {
    const xs = movs.filter((m) => m.account === acc)
    const ingresos = xs.filter((m) => m.type === 'ingreso').reduce((s, m) => s + m.amount, 0)
    const gastos = xs.filter((m) => m.type === 'gasto').reduce((s, m) => s + m.amount, 0)
    return { ingresos, gastos, resultado: ingresos - gastos }
  }
  return { personal: of('personal'), negocio: of('negocio') }
}

export interface LeakRow {
  id: string
  name: string
  now: number // gasto mensual en el periodo (promedio si el periodo tiene varios meses)
  avg: number // promedio mensual antes del periodo
  light: Light
}

/** Categorías vigiladas frente a su promedio histórico (meses anteriores al periodo). */
export function leaks(allMovs: Movement[], r: Range, categories: Category[]): { months: number; rows: LeakRow[] } {
  const hist = historicAverages(allMovs, monthKey(r.start))
  const spent = spentByCategory(inRange(allMovs, r))
  const names = new Map(categories.map((c) => [c.id, c.name]))
  const rows = WATCHED.filter((id) => (hist.avg.get(id) ?? 0) > 0).map((id) => {
    const avg = hist.avg.get(id) ?? 0
    const now = (spent.get(id) ?? 0) / r.months
    const light: Light = now > avg ? 'rojo' : now >= avg * 0.8 ? 'amarillo' : 'verde'
    return { id, name: names.get(id) ?? id, now, avg, light }
  })
  return { months: hist.months, rows }
}

export const pctInt = (x: number) => `${Math.round(Math.abs(x) * 100)} %`

/** "sábado 14 de noviembre" */
export function longDay(iso: string): string {
  const d = parseISO(iso)
  return `${WEEKDAY_LONG[weekdayIndex(iso)]} ${d.getDate()} de ${MONTHS_LONG[d.getMonth()]}`
}

export interface Insight {
  tone: 'info' | 'good' | 'warn'
  text: string
}

/** Frases en lenguaje claro sobre el periodo. `cur` y `prev` ya filtrados a cada periodo. */
export function insights(cur: Movement[], prev: Movement[], categories: Category[]): Insight[] {
  const out: Insight[] = []
  const t = totals(cur, [])
  const p = totals(prev, [])
  if (cur.length === 0) return [{ tone: 'info', text: 'Todavía no hay movimientos en este periodo.' }]

  const top = byCategory(cur, prev, categories).find((r) => r.id !== null)
  if (top) out.push({ tone: 'info', text: `Tu mayor gasto fue ${top.name}: ${pctInt(top.share)} del total.` })

  const v = variation(t.gastos, p.gastos)
  if (v !== null) {
    if (Math.round(v * 100) === 0) out.push({ tone: 'info', text: 'Gastaste lo mismo que el periodo anterior.' })
    else if (v < 0) out.push({ tone: 'good', text: `Gastaste ${pctInt(v)} menos que el periodo anterior.` })
    else out.push({ tone: 'warn', text: `Gastaste ${pctInt(v)} más que el periodo anterior.` })
  }

  const day = mostExpensiveDay(cur)
  if (day) out.push({ tone: 'info', text: `Tu día más caro fue el ${longDay(day.date)}.` })

  const n = uncategorizedCount(cur)
  if (n > 0)
    out.push({
      tone: 'warn',
      text:
        n === 1
          ? 'Tienes 1 movimiento sin categoría: clasifícalo para afinar el análisis.'
          : `Tienes ${n} movimientos sin categoría: clasifícalos para afinar el análisis.`,
    })
  return out
}
