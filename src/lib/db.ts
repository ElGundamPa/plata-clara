import Dexie, { type EntityTable } from 'dexie'
import type { Bucket, BucketTx, Category, Challenge, Checkin, Debt, DebtTx, Movement, Pending, Project, Review, SavedPurchase, Setting, Wish } from './types'

export class FinanzasDB extends Dexie {
  movements!: EntityTable<Movement, 'id'>
  categories!: EntityTable<Category, 'id'>
  buckets!: EntityTable<Bucket, 'id'>
  bucketTxs!: EntityTable<BucketTx, 'id'>
  debts!: EntityTable<Debt, 'id'>
  debtTxs!: EntityTable<DebtTx, 'id'>
  pending!: EntityTable<Pending, 'id'>
  settings!: EntityTable<Setting, 'key'>
  savedPurchases!: EntityTable<SavedPurchase, 'id'>
  checkins!: EntityTable<Checkin, 'date'>
  reviews!: EntityTable<Review, 'weekStart'>
  challenges!: EntityTable<Challenge, 'id'>
  wishes!: EntityTable<Wish, 'id'>
  projects!: EntityTable<Project, 'id'>

  constructor(name = 'finanzas') {
    super(name)
    this.version(1).stores({
      movements: 'id, date, type, account, categoryId, debtId',
      categories: 'id, order',
      buckets: 'id, order',
      bucketTxs: 'id, bucketId, date, movementId',
      debts: 'id',
      debtTxs: 'id, debtId, movementId',
      pending: 'id, createdAt',
      settings: 'key',
    })
    this.version(2).stores({
      movements: 'id, date, type, account, categoryId, debtId, *importKeys',
    })
    this.version(3).stores({
      savedPurchases: 'id, date',
      checkins: 'date',
      reviews: 'weekStart',
      challenges: 'id, weekStart, status',
      wishes: 'id',
      projects: 'id, stage',
    })
  }
}

export const db = new FinanzasDB()

export const TABLES = [
  'movements',
  'categories',
  'buckets',
  'bucketTxs',
  'debts',
  'debtTxs',
  'pending',
  'settings',
  'savedPurchases',
  'checkins',
  'reviews',
  'challenges',
  'wishes',
  'projects',
] as const

export const uid = () => crypto.randomUUID()

const c = (
  order: number,
  id: string,
  emoji: string,
  name: string,
  kind: Category['kind'],
  extra: Partial<Category> = {},
): Category => ({
  id,
  name,
  emoji,
  kind,
  order,
  group: kind === 'ingreso' ? 'ingreso' : 'gasto',
  account: kind === 'negocio' ? 'negocio' : 'personal',
  monthlyLimit: null,
  ...extra,
})

// Sin cifras personales en el código: los valores se configuran en la primera apertura.
export const DEFAULT_CATEGORIES: Category[] = [
  c(1, 'arriendo', '🏠', 'Arriendo', 'fijo', { bucketId: 'arriendo' }),
  c(2, 'servicios', '💡', 'Servicios EPM', 'fijo', { bucketId: 'servicios' }),
  c(3, 'internet', '📶', 'Internet', 'fijo', { bucketId: 'internet' }),
  c(4, 'celular', '📱', 'Celular', 'fijo'),
  c(5, 'mercado', '🛒', 'Mercado', 'necesario'),
  c(6, 'aseo', '🧴', 'Aseo y cuidado personal', 'necesario'),
  c(7, 'transporte', '🛵', 'Transporte', 'necesario', { alert: 'transporte' }),
  c(8, 'salud', '💊', 'Salud', 'necesario'),
  c(9, 'comida', '🍔', 'Comida fuera y domicilios', 'flexible'),
  c(10, 'salidas', '🍻', 'Salidas y vida social', 'flexible'),
  c(11, 'videojuegos', '🎮', 'Videojuegos', 'flexible', { alert: 'impulso' }),
  c(12, 'donaciones', '🎥', 'Donaciones a streamers', 'flexible', { alert: 'impulso' }),
  c(13, 'suscripciones', '🔁', 'Suscripciones y apps', 'flexible'),
  c(14, 'ropa', '👕', 'Ropa', 'flexible'),
  c(15, 'regalos', '🎁', 'Regalos y préstamos a otros', 'flexible'),
  c(16, 'deudas', '💳', 'Deudas (cuotas)', 'obligacion'),
  c(17, 'imprevistos', '⚠️', 'Imprevistos', 'necesario'),
  c(18, 'otros', '📦', 'Otros', 'flexible'),
  c(19, 'gmf', '🏛️', '4x1000 (impuesto)', 'necesario'),
  c(30, 'neg_ads', '📣', 'Negocio: Facebook Ads', 'negocio'),
  c(31, 'neg_voip', '☎️', 'Negocio: Minutos VoIP', 'negocio'),
  c(32, 'neg_otros', '🧰', 'Negocio: Otros gastos', 'negocio'),
  c(50, 'ing_salario', '💼', 'Salario', 'ingreso'),
  c(51, 'ing_porcentaje', '📈', 'Porcentaje variable (USD)', 'ingreso'),
  c(52, 'ing_web', '🌐', 'Páginas web', 'ingreso', { account: 'negocio' }),
  c(53, 'ing_trafficker', '🎯', 'Trafficker', 'ingreso', { account: 'negocio' }),
  c(54, 'ing_minutos', '📞', 'Minutos VoIP', 'ingreso', { account: 'negocio' }),
  c(55, 'ing_otros', '➕', 'Otros ingresos', 'ingreso'),
]

export const DEFAULT_BUCKETS: Bucket[] = [
  { id: 'arriendo', name: 'Arriendo', emoji: '🏠', kind: 'fijo', perQuincena: 0, goal: null, order: 1 },
  { id: 'servicios', name: 'Servicios', emoji: '💡', kind: 'fijo', perQuincena: 0, goal: null, order: 2 },
  { id: 'internet', name: 'Internet', emoji: '📶', kind: 'fijo', perQuincena: 0, goal: null, order: 3 },
  { id: 'colchon', name: 'Colchón de salario', emoji: '🛟', kind: 'ahorro', perQuincena: 0, goal: null, order: 4 },
  { id: 'emergencia', name: 'Fondo de emergencia', emoji: '🚨', kind: 'ahorro', perQuincena: 0, goal: null, order: 5 },
  { id: 'metas', name: 'Metas', emoji: '🎯', kind: 'ahorro', perQuincena: 0, goal: null, order: 6 },
  { id: 'premios', name: 'Premios (plata sin culpa)', emoji: '🏆', kind: 'ahorro', perQuincena: 0, goal: null, order: 7 },
]

/** Bolsillos que cuentan como ahorro "de verdad" (el de premios es para gastar). */
export const SAVINGS_BUCKETS = ['colchon', 'emergencia', 'metas']

export const DEFAULT_SETTINGS: Record<string, unknown> = {
  reglas: [],
  saldoInicial: 0,
  salarioFijo: 0, // se configura en la primera apertura
  maxViajesDia: 2,
  modoSerio: false,
  premioPct: 0.15, // parte de la plata salvada que se libera como premio
  repartoExtra: { colchon: 50, metas: 30, libre: 20 }, // % del ingreso extra
  metaViviendaPct: 0.4,
  socioPct: 0.5, // parte del socio en el negocio de minutos
  dificultad: {}, // factor por plantilla de reto
}

export async function seedIfEmpty(d: FinanzasDB = db) {
  await d.transaction('rw', d.categories, d.buckets, d.settings, async () => {
    // Agrega categorías nuevas de versiones posteriores sin tocar las que el usuario ya editó
    const have = new Set(await d.categories.toCollection().primaryKeys())
    const missing = DEFAULT_CATEGORIES.filter((x) => !have.has(x.id))
    if (missing.length) await d.categories.bulkAdd(missing)
    const haveB = new Set(await d.buckets.toCollection().primaryKeys())
    const missingB = DEFAULT_BUCKETS.filter((x) => !haveB.has(x.id))
    if (missingB.length) await d.buckets.bulkAdd(missingB)
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
      if (!(await d.settings.get(key))) await d.settings.put({ key, value })
    }
  })
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const s = await db.settings.get(key)
  return (s?.value as T) ?? fallback
}

export async function setSetting(key: string, value: unknown) {
  await db.settings.put({ key, value })
}

export interface SetupValues {
  salario: number
  arriendo: number
  servicios: number
  internet: number
  saldo: number
}

/** Configuración inicial: límites fijos, reparto por quincena y metas de ahorro. */
export async function applySetup(v: SetupValues) {
  await db.transaction('rw', db.categories, db.buckets, db.settings, async () => {
    await db.settings.bulkPut([
      { key: 'salarioFijo', value: v.salario },
      { key: 'saldoInicial', value: v.saldo },
      { key: 'configurado', value: true },
    ])
    for (const [id, monthly] of [
      ['arriendo', v.arriendo],
      ['servicios', v.servicios],
      ['internet', v.internet],
    ] as const) {
      await db.categories.update(id, { monthlyLimit: monthly || null })
      await db.buckets.update(id, { perQuincena: Math.round(monthly / 2) })
    }
    await db.buckets.update('colchon', { goal: v.salario || null })
    await db.buckets.update('emergencia', { goal: v.salario ? v.salario * 3 : null })
  })
}
