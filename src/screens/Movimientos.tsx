import { useState } from 'react'
import { deleteMovement } from '../lib/actions'
import { inMonth } from '../lib/budget'
import { fmtDate, formatCOP, monthKey, monthLabel, todayISO } from '../lib/money'
import type { Movement } from '../lib/types'
import { TYPE_LABEL } from '../lib/types'
import { Button, Card, inputCls, Modal, toast, type Data } from '../ui'

export default function Movimientos({ data, onEdit }: { data: Data; onEdit: (m: Movement) => void }) {
  const months = [...new Set([monthKey(todayISO()), ...data.movements.map((m) => monthKey(m.date))])].sort().reverse()
  const [month, setMonth] = useState(months[0])
  const [cat, setCat] = useState('')
  const [sel, setSel] = useState<Movement | null>(null)
  const catMap = new Map(data.categories.map((c) => [c.id, c]))

  const list = inMonth(data.movements, month)
    .filter((m) => !cat || m.categoryId === cat)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
  const byDay = new Map<string, Movement[]>()
  for (const m of list) byDay.set(m.date, [...(byDay.get(m.date) ?? []), m])

  const sign = (m: Movement) => (['ingreso', 'prestamo_recibido', 'cobro_prestamo'].includes(m.type) ? '+' : m.type === 'ahorro' || m.type === 'propio' ? '' : '−')

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Movimientos</h1>
      <div className="grid grid-cols-2 gap-2">
        <select aria-label="Mes" className={inputCls} value={month} onChange={(e) => setMonth(e.target.value)}>
          {months.map((m) => (
            <option key={m} value={m}>
              {monthLabel(m)}
            </option>
          ))}
        </select>
        <select aria-label="Categoría" className={inputCls} value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">Todas las categorías</option>
          {data.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.emoji} {c.name}
            </option>
          ))}
        </select>
      </div>

      {list.length === 0 && (
        <Card>
          <p className="text-sm text-slate-500">No hay movimientos en {monthLabel(month)}.</p>
        </Card>
      )}

      {[...byDay.entries()].map(([day, items]) => (
        <section key={day}>
          <h2 className="mb-1 px-1 text-xs font-semibold text-slate-500">{fmtDate(day)}</h2>
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200 dark:divide-slate-800 dark:bg-slate-900 dark:ring-slate-800">
            {items.map((m) => {
              const c = m.categoryId ? catMap.get(m.categoryId) : undefined
              return (
                <li key={m.id}>
                  <button className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800" onClick={() => setSel(m)}>
                    <span className="text-xl" aria-hidden>
                      {c?.emoji ?? '↔️'}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{c?.name ?? (m.type === 'gasto' || m.type === 'ingreso' ? `${TYPE_LABEL[m.type]} sin categoría` : TYPE_LABEL[m.type])}</span>
                      <span className="block truncate text-xs text-slate-500">
                        {[m.note, m.account === 'negocio' ? 'Negocio' : null, m.method].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <span className={`tabular-nums text-sm font-semibold ${sign(m) === '+' ? 'text-emerald-600 dark:text-emerald-400' : ''}`}>
                      {sign(m)}
                      {formatCOP(m.amount)}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ))}

      <Modal open={!!sel} onClose={() => setSel(null)} title="Movimiento">
        {sel && (
          <>
            <p className="text-2xl font-bold tabular-nums">{formatCOP(sel.amount)}</p>
            <p className="mb-4 text-sm text-slate-500">
              {TYPE_LABEL[sel.type]} · {fmtDate(sel.date)} {sel.usdt ? `· ${sel.usdt} USDT (tasa ${formatCOP(sel.amount / sel.usdt)})` : ''}
            </p>
            <div className="flex gap-2">
              <Button
                variant="danger"
                className="flex-1"
                onClick={async () => {
                  if (!confirm('¿Borrar este movimiento? También se deshace su efecto en bolsillos y deudas.')) return
                  await deleteMovement(sel.id)
                  setSel(null)
                  toast('Borrado')
                }}
              >
                Borrar
              </Button>
              <Button
                className="flex-1"
                onClick={() => {
                  onEdit(sel)
                  setSel(null)
                }}
              >
                Editar
              </Button>
            </div>
          </>
        )}
      </Modal>
    </div>
  )
}
