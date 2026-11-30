export type MovType =
  | 'gasto'
  | 'ingreso'
  | 'ahorro'
  | 'propio'
  | 'prestamo_dado'
  | 'prestamo_recibido'
  | 'pago_deuda'
  | 'cobro_prestamo'

export type Account = 'personal' | 'negocio'
export type Method = 'Nequi' | 'Binance' | 'Efectivo' | 'Otro'

export interface Movement {
  id: string
  date: string // yyyy-mm-dd
  amount: number // siempre positivo, COP
  type: MovType
  account: Account
  categoryId: string | null
  method: Method
  note: string
  createdAt: number
  usdt?: number // ventas P2P
  bucketId?: string // ahorro: a qué bolsillo
  debtId?: string
  importKeys?: string[] // filas del extracto de Nequi que originaron este movimiento
}

export type CatKind = 'fijo' | 'necesario' | 'flexible' | 'obligacion' | 'negocio' | 'ingreso'

export interface Category {
  id: string
  name: string
  emoji: string
  group: 'gasto' | 'ingreso'
  account: Account
  kind: CatKind
  monthlyLimit: number | null
  bucketId?: string // si se paga desde un bolsillo
  alert?: 'impulso' | 'transporte'
  order: number
}

export interface Bucket {
  id: string
  name: string
  emoji: string
  kind: 'fijo' | 'ahorro'
  perQuincena: number
  goal: number | null
  order: number
  // Candado (mecanismo de compromiso)
  lockUntil?: string | null // yyyy-mm-dd
  lockUntilGoal?: boolean
  unlockRequest?: { at: number; reason: string } | null
}

export interface BucketTx {
  id: string
  bucketId: string
  date: string
  amount: number // + aporte, - retiro
  note: string
  movementId?: string
}

export interface Debt {
  id: string
  direction: 'debo' | 'me_deben'
  person: string
  total: number
  installment: number | null
  note: string
  createdAt: number
  closed: boolean
}

export interface DebtTx {
  id: string
  debtId: string
  date: string
  amount: number
  movementId?: string
}

export interface Pending {
  id: string
  createdAt: number
  draft: Omit<Movement, 'id' | 'createdAt'>
}

export interface Setting {
  key: string
  value: unknown
}

export const TYPE_LABEL: Record<MovType, string> = {
  gasto: 'Gasto',
  ingreso: 'Ingreso',
  ahorro: 'Ahorro',
  propio: 'Movimiento propio',
  prestamo_dado: 'Préstamo dado',
  prestamo_recibido: 'Préstamo recibido',
  pago_deuda: 'Pago de deuda',
  cobro_prestamo: 'Me pagaron un préstamo',
}

/** Compra que estaba en pausa de 24 h y el usuario decidió no hacer. */
export interface SavedPurchase {
  id: string
  date: string
  amount: number
  categoryId: string | null
  note: string
}

/** Día marcado como "hoy no gasté nada". */
export interface Checkin {
  date: string
}

/** Revisión del domingo completada. */
export interface Review {
  weekStart: string // lunes de la semana revisada
  doneAt: number
  goal: string
}

export type ChallengeKind = 'max_spend' | 'zero_spend' | 'max_count' | 'log_days' | 'save' | 'quotes'

export interface Challenge {
  id: string
  weekStart: string
  templateId: string
  kind: ChallengeKind
  categoryId: string | null
  target: number
  title: string
  baseline: number // promedio semanal usado para calcular la meta (0 si no aplica)
  status: 'propuesto' | 'activo' | 'ganado' | 'perdido' | 'descartado'
  reward: number // plata liberada al bolsillo de premios
  xp: number
  closedAt?: number
}

export interface Wish {
  id: string
  name: string
  price: number
  categoryId: string | null
  createdAt: number
  boughtAt?: number | null
}

export type Stage = 'prospecto' | 'cotizado' | 'anticipo' | 'entregado' | 'cobrado' | 'perdido'

export interface Project {
  id: string
  client: string
  name: string
  value: number
  advance: number // anticipo recibido
  hours: number
  stage: Stage
  stageDates: Partial<Record<Stage, string>>
  createdAt: number
}
