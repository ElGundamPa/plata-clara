import { describe, expect, it } from 'vitest'
import { DEFAULT_CATEGORIES } from './db'
import {
  accountResults,
  byCategory,
  byWeekday,
  inRange,
  insights,
  leaks,
  longDay,
  monthlySeries,
  mostExpensiveDay,
  periodRange,
  previousRange,
  topNotes,
  totals,
  uncategorizedCount,
  variation,
  weekdayIndex,
} from './analysis'
import type { BucketTx, Movement } from './types'

const CATS = DEFAULT_CATEGORIES

let n = 0
const mov = (p: Partial<Movement>): Movement => ({
  id: String(n++),
  date: '2026-11-10',
  amount: 0,
  type: 'gasto',
  account: 'personal',
  categoryId: null,
  method: 'Nequi',
  note: '',
  createdAt: new Date(2026, 10, 10, 12).getTime(),
  ...p,
})
const btx = (p: Partial<BucketTx>): BucketTx => ({ id: String(n++), bucketId: 'colchon', date: '2026-11-10', amount: 0, note: '', ...p })

describe('periodRange y previousRange', () => {
  it('este mes va del 1 a hoy y se compara con los mismos días del mes anterior', () => {
    const r = periodRange('mes', '2026-11-15')
    expect(r).toEqual({ start: '2026-11-01', end: '2026-11-15', months: 1 })
    expect(previousRange(r)).toEqual({ start: '2026-10-01', end: '2026-10-15', months: 1 })
  })

  it('si hoy es fin de mes, el anterior también termina en su último día', () => {
    expect(previousRange(periodRange('mes', '2026-11-30'))).toEqual({ start: '2026-10-01', end: '2026-10-31', months: 1 })
    expect(previousRange(periodRange('mes', '2026-03-31'))).toEqual({ start: '2026-02-01', end: '2026-02-28', months: 1 })
  })

  it('mes anterior es el mes completo y se compara con el mes antes de ese', () => {
    const r = periodRange('mes_anterior', '2026-03-10')
    expect(r).toEqual({ start: '2026-02-01', end: '2026-02-28', months: 1 })
    expect(previousRange(r)).toEqual({ start: '2026-01-01', end: '2026-01-31', months: 1 })
  })

  it('3 y 6 meses incluyen el mes actual y cruzan el año', () => {
    const r3 = periodRange('3m', '2026-11-15')
    expect(r3).toEqual({ start: '2026-09-01', end: '2026-11-15', months: 3 })
    expect(previousRange(r3)).toEqual({ start: '2026-06-01', end: '2026-08-15', months: 3 })
    expect(periodRange('6m', '2026-02-10')).toEqual({ start: '2025-09-01', end: '2026-02-10', months: 6 })
  })

  it('este año va del 1 de enero a hoy y se compara con el año anterior', () => {
    const r = periodRange('anio', '2026-11-15')
    expect(r).toEqual({ start: '2026-01-01', end: '2026-11-15', months: 12 })
    expect(previousRange(r)).toEqual({ start: '2025-01-01', end: '2025-11-15', months: 12 })
  })

  it('inRange incluye ambos extremos', () => {
    const r = periodRange('mes', '2026-11-15')
    const xs = [mov({ date: '2026-10-31' }), mov({ date: '2026-11-01' }), mov({ date: '2026-11-15' }), mov({ date: '2026-11-16' })]
    expect(inRange(xs, r).map((m) => m.date)).toEqual(['2026-11-01', '2026-11-15'])
  })
})

describe('totals y variation', () => {
  it('usa el efecto en la plata y calcula la tasa de ahorro sobre los ingresos', () => {
    const t = totals(
      [
        mov({ type: 'ingreso', amount: 2_000_000, categoryId: 'ing_salario' }),
        mov({ type: 'prestamo_recibido', amount: 100_000 }),
        mov({ type: 'gasto', amount: 500_000, categoryId: 'mercado' }),
        mov({ type: 'pago_deuda', amount: 200_000 }),
        mov({ type: 'ahorro', amount: 300_000 }),
        mov({ type: 'propio', amount: 999_999 }),
      ],
      [btx({ amount: 200_000 }), btx({ bucketId: 'metas', amount: 100_000 }), btx({ bucketId: 'premios', amount: 50_000 }), btx({ amount: -80_000 })],
    )
    expect(t.entro).toBe(2_100_000)
    expect(t.salio).toBe(700_000)
    expect(t.neto).toBe(1_400_000)
    expect(t.ingresos).toBe(2_000_000)
    expect(t.gastos).toBe(500_000)
    expect(t.ahorro).toBe(300_000)
    expect(t.tasaAhorro).toBeCloseTo(0.15)
  })

  it('sin ingresos no hay tasa de ahorro', () => {
    expect(totals([mov({ amount: 10 })], []).tasaAhorro).toBeNull()
  })

  it('variation es relativa y null sin base', () => {
    expect(variation(120, 100)).toBeCloseTo(0.2)
    expect(variation(50, 100)).toBeCloseTo(-0.5)
    expect(variation(-50, -100)).toBeCloseTo(0.5)
    expect(variation(10, 0)).toBeNull()
  })
})

describe('byCategory', () => {
  it('ordena de mayor a menor, calcula la participación y la variación', () => {
    const cur = [
      mov({ categoryId: 'comida', amount: 300 }),
      mov({ categoryId: 'comida', amount: 100 }),
      mov({ categoryId: 'transporte', amount: 500 }),
      mov({ categoryId: null, amount: 100 }),
      mov({ type: 'ingreso', categoryId: 'ing_salario', amount: 9999 }),
    ]
    const prev = [mov({ categoryId: 'comida', amount: 200 })]
    const rows = byCategory(cur, prev, CATS)
    expect(rows.map((r) => r.id)).toEqual(['transporte', 'comida', null])
    expect(rows[0].name).toBe('Transporte')
    expect(rows[0].share).toBeCloseTo(0.5)
    expect(rows[0].delta).toBeNull()
    expect(rows[1].amount).toBe(400)
    expect(rows[1].prev).toBe(200)
    expect(rows[1].delta).toBeCloseTo(1)
    expect(rows[2].name).toBe('Sin categoría')
    expect(rows.reduce((s, r) => s + r.share, 0)).toBeCloseTo(1)
  })

  it('sin gastos devuelve una lista vacía', () => {
    expect(byCategory([], [], CATS)).toEqual([])
  })
})

describe('byWeekday', () => {
  it('la semana empieza el lunes y solo cuenta gastos', () => {
    expect(weekdayIndex('2026-11-16')).toBe(0) // lunes
    expect(weekdayIndex('2026-11-15')).toBe(6) // domingo
    const w = byWeekday([
      mov({ date: '2026-11-16', amount: 100 }),
      mov({ date: '2026-11-23', amount: 50 }),
      mov({ date: '2026-11-14', amount: 70 }),
      mov({ date: '2026-11-14', amount: 1000, type: 'ingreso' }),
    ])
    expect(w).toHaveLength(7)
    expect(w[0]).toMatchObject({ label: 'Lun', total: 150, count: 2 })
    expect(w[5]).toMatchObject({ label: 'Sáb', total: 70, count: 1 })
    expect(w[6].total).toBe(0)
  })
})

describe('topNotes', () => {
  it('agrupa sin distinguir mayúsculas ni espacios, ignora vacíos y limita a n', () => {
    const xs = [
      mov({ note: 'Tienda Don Pepe', amount: 100 }),
      mov({ note: '  tienda  don pepe ', amount: 50 }),
      mov({ note: 'Rappi', amount: 120 }),
      mov({ note: '', amount: 999 }),
      mov({ note: 'Salario', amount: 5000, type: 'ingreso' }),
      ...Array.from({ length: 10 }, (_, i) => mov({ note: `Comercio ${i}`, amount: 10 + i })),
    ]
    const top = topNotes(xs)
    expect(top).toHaveLength(8)
    expect(top[0]).toEqual({ note: 'Tienda Don Pepe', total: 150, count: 2 })
    expect(top[1].note).toBe('Rappi')
    expect(top.some((t) => t.note === 'Salario')).toBe(false)
    expect(topNotes(xs, 2)).toHaveLength(2)
  })
})

describe('monthlySeries', () => {
  it('devuelve los últimos meses en orden, con ceros donde no hay datos', () => {
    const s = monthlySeries(
      [
        mov({ date: '2026-11-02', type: 'ingreso', amount: 1000 }),
        mov({ date: '2026-11-03', amount: 300 }),
        mov({ date: '2026-07-03', amount: 40 }),
        mov({ date: '2026-01-03', amount: 99 }), // fuera de la ventana
      ],
      '2026-11',
    )
    expect(s.map((r) => r.month)).toEqual(['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'])
    expect(s[5]).toMatchObject({ label: 'nov', entradas: 1000, salidas: 300 })
    expect(s[1].salidas).toBe(40)
    expect(s[0]).toMatchObject({ entradas: 0, salidas: 0 })
  })

  it('cruza el cambio de año', () => {
    expect(monthlySeries([], '2026-02', 3).map((r) => r.month)).toEqual(['2025-12', '2026-01', '2026-02'])
  })
})

describe('días, cuentas y sin categoría', () => {
  it('encuentra el día más caro', () => {
    expect(mostExpensiveDay([])).toBeNull()
    const d = mostExpensiveDay([mov({ date: '2026-11-14', amount: 60 }), mov({ date: '2026-11-14', amount: 60 }), mov({ date: '2026-11-20', amount: 100 })])
    expect(d).toEqual({ date: '2026-11-14', total: 120 })
    expect(longDay('2026-11-14')).toBe('sábado 14 de noviembre')
  })

  it('cuenta gastos e ingresos sin categoría', () => {
    expect(
      uncategorizedCount([mov({}), mov({ type: 'ingreso' }), mov({ type: 'ahorro' }), mov({ categoryId: 'comida' })]),
    ).toBe(2)
  })

  it('separa lo personal de los negocios', () => {
    const r = accountResults([
      mov({ account: 'negocio', type: 'ingreso', amount: 500 }),
      mov({ account: 'negocio', type: 'gasto', amount: 700 }),
      mov({ type: 'ingreso', amount: 1000 }),
      mov({ type: 'gasto', amount: 400 }),
    ])
    expect(r.personal).toEqual({ ingresos: 1000, gastos: 400, resultado: 600 })
    expect(r.negocio.resultado).toBe(-200)
  })
})

describe('leaks', () => {
  it('compara las categorías vigiladas con el promedio de los meses anteriores', () => {
    const all = [
      mov({ date: '2026-09-05', categoryId: 'transporte', amount: 100 }),
      mov({ date: '2026-10-05', categoryId: 'transporte', amount: 300 }),
      mov({ date: '2026-11-05', categoryId: 'transporte', amount: 250 }),
      mov({ date: '2026-11-05', categoryId: 'mercado', amount: 9999 }),
    ]
    const r = leaks(all, periodRange('mes', '2026-11-15'), CATS)
    expect(r.months).toBe(2)
    expect(r.rows).toEqual([{ id: 'transporte', name: 'Transporte', now: 250, avg: 200, light: 'rojo' }])
  })

  it('sin historia no hay filas', () => {
    expect(leaks([mov({ categoryId: 'comida', amount: 10 })], periodRange('mes', '2026-11-15'), CATS)).toEqual({ months: 0, rows: [] })
  })
})

describe('insights', () => {
  it('describe el periodo en lenguaje claro', () => {
    const cur = [
      mov({ date: '2026-11-14', categoryId: 'videojuegos', amount: 230 }),
      mov({ date: '2026-11-10', categoryId: 'mercado', amount: 170 }),
      mov({ date: '2026-11-11', categoryId: null, amount: 600 }),
      mov({ date: '2026-11-12', type: 'ingreso', categoryId: null, amount: 50 }),
    ]
    const prev = [mov({ date: '2026-10-10', categoryId: 'mercado', amount: 1250 })]
    const texts = insights(cur, prev, CATS).map((i) => i.text)
    expect(texts).toEqual([
      'Tu mayor gasto fue Videojuegos: 23 % del total.',
      'Gastaste 20 % menos que el periodo anterior.',
      'Tu día más caro fue el miércoles 11 de noviembre.',
      'Tienes 2 movimientos sin categoría: clasifícalos para afinar el análisis.',
    ])
  })

  it('marca como alerta cuando se gasta más', () => {
    const out = insights([mov({ categoryId: 'comida', amount: 150 })], [mov({ categoryId: 'comida', amount: 100 })], CATS)
    expect(out.find((i) => i.text.startsWith('Gastaste'))).toEqual({ tone: 'warn', text: 'Gastaste 50 % más que el periodo anterior.' })
  })

  it('sin movimientos lo dice', () => {
    expect(insights([], [], CATS)).toEqual([{ tone: 'info', text: 'Todavía no hay movimientos en este periodo.' }])
  })
})
