// Retos semanales personalizados con los datos del usuario. Funciones puras.
import type { Challenge, ChallengeKind } from './types'
import { bucketBalance, cushionDays, historicAverages, inWeek, spentByCategory } from './budget'
import { activeDays, SAVINGS, type Snapshot } from './rewards'
import { addDays, formatCOP, monthKey, weekStart } from './money'

export type Difficulty = Record<string, { factor: number; fails: number }>

const round1000 = (n: number) => Math.max(1000, Math.round(n / 1000) * 1000)
const WEEKS_PER_MONTH = 52 / 12

interface Template {
  id: string
  kind: ChallengeKind
  categoryId: string | null
  minLevel: number
  build: (ctx: Ctx) => { target: number; baseline: number; title: string } | null
}

interface Ctx {
  s: Snapshot
  weekAvg: (cat: string) => number // gasto semanal promedio histórico
  weekCount: (cat: string) => number // compras por semana, promedio histórico
  factor: number
}

const spendTpl = (id: string, cat: string, label: string): Template => ({
  id,
  kind: 'max_spend',
  categoryId: cat,
  minLevel: 1,
  build: ({ weekAvg, factor }) => {
    const base = weekAvg(cat)
    if (base < 5000) return null
    const target = round1000(base * 0.8 * factor)
    return { target, baseline: base, title: `${label}: máximo ${formatCOP(target)} esta semana` }
  },
})

export const TEMPLATES: Template[] = [
  spendTpl('transporte_max', 'transporte', 'Transporte'),
  spendTpl('salidas_max', 'salidas', 'Salidas'),
  spendTpl('comida_max', 'comida', 'Comida fuera y domicilios'),
  {
    id: 'juegos_cero',
    kind: 'zero_spend',
    categoryId: 'videojuegos',
    minLevel: 1,
    build: ({ weekAvg }) => {
      const base = weekAvg('videojuegos')
      return base > 0 ? { target: 0, baseline: base, title: 'Cero compras de videojuegos por 7 días' } : null
    },
  },
  {
    id: 'donaciones_max',
    kind: 'max_count',
    categoryId: 'donaciones',
    minLevel: 1,
    build: ({ weekCount, weekAvg, factor }) => {
      const n = weekCount('donaciones')
      if (n < 1) return null
      const target = Math.max(0, Math.floor(n * 0.5 * factor))
      return { target, baseline: weekAvg('donaciones'), title: target === 0 ? 'Cero donaciones esta semana' : `Máximo ${target} donaciones esta semana` }
    },
  },
  {
    id: 'registro_7',
    kind: 'log_days',
    categoryId: null,
    minLevel: 1,
    build: () => ({ target: 7, baseline: 0, title: 'Registra todo 7 días seguidos' }),
  },
  {
    id: 'ahorro_semana',
    kind: 'save',
    categoryId: null,
    minLevel: 1,
    build: ({ s, factor }) => {
      const base = Math.max(50_000, (s.salarioFijo * 0.05) / WEEKS_PER_MONTH)
      const target = round1000(base / factor)
      return { target, baseline: 0, title: `Aporta ${formatCOP(target)} a tu ahorro esta semana` }
    },
  },
  {
    id: 'cotizaciones_2',
    kind: 'quotes',
    categoryId: null,
    minLevel: 3,
    build: () => ({ target: 2, baseline: 0, title: 'Envía 2 cotizaciones de páginas web' }),
  },
]

function makeCtx(s: Snapshot, factor: number): Ctx {
  const hist = historicAverages(s.movements, monthKey(s.today))
  const past = s.movements.filter((m) => monthKey(m.date) < monthKey(s.today))
  const months = Math.max(1, hist.months)
  return {
    s,
    factor,
    weekAvg: (cat) => (hist.avg.get(cat) ?? 0) / WEEKS_PER_MONTH,
    weekCount: (cat) => past.filter((m) => m.type === 'gasto' && m.categoryId === cat).length / months / WEEKS_PER_MONTH,
  }
}

/** Propone 3 retos para la semana: 2 de gasto (los de mayor impacto) y 1 de hábito. */
export function proposeChallenges(s: Snapshot, level: number, diff: Difficulty, xpWin = 80): Omit<Challenge, 'id'>[] {
  const week = weekStart(s.today)
  const built = TEMPLATES.filter((t) => level >= t.minLevel).flatMap((t) => {
    const r = t.build(makeCtx(s, diff[t.id]?.factor ?? 1))
    return r ? [{ t, ...r }] : []
  })
  const spend = built.filter((b) => ['max_spend', 'zero_spend', 'max_count'].includes(b.t.kind)).sort((a, b) => b.baseline - a.baseline)
  const habits = built.filter((b) => !['max_spend', 'zero_spend', 'max_count'].includes(b.t.kind))
  const colchonIncompleto = cushionDays(bucketBalance('colchon', s.bucketTxs), s.salarioFijo) < 30
  const habitOrder = ['cotizaciones_2', colchonIncompleto ? 'ahorro_semana' : 'registro_7', 'registro_7', 'ahorro_semana']
  const habit = habitOrder.map((id) => habits.find((h) => h.t.id === id)).find(Boolean)
  const picked = [...spend.slice(0, habit ? 2 : 3), ...(habit ? [habit] : [])]
  if (picked.length < 3) for (const h of habits) if (picked.length < 3 && !picked.includes(h)) picked.push(h)
  return picked.map((b) => ({
    weekStart: week,
    templateId: b.t.id,
    kind: b.t.kind,
    categoryId: b.t.categoryId,
    target: b.target,
    baseline: Math.round(b.baseline),
    title: b.title,
    status: 'propuesto' as const,
    reward: 0,
    xp: ['max_spend', 'zero_spend', 'max_count'].includes(b.t.kind) ? xpWin : 50,
  }))
}

export interface Evaluation {
  value: number
  target: number
  done: boolean // ganado (se puede cerrar)
  failed: boolean // perdido
  pct: number // 0–1 para el anillo
  label: string
}

/** Estado de un reto con los datos actuales. Los retos de "máximo" solo se ganan al terminar la semana. */
export function evaluate(c: Challenge, s: Snapshot): Evaluation {
  const end = addDays(c.weekStart, 6)
  const ended = s.today > end
  const week = inWeek(s.movements, c.weekStart)
  let value = 0
  switch (c.kind) {
    case 'max_spend':
    case 'zero_spend':
      value = spentByCategory(week).get(c.categoryId ?? '') ?? 0
      break
    case 'max_count':
      value = week.filter((m) => m.type === 'gasto' && m.categoryId === c.categoryId).length
      break
    case 'log_days': {
      const act = activeDays(s)
      for (let i = 0; i < 7; i++) if (act.has(addDays(c.weekStart, i))) value++
      break
    }
    case 'save':
      value = s.bucketTxs.filter((t) => t.amount > 0 && SAVINGS.includes(t.bucketId) && weekStart(t.date) === c.weekStart).reduce((a, t) => a + t.amount, 0)
      break
    case 'quotes':
      value = s.projects.filter((p) => p.stageDates.cotizado && weekStart(p.stageDates.cotizado) === c.weekStart).length
      break
  }
  const isMax = c.kind === 'max_spend' || c.kind === 'zero_spend' || c.kind === 'max_count'
  if (isMax) {
    const failed = value > c.target
    const pct = c.target > 0 ? Math.min(1, value / c.target) : value > 0 ? 1 : 0
    const unit = c.kind === 'max_count' ? `${value} de ${c.target}` : `${formatCOP(value)} de ${formatCOP(c.target)}`
    return { value, target: c.target, failed, done: ended && !failed, pct, label: failed ? `Te pasaste: ${unit}` : `Llevas ${unit}` }
  }
  const done = value >= c.target
  const unit = c.kind === 'save' ? `${formatCOP(value)} de ${formatCOP(c.target)}` : `${value} de ${c.target}`
  return { value, target: c.target, done, failed: ended && !done, pct: Math.min(1, value / c.target), label: `Llevas ${unit}` }
}

/** Premio en plata al ganar: parte de lo salvado frente al promedio, solo si el colchón cubre 7 días o más. */
export function rewardFor(c: Challenge, ev: Evaluation, s: Snapshot, premioPct: number): number {
  if (!['max_spend', 'zero_spend'].includes(c.kind)) return 0
  const cushion = cushionDays(bucketBalance('colchon', s.bucketTxs) + bucketBalance('emergencia', s.bucketTxs), s.salarioFijo)
  if (cushion < 7) return 0
  const saved = Math.max(0, c.baseline - ev.value)
  return Math.round((saved * premioPct) / 100) * 100
}

/** Ajusta la dificultad: ganar endurece 10 %; perder dos veces seguidas la suaviza 10 %. */
export function adapt(diff: Difficulty, templateId: string, won: boolean): Difficulty {
  const cur = diff[templateId] ?? { factor: 1, fails: 0 }
  let next = { ...cur }
  if (won) next = { factor: Math.max(0.5, cur.factor * 0.9), fails: 0 }
  else {
    const fails = cur.fails + 1
    next = fails >= 2 ? { factor: Math.min(1.2, cur.factor * 1.1), fails: 0 } : { factor: cur.factor, fails }
  }
  return { ...diff, [templateId]: next }
}
