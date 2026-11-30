// Respaldo cifrado (AES-GCM con clave derivada por PBKDF2) y exportación a CSV.
import { db, TABLES } from './db'
import type { Category, Movement } from './types'
import { TYPE_LABEL } from './types'
import { fmtDate } from './money'

const enc = new TextEncoder()
const dec = new TextDecoder()
const ITER = 210_000

const b64 = (buf: ArrayBuffer | Uint8Array) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s)
}
const unb64 = (s: string) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0))

async function deriveKey(password: string, salt: Uint8Array) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: ITER, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export interface EncryptedBackup {
  app: 'finanzas-personales'
  v: 1
  salt: string
  iv: string
  data: string
}

export async function encryptJSON(obj: unknown, password: string): Promise<EncryptedBackup> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(password, salt)
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)))
  return { app: 'finanzas-personales', v: 1, salt: b64(salt), iv: b64(iv), data: b64(ct) }
}

export async function decryptJSON<T>(file: EncryptedBackup, password: string): Promise<T> {
  if (file?.app !== 'finanzas-personales' || file.v !== 1) throw new Error('El archivo no es un respaldo de esta app.')
  const key = await deriveKey(password, unb64(file.salt))
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(file.iv) as BufferSource }, key, unb64(file.data) as BufferSource)
    return JSON.parse(dec.decode(pt)) as T
  } catch {
    throw new Error('Contraseña incorrecta o archivo dañado.')
  }
}

type Dump = Record<(typeof TABLES)[number], unknown[]>

export async function dumpAll(): Promise<Dump> {
  const out = {} as Dump
  for (const t of TABLES) out[t] = await db.table(t).toArray()
  return out
}

export async function restoreAll(dump: Dump) {
  for (const t of TABLES) if (!Array.isArray(dump[t])) throw new Error(`Falta la tabla ${t} en el respaldo.`)
  await db.transaction('rw', TABLES.map((t) => db.table(t)), async () => {
    for (const t of TABLES) {
      await db.table(t).clear()
      await db.table(t).bulkAdd(dump[t])
    }
  })
}

export async function wipeAll() {
  await db.transaction('rw', TABLES.map((t) => db.table(t)), async () => {
    for (const t of TABLES) await db.table(t).clear()
  })
}

const csvCell = (v: string | number) => {
  const s = String(v)
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Mismas columnas que la hoja "Registro" del Excel. */
export function toCSV(movs: Movement[], cats: Category[]): string {
  const name = new Map(cats.map((c) => [c.id, c.name]))
  const head = ['Fecha', 'Descripción', 'Valor (COP)', 'Tipo', 'Cuenta', 'Categoría', 'Medio de pago', 'Clave']
  const rows = [...movs]
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt)
    .map((m) => [
      fmtDate(m.date),
      m.note,
      m.amount,
      TYPE_LABEL[m.type],
      m.account === 'personal' ? 'Personal' : 'Negocio',
      m.categoryId ? (name.get(m.categoryId) ?? '') : '',
      m.method,
      (m.importKeys ?? []).join(' || '),
    ])
  return '﻿' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')
}

export function download(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
