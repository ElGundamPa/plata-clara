import { describe, expect, it } from 'vitest'
import { DEFAULT_BUCKETS, DEFAULT_CATEGORIES } from './db'
import { activeDays as activeDaysOf, badges, dailyStreak, healthScore, levelFor, savedMoney, totalXp, weeklyStreak, xpEvents, type Snapshot } from './rewards'
import { adapt, evaluate, proposeChallenges, rewardFor } from './challenges'
import { businessByMonth, extraIncomeScenarios, funnelStats, housingGoal, rateCheck, splitExtra } from './growth'
import type { Challenge, Movement } from './types'

const CATS = DEFAULT_CATEGORIES.map((c) =>
  c.id === 'arriendo' ? { ...c, monthlyLimit: 1_500_000 } : c.id === 'servicios' ? { ...c, monthlyLimit: 250_000 } : c.id === 'internet' ? { ...c, monthlyLimit: 100_000 } : c,
)

let n = 0
const mov = (p: Partial<Movement>): Movement => ({
  id: String(n++),
  date: '2026-12-10',
  amount: 0,
  type: 'gasto',
  account: 'personal',
  categoryId: null,
  method: 'Nequi',
  note: '',
  createdAt: new Date(2026, 11, 10, 12).getTime(),
  ...p,
})

const snap = (p: Partial<Snapshot> = {}): Snapshot => ({
  today: '2026-12-10',
  movements: [],
  bucketTxs: [],
  buckets: DEFAULT_BUCKETS,
  categories: CATS,
  debts: [],
  debtTxs: [],
  savedPurchases: [],
  checkins: [],
  reviews: [],
  challenges: [],
  projects: [],
  salarioFijo: 3_000_000,
  maxViajesDia: 2,
  ...p,
})

describe('XP derivado de los datos', () => {
  it('registrar el mismo día suma 5, con tope de 50 al día', () => {
    const movs = Array.from({ length: 12 }, () => mov({ categoryId: 'mercado', amount: 1000 }))
    const ev = xpEvents(snap({ movements: movs }))
    expect(ev.find((e) => e.label.startsWith('Registraste'))?.xp).toBe(50)
  })
  it('borrar el movimiento quita el XP; los importados no cuentan', () => {
    const one = xpEvents(snap({ movements: [mov({ categoryId: 'mercado', amount: 1000 })] }))
    const none = xpEvents(snap({ movements: [] }))
    const imported = xpEvents(snap({ movements: [mov({ categoryId: 'mercado', amount: 1000, importKeys: ['k'] })] }))
    expect(totalXp(one)).toBeGreaterThan(totalXp(none))
    expect(totalXp(imported)).toBe(0)
  })
  it('cancelar una compra en pausa da XP y cuenta como plata salvada', () => {
    const s = snap({ savedPurchases: [{ id: 'a', date: '2026-12-05', amount: 120_000, categoryId: 'videojuegos', note: '' }] })
    expect(totalXp(xpEvents(s))).toBe(25)
    expect(savedMoney(s, '2026-12').total).toBe(120_000)
  })
  it('más de 2 viajes en un día no da el XP de "día sin viajes extra"', () => {
    const viajes = [1, 2, 3].map(() => mov({ categoryId: 'transporte', amount: 15000 }))
    const ev = xpEvents(snap({ movements: viajes }))
    expect(ev.some((e) => e.label === 'Día sin viajes extra')).toBe(false)
  })
  it('aportar al ahorro da 1 XP por cada $10.000 (máx 200); el bolsillo de premios no cuenta', () => {
    const ev = xpEvents(snap({ bucketTxs: [
      { id: '1', bucketId: 'colchon', date: '2026-12-10', amount: 300_000, note: '' },
      { id: '2', bucketId: 'colchon', date: '2026-12-10', amount: 5_000_000, note: '' },
      { id: '3', bucketId: 'premios', date: '2026-12-10', amount: 300_000, note: '' },
    ] }))
    expect(totalXp(ev)).toBe(30 + 200)
  })
})

describe('niveles', () => {
  it('calcula nivel y progreso', () => {
    expect(levelFor(0)).toMatchObject({ level: 1, name: 'Arrancando' })
    expect(levelFor(300)).toMatchObject({ level: 2 })
    const l = levelFor(600)
    expect(l.level).toBe(2)
    expect(l.progress).toBeCloseTo(0.5)
    expect(levelFor(99_999)).toMatchObject({ level: 7, next: null, progress: 1 })
  })
})

describe('rachas', () => {
  it('perdona un día por semana y no se rompe si hoy aún no registras', () => {
    const days = new Set(['2026-12-07', '2026-12-08', /* 09 falta */ '2026-12-10', '2026-12-11'])
    expect(dailyStreak(days, '2026-12-12')).toEqual({ current: 4, best: 4 })
  })
  it('dos días sin registrar en la misma semana sí rompen la racha', () => {
    const days = new Set(['2026-12-07', '2026-12-10', '2026-12-11'])
    expect(dailyStreak(days, '2026-12-11').current).toBe(2)
  })
  it('racha semanal', () => {
    expect(weeklyStreak(['2026-11-23', '2026-11-30', '2026-12-07'], '2026-12-10')).toEqual({ current: 3, best: 3 })
    expect(weeklyStreak(['2026-11-16', '2026-11-30'], '2026-12-10')).toEqual({ current: 1, best: 1 })
  })
})

describe('plata salvada', () => {
  it('compara con el promedio de meses anteriores, proporcional al día del mes', () => {
    const movs = [
      mov({ date: '2026-10-05', categoryId: 'transporte', amount: 1_200_000 }),
      mov({ date: '2026-11-05', categoryId: 'transporte', amount: 1_200_000 }),
      mov({ date: '2026-12-05', categoryId: 'transporte', amount: 100_000 }),
    ]
    const s = snap({ movements: movs, today: '2026-12-31' })
    expect(savedMoney(s, '2026-12').byCategory.get('transporte')).toBe(1_100_000)
    const mid = savedMoney(snap({ movements: movs, today: '2026-12-16' }), '2026-12')
    expect(mid.byCategory.get('transporte')).toBeCloseTo(1_200_000 * (16 / 31) - 100_000, -1)
  })
})

describe('puntaje de salud', () => {
  it('la vivienda no resta por su tamaño: puntúa si está al día', () => {
    const s = snap({
      today: '2026-12-16',
      bucketTxs: [{ id: 'a', bucketId: 'arriendo', date: '2026-12-15', amount: 750_000, note: '' }],
    })
    const part = healthScore(s).parts.find((p) => p.key === 'vivienda')!
    expect(part.score).toBe(15)
    expect(healthScore(snap()).parts.find((p) => p.key === 'vivienda')!.score).toBe(0)
  })
  it('sugiere la acción que más sube el puntaje', () => {
    expect(healthScore(snap()).best?.key).toBe('colchon')
  })
})

describe('insignias', () => {
  it('se ganan con los datos', () => {
    const s = snap({ savedPurchases: [1, 2, 3].map((i) => ({ id: String(i), date: '2026-12-01', amount: 1000, categoryId: null, note: '' })) })
    expect(badges(s).find((b) => b.id === 'freno')?.done).toBe(true)
    expect(badges(snap()).find((b) => b.id === 'freno')?.done).toBe(false)
  })
})

describe('retos', () => {
  const hist = [
    mov({ date: '2026-10-05', categoryId: 'transporte', amount: 1_300_000 }),
    mov({ date: '2026-11-05', categoryId: 'transporte', amount: 1_300_000 }),
    mov({ date: '2026-10-06', categoryId: 'videojuegos', amount: 400_000 }),
  ]
  it('propone retos calculados con el promedio real', () => {
    const props = proposeChallenges(snap({ movements: hist, today: '2026-12-08' }), 1, {})
    expect(props).toHaveLength(3)
    const t = props.find((p) => p.templateId === 'transporte_max')!
    // 1.300.000 al mes = 300.000 a la semana; meta = 80 % = 240.000
    expect(t.target).toBe(240_000)
    expect(props.some((p) => p.templateId === 'juegos_cero')).toBe(true)
    expect(props.some((p) => p.kind === 'save' || p.kind === 'log_days')).toBe(true)
  })
  it('un reto de máximo solo se gana al terminar la semana y se pierde al pasarse', () => {
    const c: Challenge = {
      id: 'c',
      weekStart: '2026-12-07',
      templateId: 'transporte_max',
      kind: 'max_spend',
      categoryId: 'transporte',
      target: 240_000,
      baseline: 300_000,
      title: '',
      status: 'activo',
      reward: 0,
      xp: 80,
    }
    const movs = [mov({ date: '2026-12-08', categoryId: 'transporte', amount: 100_000 })]
    expect(evaluate(c, snap({ movements: movs, today: '2026-12-10' }))).toMatchObject({ done: false, failed: false })
    const end = evaluate(c, snap({ movements: movs, today: '2026-12-14' }))
    expect(end).toMatchObject({ done: true, failed: false })
    expect(evaluate(c, snap({ movements: [...movs, mov({ date: '2026-12-09', categoryId: 'transporte', amount: 200_000 })], today: '2026-12-10' })).failed).toBe(true)
    // premio: 15 % de lo salvado (300.000 − 100.000), solo si el colchón cubre 7 días
    expect(rewardFor(c, end, snap({ today: '2026-12-14' }), 0.15)).toBe(0)
    const conColchon = snap({ today: '2026-12-14', bucketTxs: [{ id: 'x', bucketId: 'colchon', date: '2026-12-01', amount: 700_000, note: '' }] })
    expect(rewardFor(c, end, conColchon, 0.15)).toBe(30_000)
  })
  it('ganar endurece y perder dos veces suaviza', () => {
    let d = adapt({}, 't', true)
    expect(d.t.factor).toBeCloseTo(0.9)
    d = adapt(d, 't', false)
    expect(d.t.factor).toBeCloseTo(0.9)
    d = adapt(d, 't', false)
    expect(d.t.factor).toBeCloseTo(0.99)
  })
})

describe('crecer ingresos', () => {
  it('meta vivienda al 40 % y escenario con compañero', () => {
    expect(housingGoal(CATS, 0.4).needed).toBe(4_625_000)
    expect(housingGoal(CATS, 0.4, true).vivienda).toBe(925_000)
  })
  it('reparto del ingreso extra 50/30/20 sin pasar la meta del colchón', () => {
    expect(splitExtra(1_000_000, { colchon: 50, metas: 30, libre: 20 }, 10_000_000)).toEqual({ colchon: 500_000, metas: 300_000, libre: 200_000 })
    expect(splitExtra(1_000_000, { colchon: 50, metas: 30, libre: 20 }, 100_000)).toEqual({ colchon: 100_000, metas: 700_000, libre: 200_000 })
  })
  it('avisa si una venta P2P sale por debajo del promedio', () => {
    expect(rateCheck(3600, [{ rate: 3800 }, { rate: 3750 }, { rate: 3850 }])?.below).toBe(true)
    expect(rateCheck(3600, [{ rate: 3800 }])).toBeNull()
  })
  it('embudo, retorno de publicidad y escenarios', () => {
    const f = funnelStats([
      { id: '1', client: 'A', name: 'Web', value: 1_500_000, advance: 500_000, hours: 30, stage: 'cobrado', stageDates: { cotizado: '2026-12-01', cobrado: '2026-12-10' }, createdAt: 0 },
      { id: '2', client: 'B', name: 'Web', value: 2_000_000, advance: 0, hours: 0, stage: 'cotizado', stageDates: { cotizado: '2026-12-02' }, createdAt: 0 },
    ])
    expect(f).toMatchObject({ porCobrar: 2_000_000, tasaCierre: 0.5, valorPromedio: 1_500_000, porHora: 50_000 })
    const movs = [
      mov({ date: '2026-11-03', categoryId: 'neg_ads', account: 'negocio', amount: 200_000 }),
      mov({ date: '2026-11-04', type: 'ingreso', categoryId: 'ing_trafficker', account: 'negocio', amount: 600_000 }),
      mov({ date: '2026-10-04', type: 'ingreso', categoryId: 'ing_porcentaje', amount: 300_000 }),
    ]
    expect(businessByMonth(movs, ['2026-11'], 0.5)[0].roi).toBe(3)
    expect(extraIncomeScenarios(movs, '2026-12')).toMatchObject({ pesimista: 300_000, optimista: 600_000, months: 2 })
  })
})

describe('datos viejos no inflan el progreso', () => {
  it('un mes sin movimientos no cuenta como plata salvada', () => {
    const movs = [mov({ date: '2026-10-05', categoryId: 'transporte', amount: 1_200_000, importKeys: ['k'] })]
    const r = savedMoney(snap({ movements: movs, today: '2026-11-30' }), '2026-11')
    expect(r.total).toBe(0)
    expect(r.noData).toBe(true)
  })
  it('registrar a mano movimientos de meses atrás no da racha ni XP de días', () => {
    const viejo = mov({ date: '2026-06-08', categoryId: 'otros', amount: 180_000, createdAt: new Date(2026, 10, 30).getTime() })
    const s = snap({ movements: [viejo], today: '2026-11-30' })
    expect(dailyStreak(activeDaysOf(s), s.today).best).toBe(0)
    expect(xpEvents(s).some((e) => e.label === 'Día sin viajes extra')).toBe(false)
  })
})
