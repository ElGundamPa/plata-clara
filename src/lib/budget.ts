// Lógica pura (sin base de datos) para que se pueda probar.
import type { Bucket, BucketTx, Category, Movement } from './types'
import { addDays, monthKey, weekStart } from './money'

export const WEEKS_PER_MONTH = 52 / 12

export function weeklyLimit(monthly: number | null): number | null {
  if (!monthly) return null
  return (monthly * 12) / 52
}

export type Light = 'verde' | 'amarillo' | 'rojo' | 'sin'

/** verde < 80 %, amarillo 80–100 %, rojo > 100 %. */
export function semaforo(spent: number, limit: number | null): Light {
  if (!limit) return 'sin'
  const pct = spent / limit
  if (pct > 1) return 'rojo'
  if (pct >= 0.8) return 'amarillo'
  return 'verde'
}

/** Efecto del movimiento en la plata disponible (Nequi). */
export function signedAmount(m: Movement): number {
  switch (m.type) {
    case 'ingreso':
    case 'prestamo_recibido':
    case 'cobro_prestamo':
      return m.amount
    case 'gasto':
    case 'prestamo_dado':
    case 'pago_deuda':
      return -m.amount
    case 'ahorro': // solo separa plata en un bolsillo
    case 'propio': // entre cuentas propias
      return 0
  }
}

export interface Allocation {
  bucketId: string
  amount: number
}

/** Reparte una quincena en los bolsillos, en orden, sin pasarse del valor recibido. */
export function splitQuincena(amount: number, buckets: Bucket[]): { allocations: Allocation[]; remaining: number } {
  let left = amount
  const allocations: Allocation[] = []
  for (const b of [...buckets].sort((a, z) => a.order - z.order)) {
    if (b.perQuincena <= 0 || left <= 0) continue
    const take = Math.min(b.perQuincena, left)
    allocations.push({ bucketId: b.id, amount: take })
    left -= take
  }
  return { allocations, remaining: left }
}

export function bucketBalance(bucketId: string, txs: BucketTx[]): number {
  return txs.filter((t) => t.bucketId === bucketId).reduce((s, t) => s + t.amount, 0)
}

export function cashBalance(initial: number, movs: Movement[], account: 'personal' | 'negocio' | 'todo' = 'todo'): number {
  return movs
    .filter((m) => account === 'todo' || m.account === account)
    .reduce((s, m) => s + signedAmount(m), initial)
}

/** Gasto por categoría en un conjunto de movimientos. */
export function spentByCategory(movs: Movement[]): Map<string, number> {
  const map = new Map<string, number>()
  for (const m of movs) {
    if (m.type !== 'gasto' || !m.categoryId) continue
    map.set(m.categoryId, (map.get(m.categoryId) ?? 0) + m.amount)
  }
  return map
}

export function inMonth(movs: Movement[], key: string) {
  return movs.filter((m) => monthKey(m.date) === key)
}

export function inWeek(movs: Movement[], mondayISO: string) {
  return movs.filter((m) => weekStart(m.date) === mondayISO)
}

const sum = (xs: Movement[]) => xs.reduce((s, m) => s + m.amount, 0)

export interface MonthIndicators {
  ingresosPersonal: number
  gastosPersonal: number
  ahorro: number
  tasaAhorro: number | null
  vivienda: number
  viviendaSobreSalario: number | null
  flexible: number
  flexibleSobreIngreso: number | null
  categoriasEnRojo: number
  negocioIngresos: number
  negocioGastos: number
  negocioResultado: number
  transporte: number
}

export function monthIndicators(
  movsMonth: Movement[],
  savingsTxsMonth: BucketTx[],
  categories: Category[],
  fixedSalary: number,
): MonthIndicators {
  const cat = new Map(categories.map((c) => [c.id, c]))
  const personal = movsMonth.filter((m) => m.account === 'personal')
  const negocio = movsMonth.filter((m) => m.account === 'negocio')
  const ingresosPersonal = sum(personal.filter((m) => m.type === 'ingreso'))
  const gastosP = personal.filter((m) => m.type === 'gasto')
  const gastosPersonal = sum(gastosP)
  const ahorro = savingsTxsMonth.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0)
  const byKind = (k: string) => sum(gastosP.filter((m) => cat.get(m.categoryId ?? '')?.kind === k))
  const vivienda = sum(gastosP.filter((m) => ['arriendo', 'servicios', 'internet'].includes(m.categoryId ?? '')))
  const flexible = byKind('flexible')
  const spent = spentByCategory(movsMonth)
  const categoriasEnRojo = categories.filter((c) => semaforo(spent.get(c.id) ?? 0, c.monthlyLimit) === 'rojo').length
  const negocioIngresos = sum(negocio.filter((m) => m.type === 'ingreso'))
  const negocioGastos = sum(negocio.filter((m) => m.type === 'gasto'))
  return {
    ingresosPersonal,
    gastosPersonal,
    ahorro,
    tasaAhorro: ingresosPersonal ? ahorro / ingresosPersonal : null,
    vivienda,
    viviendaSobreSalario: fixedSalary ? vivienda / fixedSalary : null,
    flexible,
    flexibleSobreIngreso: ingresosPersonal ? flexible / ingresosPersonal : null,
    categoriasEnRojo,
    negocioIngresos,
    negocioGastos,
    negocioResultado: negocioIngresos - negocioGastos,
    transporte: spent.get('transporte') ?? 0,
  }
}

/** Revisa si los límites mensuales caben en el salario fijo. */
export function budgetCheck(categories: Category[], fixedSalary: number) {
  const total = categories
    .filter((c) => c.group === 'gasto' && c.account === 'personal')
    .reduce((s, c) => s + (c.monthlyLimit ?? 0), 0)
  return { total, free: fixedSalary - total, exceeds: total > fixedSalary }
}

/** Cuántos días aguanta si no llega el salario. */
export function cushionDays(savings: number, monthlyCost: number): number {
  if (monthlyCost <= 0) return 0
  return Math.floor(savings / (monthlyCost / 30))
}

/**
 * Promedio mensual por categoría en los meses anteriores al actual que tienen datos
 * (por ejemplo, los extractos importados). Así la app no guarda cifras personales en el código.
 */
export function historicAverages(movs: Movement[], currentMonth: string): { months: number; avg: Map<string, number> } {
  const past = movs.filter((m) => monthKey(m.date) < currentMonth)
  const months = new Set(past.map((m) => monthKey(m.date))).size
  const total = spentByCategory(past)
  const avg = new Map<string, number>()
  if (months > 0) for (const [k, v] of total) avg.set(k, v / months)
  return { months, avg }
}

/** Categorías que más se le salen de control al usuario; se comparan contra su promedio. */
export const WATCHED = ['transporte', 'salidas', 'videojuegos', 'regalos', 'comida', 'donaciones']

/** Saldo de la cuenta al final de cada día, desde el primer movimiento. */
export function balanceSeries(initial: number, movs: Movement[], today: string): { date: string; saldo: number }[] {
  if (movs.length === 0) return [{ date: today, saldo: initial }]
  const byDay = new Map<string, number>()
  for (const m of movs) byDay.set(m.date, (byDay.get(m.date) ?? 0) + signedAmount(m))
  const first = [...byDay.keys()].sort()[0]
  const out: { date: string; saldo: number }[] = []
  let saldo = initial
  for (let d = addDays(first, -1); d <= today; d = addDays(d, 1)) {
    saldo += byDay.get(d) ?? 0
    out.push({ date: d, saldo: Math.round(saldo) })
  }
  return out
}

