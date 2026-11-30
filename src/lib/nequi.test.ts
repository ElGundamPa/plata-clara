import { describe, expect, it } from 'vitest'
import { buildProposals, classify, openingBalance, parseNequiText, type NequiRow } from './nequi'

// Texto con la misma forma que produce pdf.js con un extracto de Nequi (datos inventados).
const TEXT = `Extracto de cuenta de ahorro de:
Estado de cuenta para el período de: 2026/12/01 a 2026/12/31
Fecha del movimiento Descripción Valor Saldo
03/12/2026 Para PERSONA UNO $-15,200.00 $1,234,800.00
03/12/2026 COMPRA PSE EN DLOCAL $-250,000.00 $1,250,000.00
02/12/2026 RECIBI POR BRE-B DE: COMPRADOR A $900,000.00 $1,500,000.00
02/12/2026 De COMPRADOR B $500,000.00 $600,000.00
01/12/2026 GRAVAMEN AL MOVIMIENTO $-400.00 $100,000.00
01/12/2026 PAGO EN QR BRE-B: BAR X $-80,000.00 $100,400.00
`

describe('lectura del extracto', () => {
  it('lee periodo, filas y valida el saldo', () => {
    const p = parseNequiText(TEXT)
    expect(p.period).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(p.rows).toHaveLength(6)
    expect(p.rows[0]).toMatchObject({ date: '2026-12-03', desc: 'Para PERSONA UNO', value: -15200, saldo: 1234800 })
    expect(p.breaks).toBe(0)
    expect(openingBalance(p.rows)).toBe(180400)
  })
  it('filas idénticas reciben huellas distintas', () => {
    const t = `02/12/2026 COMPRA EN SERVICIO X $-3,257.22 $10,000.00
02/12/2026 REVERSO COMPRA EN SERVICIO X $3,257.22 $13,257.22
02/12/2026 COMPRA EN SERVICIO X $-3,257.22 $10,000.00
`
    const rows = parseNequiText(t).rows
    expect(new Set(rows.map((r) => r.key)).size).toBe(3)
    expect(buildProposals(rows).reduce((s, p) => s + (p.type === 'ingreso' ? p.amount : -p.amount), 0)).toBeCloseTo(-3257.22)
  })
  it('detecta cuando el saldo no cuadra', () => {
    const broken = TEXT.replace('$1,250,000.00', '$1,250,500.00')
    expect(parseNequiText(broken).breaks).toBeGreaterThan(0)
  })
})

const row = (desc: string, value: number): NequiRow => ({ date: '2026-12-01', desc, value, saldo: 0, key: desc + value })

describe('clasificación', () => {
  it('aplica las reglas por defecto', () => {
    expect(classify(row('COMPRA PSE EN DLOCAL', -500000))).toMatchObject({ categoryId: 'videojuegos', confidence: 'seguro' })
    expect(classify(row('COMPRA EN KICK GIFTED SUBS', -19003))).toMatchObject({ categoryId: 'donaciones' })
    expect(classify(row('WOMPI_RAPPI', -40000))).toMatchObject({ categoryId: 'comida' })
    expect(classify(row('VOIPRED SAS', -1000000))).toMatchObject({ categoryId: 'neg_voip', account: 'negocio' })
    expect(classify(row('COMPRA EN FACEBK', -250000))).toMatchObject({ categoryId: 'neg_ads', account: 'negocio' })
    expect(classify(row('GRAVAMEN AL MOVIMIENTO', -400))).toMatchObject({ categoryId: 'gmf' })
    expect(classify(row('Para PERSONA', -18900))).toMatchObject({ categoryId: 'transporte', confidence: 'probable' })
    expect(classify(row('Para PERSONA', -500000))).toMatchObject({ categoryId: null, confidence: 'revisar' })
    expect(classify(row('JUA*** CAM***', -20000))).toMatchObject({ categoryId: 'transporte' })
    expect(classify(row('RECIBI POR BRE-B DE: Coloca', 1260786))).toMatchObject({ type: 'ingreso', p2p: true })
    expect(classify(row('REVERSO COMPRA EN ENEBA', 104928))).toMatchObject({ type: 'ingreso', categoryId: 'ing_otros' })
  })
  it('las reglas del usuario van primero y por descripción exacta', () => {
    const rules = [{ desc: 'PAGO EN QR BRE-B: BAR X', type: 'gasto' as const, categoryId: 'salidas', account: 'personal' as const }]
    expect(classify(row('PAGO EN QR BRE-B: BAR X', -80000), rules)).toMatchObject({ categoryId: 'salidas', confidence: 'seguro' })
    expect(classify(row('PAGO EN QR BRE-B: BAR XY', -80000), rules)).toMatchObject({ categoryId: null })
  })
})

describe('propuestas', () => {
  it('agrupa los ingresos P2P de cada día en uno solo', () => {
    const props = buildProposals(parseNequiText(TEXT).rows)
    const p2p = props.filter((p) => p.note.startsWith('P2P'))
    expect(p2p).toHaveLength(1)
    expect(p2p[0]).toMatchObject({ date: '2026-12-02', amount: 1400000, type: 'ingreso', keys: expect.any(Array) })
    expect(p2p[0].keys).toHaveLength(2)
    expect(props).toHaveLength(5)
  })
  it('sin agrupar, cada consignación es una propuesta', () => {
    expect(buildProposals(parseNequiText(TEXT).rows, [], false)).toHaveLength(6)
  })
})
