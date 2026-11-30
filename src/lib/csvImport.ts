// Importa movimientos desde un CSV con las columnas de la exportación de la app
// (Fecha, Descripción, Valor (COP), Tipo, Cuenta, Categoría, Medio de pago[, Confianza][, Clave]).
import type { Draft } from './actions'
import type { Category, Method, MovType } from './types'
import { TYPE_LABEL } from './types'

/** Parser CSV mínimo con comillas dobles, comas o punto y coma, y BOM. */
export function parseCSV(text: string): string[][] {
  const t = text.replace(/^﻿/, '')
  const firstLine = t.slice(0, t.indexOf('\n') === -1 ? t.length : t.indexOf('\n'))
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ','
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]
    if (quoted) {
      if (ch === '"' && t[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === sep) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++
      row.push(cell)
      if (row.some((c) => c.trim() !== '')) rows.push(row)
      row = []
      cell = ''
    } else cell += ch
  }
  row.push(cell)
  if (row.some((c) => c.trim() !== '')) rows.push(row)
  return rows
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()

export interface CsvResult {
  drafts: Draft[]
  errors: { line: number; message: string }[]
  /** false si el archivo no trae Tipo o Clave: probablemente no es una exportación de Plata Clara */
  looksLikeExport: boolean
}

export function csvToDrafts(text: string, categories: Category[]): CsvResult {
  const rows = parseCSV(text)
  const errors: CsvResult['errors'] = []
  if (rows.length === 0) return { drafts: [], errors: [{ line: 1, message: 'El archivo está vacío.' }], looksLikeExport: false }
  const head = rows[0].map(norm)
  const col = (...names: string[]) => head.findIndex((h) => names.some((n) => h.startsWith(n)))
  const iDate = col('fecha')
  const iDesc = col('descripcion', 'nota')
  const iVal = col('valor', 'monto')
  const iType = col('tipo')
  const iAcc = col('cuenta')
  const iCat = col('categoria')
  const iMethod = col('medio')
  const iKey = col('clave')
  if (iDate < 0 || iVal < 0) return { drafts: [], errors: [{ line: 1, message: 'Faltan las columnas Fecha y Valor.' }], looksLikeExport: false }

  const typeByLabel = new Map(Object.entries(TYPE_LABEL).map(([k, v]) => [norm(v), k as MovType]))
  const catByName = new Map(categories.map((c) => [norm(c.name), c]))
  const drafts: Draft[] = []

  rows.slice(1).forEach((r, idx) => {
    const line = idx + 2
    const get = (i: number) => (i >= 0 ? (r[i] ?? '').trim() : '')
    const m = get(iDate).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/) ?? get(iDate).match(/^(\d{4})-(\d{2})-(\d{2})$/)
    if (!m) return errors.push({ line, message: `Fecha inválida: "${get(iDate)}"` })
    const date = m[0].includes('/') ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : m[0]
    const raw = get(iVal).replace(/[$\s]/g, '')
    // admite 15000, 15000.5, 15.000 y 15.000,50
    const value = /,\d{1,2}$/.test(raw) ? Number(raw.replace(/\./g, '').replace(',', '.')) : /^\d{1,3}(\.\d{3})+$/.test(raw) ? Number(raw.replace(/\./g, '')) : Number(raw)
    if (!Number.isFinite(value) || value === 0) return errors.push({ line, message: `Valor inválido: "${get(iVal)}"` })
    const type = typeByLabel.get(norm(get(iType) || 'Gasto'))
    if (!type) return errors.push({ line, message: `Tipo desconocido: "${get(iType)}"` })
    const catName = get(iCat)
    const cat = catName ? catByName.get(norm(catName)) : undefined
    if (catName && !cat) return errors.push({ line, message: `Categoría desconocida: "${catName}"` })
    const account = norm(get(iAcc)) === 'negocio' ? 'negocio' : cat?.account ?? 'personal'
    const method = (['Nequi', 'Binance', 'Efectivo', 'Otro'].find((x) => norm(x) === norm(get(iMethod))) ?? 'Nequi') as Method
    const keys = get(iKey)
      .split('||')
      .map((k) => k.trim())
      .filter(Boolean)
    drafts.push({
      date,
      amount: Math.abs(value),
      type,
      account,
      categoryId: type === 'gasto' || type === 'ingreso' ? cat?.id ?? null : null,
      method,
      note: get(iDesc),
      ...(keys.length ? { importKeys: keys } : {}),
    })
  })
  return { drafts, errors, looksLikeExport: iType >= 0 && iKey >= 0 }
}

/**
 * ¿Este movimiento ya está en la app? Con clave, por la clave. Sin clave, por fecha + valor + descripción
 * (también contra la descripción original de Nequi guardada en la clave).
 */
export function isDuplicate(d: Draft, existing: { date: string; amount: number; note: string; importKeys?: string[] }[], importedKeys: Set<string>): boolean {
  if (d.importKeys?.length) return d.importKeys.some((k) => importedKeys.has(k))
  const note = norm(d.note)
  return existing.some(
    (m) =>
      m.date === d.date &&
      Math.abs(m.amount - d.amount) < 0.01 &&
      (norm(m.note) === note || (m.importKeys ?? []).some((k) => norm(k.split('|')[1] ?? '') === note)),
  )
}
