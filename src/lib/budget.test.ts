import { describe, expect, it } from 'vitest'
import { balanceSeries, budgetCheck, cushionDays, monthIndicators, semaforo, splitQuincena, weeklyLimit } from './budget'
import { DEFAULT_BUCKETS, DEFAULT_CATEGORIES } from './db'

// Plan de ejemplo: arriendo 1,5 M, servicios 250 mil, internet 100 mil
const BUCKETS = DEFAULT_BUCKETS.map((b) => ({ ...b, perQuincena: ({ arriendo: 750_000, servicios: 125_000, internet: 50_000 } as Record<string, number>)[b.id] ?? 0 }))
const CATS = DEFAULT_CATEGORIES.map((c) => ({ ...c, monthlyLimit: ({ arriendo: 1_500_000, servicios: 250_000, internet: 100_000 } as Record<string, number>)[c.id] ?? null }))
import { formatCOP, parseCOP, weekStart } from './money'
import type { Movement } from './types'

const mov = (p: Partial<Movement>): Movement => ({
  id: Math.random().toString(),
  date: '2026-12-10',
  amount: 0,
  type: 'gasto',
  account: 'personal',
  categoryId: null,
  method: 'Nequi',
  note: '',
  createdAt: 0,
  ...p,
})

describe('reparto de quincena', () => {
  it('separa arriendo, servicios e internet de una quincena de $1.500.000', () => {
    const { allocations, remaining } = splitQuincena(1_500_000, BUCKETS)
    expect(allocations).toEqual([
      { bucketId: 'arriendo', amount: 750_000 },
      { bucketId: 'servicios', amount: 125_000 },
      { bucketId: 'internet', amount: 50_000 },
    ])
    expect(remaining).toBe(575_000)
  })
  it('no reparte más de lo que llegó', () => {
    const { allocations, remaining } = splitQuincena(800_000, BUCKETS)
    expect(allocations.reduce((s, a) => s + a.amount, 0)).toBe(800_000)
    expect(allocations[1]).toEqual({ bucketId: 'servicios', amount: 50_000 })
    expect(remaining).toBe(0)
  })
})

describe('límites y semáforo', () => {
  it('límite semanal = mensual × 12 / 52', () => {
    expect(weeklyLimit(520_000)).toBe(120_000)
    expect(weeklyLimit(null)).toBeNull()
  })
  it('85 % es amarillo y más del 100 % es rojo', () => {
    expect(semaforo(79_000, 100_000)).toBe('verde')
    expect(semaforo(85_000, 100_000)).toBe('amarillo')
    expect(semaforo(100_000, 100_000)).toBe('amarillo')
    expect(semaforo(100_001, 100_000)).toBe('rojo')
    expect(semaforo(5_000, null)).toBe('sin')
  })
  it('advierte si los límites no caben en el salario', () => {
    const cats = CATS.map((c) => (c.id === 'mercado' ? { ...c, monthlyLimit: 1_300_000 } : c))
    const r = budgetCheck(cats, 3_000_000)
    expect(r.total).toBe(3_150_000)
    expect(r.exceeds).toBe(true)
    expect(budgetCheck(CATS, 3_000_000).exceeds).toBe(false)
  })
})

describe('indicadores', () => {
  it('calcula vivienda, ahorro, flexible y negocio', () => {
    const movs = [
      mov({ type: 'ingreso', categoryId: 'ing_salario', amount: 3_000_000 }),
      mov({ categoryId: 'arriendo', amount: 1_500_000 }),
      mov({ categoryId: 'servicios', amount: 250_000 }),
      mov({ categoryId: 'videojuegos', amount: 300_000 }),
      mov({ categoryId: 'neg_ads', account: 'negocio', amount: 200_000 }),
      mov({ type: 'ingreso', categoryId: 'ing_web', account: 'negocio', amount: 1_000_000 }),
    ]
    const txs = [{ id: 'a', bucketId: 'colchon', date: '2026-12-10', amount: 300_000, note: '' }]
    const i = monthIndicators(movs, txs, CATS, 3_000_000)
    expect(i.ingresosPersonal).toBe(3_000_000)
    expect(i.gastosPersonal).toBe(2_050_000)
    expect(i.tasaAhorro).toBeCloseTo(0.1)
    expect(i.viviendaSobreSalario).toBeCloseTo(1_750_000 / 3_000_000)
    expect(i.flexible).toBe(300_000)
    expect(i.negocioResultado).toBe(800_000)
  })
  it('días de colchón', () => {
    expect(cushionDays(1_000_000, 3_000_000)).toBe(10)
    expect(cushionDays(0, 3_000_000)).toBe(0)
  })
})

describe('formato colombiano', () => {
  it('formatea y lee pesos', () => {
    expect(formatCOP(1_500_000)).toBe('$1.500.000')
    expect(formatCOP(-15_200)).toBe('-$15.200')
    expect(parseCOP('$1.500.000')).toBe(1_500_000)
  })
  it('la semana empieza el lunes', () => {
    expect(weekStart('2026-12-06')).toBe('2026-11-30') // domingo → lunes anterior
    expect(weekStart('2026-11-30')).toBe('2026-11-30')
  })
})

describe('promedio histórico', () => {
  it('promedia solo los meses anteriores con datos', async () => {
    const { historicAverages } = await import('./budget')
    const movs = [
      mov({ date: '2026-09-05', categoryId: 'transporte', amount: 300_000 }),
      mov({ date: '2026-10-05', categoryId: 'transporte', amount: 100_000 }),
      mov({ date: '2026-12-05', categoryId: 'transporte', amount: 999_999 }),
    ]
    const h = historicAverages(movs, '2026-12')
    expect(h.months).toBe(2)
    expect(h.avg.get('transporte')).toBe(200_000)
  })
})

describe('serie del saldo', () => {
  it('acumula el saldo día a día desde el saldo inicial', () => {
    const movs = [
      mov({ date: '2026-12-02', type: 'ingreso', categoryId: 'ing_salario', amount: 1_500_000 }),
      mov({ date: '2026-12-04', categoryId: 'mercado', amount: 200_000 }),
    ]
    const s = balanceSeries(100_000, movs, '2026-12-05')
    expect(s[0]).toEqual({ date: '2026-12-01', saldo: 100_000 })
    expect(s.find((p) => p.date === '2026-12-03')?.saldo).toBe(1_600_000)
    expect(s.at(-1)).toEqual({ date: '2026-12-05', saldo: 1_400_000 })
  })
})
