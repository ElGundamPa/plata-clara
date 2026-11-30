import { describe, expect, it } from 'vitest'
import { csvToDrafts, isDuplicate, parseCSV } from './csvImport'
import { DEFAULT_CATEGORIES } from './db'
import { toCSV } from './backup'
import type { Movement } from './types'

describe('importar CSV', () => {
  it('lee comillas, comas dentro de celdas y BOM', () => {
    expect(parseCSV('﻿a,b\r\n"x, y","di ""hola"""\r\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'di "hola"'],
    ])
    expect(parseCSV('a;b\n1;2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ])
  })
  it('convierte filas en movimientos con categoría, tipo y claves', () => {
    const csv = [
      'Fecha,Descripción,Valor (COP),Tipo,Cuenta,Categoría,Medio de pago,Confianza,Clave',
      '05/03/2026,Moto: Para X,15200,Gasto,Personal,Transporte,Nequi,seguro,2026-03-05|Para X|-15200|1000',
      '06/03/2026,P2P,"1.500.000",Ingreso,Personal,,Nequi,revisar,k1 || k2',
      '07/03/2026,Préstamo,50000,Préstamo dado,Personal,,Nequi,seguro,',
      '08/03/2026,Ads,200000,Gasto,Negocio,Negocio: Facebook Ads,Nequi,seguro,',
      '09/03/2026,Algo,abc,Gasto,Personal,,Nequi,,',
    ].join('\n')
    const r = csvToDrafts(csv, DEFAULT_CATEGORIES)
    expect(r.errors).toHaveLength(1)
    expect(r.drafts).toHaveLength(4)
    expect(r.drafts[0]).toMatchObject({ date: '2026-03-05', amount: 15200, type: 'gasto', categoryId: 'transporte', importKeys: ['2026-03-05|Para X|-15200|1000'] })
    expect(r.drafts[1]).toMatchObject({ amount: 1_500_000, type: 'ingreso', categoryId: null, importKeys: ['k1', 'k2'] })
    expect(r.drafts[2]).toMatchObject({ type: 'prestamo_dado', categoryId: null })
    expect(r.drafts[3]).toMatchObject({ account: 'negocio', categoryId: 'neg_ads' })
  })
  it('lo que exporta la app se puede volver a importar igual', () => {
    const movs: Movement[] = [
      { id: '1', date: '2026-12-01', amount: 15000, type: 'gasto', account: 'personal', categoryId: 'transporte', method: 'Nequi', note: 'Moto, centro', createdAt: 0, importKeys: ['a'] },
    ]
    const back = csvToDrafts(toCSV(movs, DEFAULT_CATEGORIES), DEFAULT_CATEGORIES)
    expect(back.errors).toEqual([])
    expect(back.drafts[0]).toMatchObject({ date: '2026-12-01', amount: 15000, categoryId: 'transporte', note: 'Moto, centro', importKeys: ['a'] })
  })
})

describe('duplicados sin clave', () => {
  it('detecta un CSV sin clave que repite movimientos ya importados de Nequi', () => {
    const existing = [{ date: '2026-06-08', amount: 180_000, note: 'Pagos con tarjeta Bancolombia', importKeys: ['2026-06-08|MI CUENTA|-180000|5000'] }]
    const r = csvToDrafts(['Fecha,Descripción,Valor (COP),Saldo Nequi después', '08/06/2026,MI CUENTA,180000,5000.00'].join('\n'), DEFAULT_CATEGORIES)
    expect(r.looksLikeExport).toBe(false)
    expect(isDuplicate(r.drafts[0], existing, new Set())).toBe(true)
    expect(isDuplicate({ ...r.drafts[0], amount: 1 }, existing, new Set())).toBe(false)
  })
})
