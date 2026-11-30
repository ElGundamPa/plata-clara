// Crecer ingresos: embudo de páginas web, retorno de la publicidad, tasa P2P y metas de ingreso.
import type { Category, Movement, Project, Stage } from './types'
import { inMonth } from './budget'
import { monthKey } from './money'

export const STAGES: { id: Stage; label: string }[] = [
  { id: 'prospecto', label: 'Prospecto' },
  { id: 'cotizado', label: 'Cotización enviada' },
  { id: 'anticipo', label: 'Anticipo recibido' },
  { id: 'entregado', label: 'Entregado' },
  { id: 'cobrado', label: 'Cobrado' },
]

export const nextStage = (s: Stage): Stage | null => {
  const i = STAGES.findIndex((x) => x.id === s)
  return i >= 0 && i + 1 < STAGES.length ? STAGES[i + 1].id : null
}

export function funnelStats(projects: Project[]) {
  const live = projects.filter((p) => p.stage !== 'perdido')
  const quoted = projects.filter((p) => p.stageDates.cotizado)
  const won = projects.filter((p) => p.stageDates.cobrado)
  const porCobrar = live.filter((p) => p.stage !== 'cobrado' && p.stage !== 'prospecto').reduce((a, p) => a + (p.value - p.advance), 0)
  const cobrado = won.reduce((a, p) => a + p.value, 0)
  const horas = won.reduce((a, p) => a + p.hours, 0)
  return {
    porCobrar,
    tasaCierre: quoted.length ? won.length / quoted.length : null,
    valorPromedio: won.length ? cobrado / won.length : null,
    porHora: horas > 0 ? cobrado / horas : null,
    abiertos: live.filter((p) => p.stage !== 'cobrado').length,
  }
}

const sumWhere = (movs: Movement[], f: (m: Movement) => boolean) => movs.filter(f).reduce((a, m) => a + m.amount, 0)

/** Por cada mes: ingresos y gastos de cada negocio. ROI de publicidad = ingreso trafficker ÷ gasto en Ads. */
export function businessByMonth(movs: Movement[], months: string[], socioPct: number) {
  return months.map((mk) => {
    const m = inMonth(movs, mk)
    const ads = sumWhere(m, (x) => x.type === 'gasto' && x.categoryId === 'neg_ads')
    const traf = sumWhere(m, (x) => x.type === 'ingreso' && x.categoryId === 'ing_trafficker')
    const voipCost = sumWhere(m, (x) => x.type === 'gasto' && x.categoryId === 'neg_voip')
    const voipIn = sumWhere(m, (x) => x.type === 'ingreso' && x.categoryId === 'ing_minutos')
    const web = sumWhere(m, (x) => x.type === 'ingreso' && x.categoryId === 'ing_web')
    const voipResult = voipIn - voipCost
    return {
      month: mk,
      ads,
      traf,
      roi: ads > 0 ? traf / ads : null,
      voipResult,
      voipMine: voipResult * (1 - socioPct),
      web,
    }
  })
}

/** Historial de tasa neta P2P (COP por USDT) y aviso si la última venta salió por debajo del promedio de las 10 anteriores. */
export function p2pRates(movs: Movement[]) {
  const sales = movs
    .filter((m) => m.type === 'ingreso' && m.usdt && m.usdt > 0)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt)
    .map((m) => ({ date: m.date, rate: m.amount / (m.usdt as number), usdt: m.usdt as number, id: m.id }))
  return sales
}

export function rateCheck(rate: number, previous: { rate: number }[]) {
  const last = previous.slice(-10)
  if (last.length < 3) return null
  const avg = last.reduce((a, s) => a + s.rate, 0) / last.length
  return { avg, below: rate < avg, diffPct: (rate - avg) / avg }
}

/** Ingreso extra (todo lo que no es salario) por mes y escenarios con el historial. */
export function extraIncomeScenarios(movs: Movement[], current: string) {
  const months = [...new Set(movs.map((m) => monthKey(m.date)))].filter((m) => m < current).sort()
  const values = months
    .map((mk) => sumWhere(inMonth(movs, mk), (x) => x.type === 'ingreso' && x.categoryId !== 'ing_salario' && x.categoryId !== null))
    .sort((a, b) => a - b)
  if (values.length === 0 || values.every((v) => v === 0)) return null
  const median = values.length % 2 ? values[(values.length - 1) / 2] : (values[values.length / 2 - 1] + values[values.length / 2]) / 2
  return { pesimista: values[0], normal: median, optimista: values[values.length - 1], months: values.length }
}

/** Meta "vivienda al X %": ingreso mensual necesario para que la vivienda pese ese porcentaje. */
export function housingGoal(categories: Category[], pct: number, shareWithRoommate = false) {
  const lim = (id: string) => categories.find((c) => c.id === id)?.monthlyLimit ?? 0
  const full = lim('arriendo') + lim('servicios') + lim('internet')
  const vivienda = shareWithRoommate ? full / 2 : full
  return { vivienda, needed: pct > 0 ? vivienda / pct : 0 }
}

export function incomeThisMonth(movs: Movement[], mk: string) {
  return sumWhere(inMonth(movs, mk), (m) => m.type === 'ingreso')
}

/** Reparte un ingreso extra según la regla (en %), sin pasar la meta del colchón. */
export function splitExtra(amount: number, rule: { colchon: number; metas: number; libre: number }, colchonRoom: number) {
  const colchon = Math.min(Math.round((amount * rule.colchon) / 100), Math.max(0, colchonRoom))
  const sobrante = Math.round((amount * rule.colchon) / 100) - colchon
  const metas = Math.round((amount * rule.metas) / 100) + sobrante
  return { colchon, metas, libre: amount - colchon - metas }
}
