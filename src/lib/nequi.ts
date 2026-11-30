// Lectura y clasificación de extractos de Nequi (texto ya extraído del PDF).
import type { Account, MovType } from './types'

export interface NequiRow {
  date: string // yyyy-mm-dd
  desc: string
  value: number // con signo: negativo = salida
  saldo: number
  key: string // huella para no importar dos veces
}

export interface ParsedStatement {
  period: { from: string; to: string } | null
  rows: NequiRow[] // en el orden del extracto (más reciente primero)
  breaks: number // filas donde el saldo no cuadra
}

const ROW = /(\d{2})\/(\d{2})\/(\d{4})[ \t]+([^\n$]+?)[ \t]+\$[ \t]?(-?[\d,]+\.\d{2})[ \t]+\$[ \t]?(-?[\d,]+\.\d{2})/g
const PERIOD = /per.odo de:\s*(\d{4})\/(\d{2})\/(\d{2})\s*a\s*(\d{4})\/(\d{2})\/(\d{2})/i
const num = (s: string) => Number(s.replace(/,/g, ''))

export function parseNequiText(text: string): ParsedStatement {
  const p = PERIOD.exec(text)
  const period = p ? { from: `${p[1]}-${p[2]}-${p[3]}`, to: `${p[4]}-${p[5]}-${p[6]}` } : null
  const rows: NequiRow[] = []
  const seen = new Map<string, number>()
  for (const m of text.matchAll(ROW)) {
    const date = `${m[3]}-${m[2]}-${m[1]}`
    const desc = m[4].replace(/\s+/g, ' ').trim()
    const value = num(m[5])
    const saldo = num(m[6])
    // Dos filas pueden ser idénticas (ej: cobro, reverso y cobro de nuevo dejan el mismo saldo):
    // se numeran para que cada una tenga su propia huella.
    const base = `${date}|${desc}|${value}|${saldo}`
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    rows.push({ date, desc, value, saldo, key: n === 1 ? base : `${base}#${n}` })
  }
  let breaks = 0
  for (let i = 0; i + 1 < rows.length; i++) {
    if (Math.abs(rows[i + 1].saldo + rows[i].value - rows[i].saldo) > 0.02) breaks++
  }
  return { period, rows, breaks }
}

/** Saldo que había antes del movimiento más antiguo del extracto. */
export function openingBalance(rows: NequiRow[]): number | null {
  if (rows.length === 0) return null
  const oldest = rows[rows.length - 1]
  return Math.round((oldest.saldo - oldest.value) * 100) / 100
}

export type Confidence = 'seguro' | 'probable' | 'revisar'

export interface Rule {
  desc: string // descripción exacta del extracto (sin importar mayúsculas)
  type: MovType
  categoryId: string | null
  account: Account
}

export interface Classified {
  type: MovType
  categoryId: string | null
  account: Account
  confidence: Confidence
  note: string
  p2p?: boolean
}

const has = (desc: string, re: RegExp) => re.test(desc)
const isTransfer = (d: string) => /^(Para |ENVIO CON BRE-B A:)/i.test(d) || /^[A-ZÁÉÍÓÚÑ]{2,3}\*\*\*/.test(d)

/** Reglas del usuario primero (por descripción exacta); luego las reglas por defecto. */
export function classify(row: NequiRow, userRules: Rule[] = []): Classified {
  const d = row.desc
  const lower = d.toLowerCase()
  for (const r of userRules) {
    if (r.desc && lower === r.desc.toLowerCase()) {
      return { type: r.type, categoryId: r.categoryId, account: r.account, confidence: 'seguro', note: d }
    }
  }
  const out = (type: MovType, categoryId: string | null, confidence: Confidence, account: Account = 'personal', note = d): Classified => ({
    type,
    categoryId,
    account,
    confidence,
    note,
  })

  if (row.value > 0) {
    if (has(d, /revers|devoluci|reembolso|^dev /i)) return out('ingreso', 'ing_otros', 'seguro', 'personal', `Reverso: ${d}`)
    if (has(d, /RECIBI POR BRE-B|^De |Recarga desde|RECARGA EN PTM|Recarga en corresponsal/i))
      return { ...out('ingreso', null, 'revisar'), p2p: true }
    return out('ingreso', null, 'revisar')
  }

  if (has(d, /GRAVAMEN/i)) return out('gasto', 'gmf', 'seguro', 'personal', '4x1000')
  if (has(d, /DLOCAL|Ebanx|G2G|STEAM|ENEBA|BATTLE|BLIZZARD|EPIC GAMES|PLAYSTATION|XBOX|NINTENDO/i)) return out('gasto', 'videojuegos', 'seguro')
  if (has(d, /KICK|TWITCH|STREAMLABS|STREAMELEMENTS/i)) return out('gasto', 'donaciones', 'seguro')
  if (has(d, /RAPPI|DIDI FOOD|IFOOD/i)) return out('gasto', 'comida', 'seguro')
  if (has(d, /VOIPRED/i)) return out('gasto', 'neg_voip', 'seguro', 'negocio')
  if (has(d, /FACEBK|META ADS|FACEBOOK/i)) return out('gasto', 'neg_ads', 'seguro', 'negocio')
  if (has(d, /SOMOS INTERNET/i)) return out('gasto', 'internet', 'seguro')
  if (has(d, /PAQUETE|RECARGA EN PTM|TIGO|CLARO|MOVISTAR|WOM/i)) return out('gasto', 'celular', 'seguro')
  if (has(d, /SISTECREDITO|ADDI|CREDITO/i)) return out('gasto', 'deudas', 'seguro')
  if (has(d, /CURSOR|ANTHROPIC|OPENAI|GOOGLE|APPLE|NETFLIX|SPOTIFY|YOUTUBE|DISNEY|PRIME/i)) return out('gasto', 'suscripciones', 'seguro')
  if (has(d, /SUPERMERCADO|\bD1\b|\bARA\b|EXITO|OLIMPICA|CARULLA|JUMBO/i)) return out('gasto', 'mercado', 'probable')
  if (has(d, /INMOBILIARIA/i)) return out('gasto', 'arriendo', 'probable')
  if (has(d, /RETIRO/i)) return out('gasto', 'otros', 'revisar', 'personal', `Retiro en efectivo: ${d}`)
  if (isTransfer(d)) {
    const a = -row.value
    if (a <= 30_000) return out('gasto', 'transporte', 'probable', 'personal', `Moto/carro probable: ${d}`)
    return out('gasto', null, 'revisar')
  }
  return out('gasto', null, 'revisar')
}

export interface Proposal {
  id: string
  date: string
  amount: number
  type: MovType
  categoryId: string | null
  account: Account
  confidence: Confidence
  note: string
  desc: string
  keys: string[] // filas del extracto que representa
}

/** Convierte filas en propuestas. Los ingresos P2P se agrupan por día. */
export function buildProposals(rows: NequiRow[], userRules: Rule[] = [], groupP2P = true): Proposal[] {
  const out: Proposal[] = []
  const p2pByDay = new Map<string, NequiRow[]>()
  for (const r of rows) {
    const c = classify(r, userRules)
    if (c.p2p && groupP2P) {
      p2pByDay.set(r.date, [...(p2pByDay.get(r.date) ?? []), r])
      continue
    }
    out.push({
      id: r.key,
      date: r.date,
      amount: Math.abs(r.value),
      type: c.type,
      categoryId: c.categoryId,
      account: c.account,
      confidence: c.confidence,
      note: c.note,
      desc: r.desc,
      keys: [r.key],
    })
  }
  for (const [date, list] of p2pByDay) {
    out.push({
      id: `p2p|${date}|${list.map((r) => r.key).join('~')}`,
      date,
      amount: Math.round(list.reduce((s, r) => s + r.value, 0) * 100) / 100,
      type: 'ingreso',
      categoryId: null,
      account: 'personal',
      confidence: 'revisar',
      note: `P2P: ${list.length} consignación(es)`,
      desc: list.map((r) => r.desc).join(' · '),
      keys: list.map((r) => r.key),
    })
  }
  return out.sort((a, b) => b.date.localeCompare(a.date))
}
