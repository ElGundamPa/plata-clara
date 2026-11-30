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
