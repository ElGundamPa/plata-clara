import { useEffect, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './lib/db'
import { formatCOP, parseCOP } from './lib/money'
import type { Light } from './lib/budget'

/** Todos los datos, en vivo. La app es de un solo usuario y los volúmenes son pequeños. */
export function useData() {
  const movements = useLiveQuery(() => db.movements.toArray(), [], undefined)
  const categories = useLiveQuery(() => db.categories.orderBy('order').toArray(), [], undefined)
  const buckets = useLiveQuery(() => db.buckets.orderBy('order').toArray(), [], undefined)
  const bucketTxs = useLiveQuery(() => db.bucketTxs.toArray(), [], undefined)
  const debts = useLiveQuery(() => db.debts.toArray(), [], undefined)
  const debtTxs = useLiveQuery(() => db.debtTxs.toArray(), [], undefined)
  const pending = useLiveQuery(() => db.pending.toArray(), [], undefined)
  const settingsArr = useLiveQuery(() => db.settings.toArray(), [], undefined)
  if (!movements || !categories || !buckets || !bucketTxs || !debts || !debtTxs || !pending || !settingsArr) return null
  const settings = Object.fromEntries(settingsArr.map((s) => [s.key, s.value])) as Record<string, unknown>
  return {
    movements,
    categories,
    buckets,
    bucketTxs,
    debts,
    debtTxs,
    pending,
    settings,
    salarioFijo: Number(settings.salarioFijo ?? 0),
    saldoInicial: Number(settings.saldoInicial ?? 0),
    maxViajesDia: Number(settings.maxViajesDia ?? 2),
  }
}
export type Data = NonNullable<ReturnType<typeof useData>>

export function Card({ title, children, right }: { title?: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
      {title && (
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-600 dark:text-slate-300">{title}</h2>
          {right}
        </div>
      )}
      {children}
    </section>
  )
}

export function Money({ value, className = '' }: { value: number; className?: string }) {
  return <span className={`tabular-nums ${className}`}>{formatCOP(value)}</span>
}

const LIGHT: Record<Light, { cls: string; label: string }> = {
  verde: { cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200', label: 'Verde' },
  amarillo: { cls: 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200', label: 'Amarillo' },
  rojo: { cls: 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200', label: 'Rojo' },
  sin: { cls: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400', label: 'Sin límite' },
}

export function LightBadge({ light }: { light: Light }) {
  const l = LIGHT[light]
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${l.cls}`}>{l.label}</span>
}

export const BAR: Record<Light, string> = {
  verde: 'bg-emerald-500',
  amarillo: 'bg-amber-500',
  rojo: 'bg-red-500',
  sin: 'bg-slate-400',
}

export function Progress({ value, max, light = 'verde' }: { value: number; max: number; light?: Light }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
      <div className={`h-full rounded-full ${BAR[light]}`} style={{ width: `${pct}%` }} />
    </div>
  )
}

/** Campo de dinero con formato $1.500.000 mientras se escribe. */
export function MoneyInput({
  value,
  onChange,
  autoFocus,
  big,
  label,
}: {
  value: number
  onChange: (n: number) => void
  autoFocus?: boolean
  big?: boolean
  label?: string
}) {
  return (
    <input
      aria-label={label ?? 'Valor'}
      inputMode="numeric"
      autoFocus={autoFocus}
      value={value ? formatCOP(value) : ''}
      placeholder="$0"
      onChange={(e) => onChange(parseCOP(e.target.value))}
      className={`w-full rounded-xl border border-slate-300 bg-white px-3 tabular-nums outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 dark:border-slate-700 dark:bg-slate-950 dark:focus:ring-indigo-900 ${
        big ? 'py-3 text-3xl font-bold' : 'py-2 text-base'
      }`}
    />
  )
}

export const inputCls =
  'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 dark:border-slate-700 dark:bg-slate-950 dark:focus:ring-indigo-900'

export function Button({
  children,
  onClick,
  variant = 'primary',
  type = 'button',
  disabled,
  className = '',
}: {
  children: ReactNode
  onClick?: () => void
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost'
  type?: 'button' | 'submit'
  disabled?: boolean
  className?: string
}) {
  const v = {
    primary: 'bg-indigo-600 text-white hover:bg-indigo-700 disabled:bg-indigo-300 dark:disabled:bg-indigo-900',
    secondary: 'bg-slate-100 text-slate-800 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700',
    danger: 'bg-red-600 text-white hover:bg-red-700',
    ghost: 'text-indigo-600 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-slate-800',
  }[variant]
  return (
    <button type={type} onClick={onClick} disabled={disabled} className={`rounded-xl px-4 py-2.5 text-sm font-semibold transition ${v} ${className}`}>
      {children}
    </button>
  )
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[]
  value: T
  onChange: (v: T) => void
  label: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`flex-1 rounded-lg px-2 py-1.5 text-sm font-medium transition ${
            value === o.value ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white' : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-5 dark:bg-slate-900 sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="mb-3 text-lg font-bold">{title}</h3>
        {children}
      </div>
    </div>
  )
}

let toastSetter: ((t: { text: string; tone: 'ok' | 'warn' } | null) => void) | null = null
export function toast(text: string, tone: 'ok' | 'warn' = 'ok') {
  toastSetter?.({ text, tone })
}
export function Toaster() {
  const [t, setT] = useState<{ text: string; tone: 'ok' | 'warn' } | null>(null)
  useEffect(() => {
    toastSetter = setT
    return () => {
      toastSetter = null
    }
  }, [])
  useEffect(() => {
    if (!t) return
    const id = setTimeout(() => setT(null), t.tone === 'warn' ? 6000 : 2500)
    return () => clearTimeout(id)
  }, [t])
  if (!t) return null
  return (
    <div role="status" className="fixed inset-x-0 bottom-24 z-50 flex justify-center px-4">
      <div
        className={`max-w-md rounded-xl px-4 py-3 text-sm font-medium shadow-lg ${
          t.tone === 'warn' ? 'bg-amber-500 text-amber-950' : 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
        }`}
      >
        {t.text}
      </div>
    </div>
  )
}

export function pct(n: number | null) {
  return n === null ? '–' : `${(n * 100).toFixed(1).replace('.', ',')} %`
}
