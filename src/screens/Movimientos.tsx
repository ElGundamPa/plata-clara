import { useMemo, useState } from 'react'
import { deleteMovement, recategorize } from '../lib/actions'
import { inMonth, signedAmount } from '../lib/budget'
import { fmtDate, formatCOP, monthKey, monthLabel, todayISO } from '../lib/money'
import type { Movement } from '../lib/types'
import { TYPE_LABEL } from '../lib/types'
import { Button, Card, inputCls, Modal, toast, type Data } from '../ui'
import { CatIcon } from '../icons'

const NONE = '__none'

export default function Movimientos({ data, onEdit, initialCategory }: { data: Data; onEdit: (m: Movement) => void; initialCategory?: string }) {
  const months = [...new Set([monthKey(todayISO()), ...data.movements.map((m) => monthKey(m.date))])].sort().reverse()
  // Abre en el mes más reciente que tenga movimientos
  const latest = months.find((mk) => data.movements.some((m) => monthKey(m.date) === mk)) ?? months[0]
  const [month, setMonth] = useState(initialCategory ? 'todos' : latest)
  const [cat, setCat] = useState(initialCategory ?? '')
  const [q, setQ] = useState('')
  const [sel, setSel] = useState<Movement | null>(null)
  const catMap = new Map(data.categories.map((c) => [c.id, c]))
  const needsCat = (m: Movement) => (m.type === 'gasto' || m.type === 'ingreso') && !m.categoryId

  const all = month === 'todos' ? data.movements : inMonth(data.movements, month)
  const list = all
    .filter((m) => !cat || (cat === NONE ? needsCat(m) : m.categoryId === cat))
    .filter((m) => !q.trim() || m.note.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
  const byDay = new Map<string, Movement[]>()
  for (const m of list.slice(0, 400)) byDay.set(m.date, [...(byDay.get(m.date) ?? []), m])
  const entradas = list.filter((m) => signedAmount(m) > 0).reduce((a, m) => a + m.amount, 0)
  const salidas = list.filter((m) => signedAmount(m) < 0).reduce((a, m) => a + m.amount, 0)
  const sinCat = all.filter(needsCat).length

  const sign = (m: Movement) => (signedAmount(m) > 0 ? '+' : signedAmount(m) < 0 ? '−' : '')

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
          <option value="todos">Todos los meses</option>
        </select>
        <select aria-label="Categoría" className={inputCls} value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">Todas las categorías</option>
          <option value={NONE}>Sin categoría</option>
          {data.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <input className={inputCls} placeholder="Buscar (ej: Laura, Rappi, CHAVELA)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar movimientos" />

      {sinCat > 0 && cat !== NONE && (
        <button
          onClick={() => setCat(NONE)}
          className="w-full rounded-2xl bg-amber-100 p-3 text-left text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-1 dark:ring-amber-500/20"
        >
          {sinCat} movimientos sin categoría {month === 'todos' ? '' : `en ${monthLabel(month)}`}. Toca aquí para clasificarlos.
        </button>
      )}

      {list.length > 0 && (
        <div className="grid grid-cols-3 gap-2 text-center text-xs">
          <div className="rounded-2xl bg-white p-2 ring-1 ring-slate-200 dark:bg-[#12141f] dark:ring-white/5">
            <p className="text-slate-500">Entró</p>
            <p className="font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{formatCOP(entradas)}</p>
          </div>
          <div className="rounded-2xl bg-white p-2 ring-1 ring-slate-200 dark:bg-[#12141f] dark:ring-white/5">
            <p className="text-slate-500">Salió</p>
            <p className="font-bold tabular-nums">{formatCOP(salidas)}</p>
          </div>
          <div className="rounded-2xl bg-white p-2 ring-1 ring-slate-200 dark:bg-[#12141f] dark:ring-white/5">
            <p className="text-slate-500">Movimientos</p>
            <p className="font-bold tabular-nums">{list.length}</p>
          </div>
        </div>
      )}

      {list.length === 0 && (
        <Card>
          <p className="text-sm text-slate-500">No hay movimientos con ese filtro.</p>
        </Card>
      )}

      {[...byDay.entries()].map(([day, items]) => (
        <section key={day}>
          <h2 className="mb-1 px-1 text-xs font-semibold text-slate-500">{fmtDate(day)}</h2>
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-3xl bg-white ring-1 ring-slate-200 dark:divide-white/5 dark:bg-[#12141f] dark:ring-white/5">
            {items.map((m) => {
              const c = m.categoryId ? catMap.get(m.categoryId) : undefined
              const label = c?.name ?? (needsCat(m) ? 'Sin categoría' : TYPE_LABEL[m.type])
              return (
                <li key={m.id}>
                  <button className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-white/5" onClick={() => setSel(m)}>
                    <CatIcon id={m.categoryId} type={m.type} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{m.note || label}</span>
                      <span className={`block truncate text-xs ${needsCat(m) ? 'text-amber-600 dark:text-amber-400' : 'text-slate-500'}`}>
                        {[label, m.account === 'negocio' ? 'Negocio' : null].filter(Boolean).join(' · ')}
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
      {list.length > 400 && <p className="text-center text-xs text-slate-500">Mostrando 400 de {list.length}. Usa el buscador o los filtros.</p>}

      <Modal open={!!sel} onClose={() => setSel(null)} title="Movimiento">
        {sel && <Detalle data={data} m={sel} onClose={() => setSel(null)} onEdit={onEdit} />}
      </Modal>
    </div>
  )
}

function Detalle({ data, m, onClose, onEdit }: { data: Data; m: Movement; onClose: () => void; onEdit: (m: Movement) => void }) {
  const canCat = m.type === 'gasto' || m.type === 'ingreso'
  const [catId, setCatId] = useState(m.categoryId ?? '')
  const similar = useMemo(() => data.movements.filter((x) => x.id !== m.id && x.note === m.note && x.type === m.type), [data.movements, m])
  const [all, setAll] = useState(similar.length > 0)
  const cats = data.categories.filter((c) => c.group === (m.type === 'ingreso' ? 'ingreso' : 'gasto'))
  return (
    <>
      <p className="text-2xl font-bold tabular-nums">{formatCOP(m.amount)}</p>
      <p className="text-sm">{m.note}</p>
      <p className="mb-4 text-xs text-slate-500">
        {TYPE_LABEL[m.type]} · {fmtDate(m.date)} {m.usdt ? `· ${m.usdt} USDT (tasa ${formatCOP(m.amount / m.usdt)})` : ''}
        {m.importKeys?.length ? ' · importado de Nequi' : ''}
      </p>
      {canCat && (
        <div className="mb-4 space-y-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
          <label className="block text-sm font-medium">
            Categoría
            <select className={`${inputCls} mt-1`} value={catId} onChange={(e) => setCatId(e.target.value)}>
              <option value="">Sin categoría</option>
              {cats.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          {similar.length > 0 && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={all} onChange={(e) => setAll(e.target.checked)} />
              Aplicar también a los otros {similar.length} movimientos con la misma descripción
            </label>
          )}
          <Button
            className="w-full"
            disabled={(catId || null) === m.categoryId && !all}
            onClick={async () => {
              const ids = [m.id, ...(all ? similar.map((x) => x.id) : [])]
              await recategorize(ids, catId || null)
              toast(`Clasificados ${ids.length} movimiento(s)`)
              onClose()
            }}
          >
            Guardar categoría
          </Button>
        </div>
      )}
      <div className="flex gap-2">
        <Button
          variant="danger"
          className="flex-1"
          onClick={async () => {
            if (!confirm('¿Borrar este movimiento? También se deshace su efecto en bolsillos y deudas.')) return
            await deleteMovement(m.id)
            onClose()
            toast('Borrado')
          }}
        >
          Borrar
        </Button>
        <Button
          variant="secondary"
          className="flex-1"
          onClick={() => {
            onEdit(m)
            onClose()
          }}
        >
          Editar todo
        </Button>
      </div>
    </>
  )
}
