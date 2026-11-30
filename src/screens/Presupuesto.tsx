import { useState } from 'react'
import { db } from '../lib/db'
import { budgetCheck, inMonth, inWeek, semaforo, spentByCategory, weeklyLimit } from '../lib/budget'
import { formatCOP, monthKey, todayISO, weekStart } from '../lib/money'
import { Card, LightBadge, MoneyInput, Progress, Segmented, type Data } from '../ui'
import { CatIcon } from '../icons'

export default function Presupuesto({ data }: { data: Data }) {
  const [view, setView] = useState<'mes' | 'semana'>('mes')
  const [account, setAccount] = useState<'personal' | 'negocio'>('personal')
  const today = todayISO()
  const spentMonth = spentByCategory(inMonth(data.movements, monthKey(today)))
  const spentWeek = spentByCategory(inWeek(data.movements, weekStart(today)))
  const check = budgetCheck(data.categories, data.salarioFijo)
  const cats = data.categories.filter((c) => c.group === 'gasto' && c.account === account)

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Presupuesto</h1>

      {account === 'personal' && (
        <div
          role="status"
          className={`rounded-2xl p-4 text-sm ${
            check.exceeds ? 'bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-100' : 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100'
          }`}
        >
          Límites asignados: <strong>{formatCOP(check.total)}</strong> de tu salario fijo de {formatCOP(data.salarioFijo)}.{' '}
          {check.exceeds ? (
            <strong>Te pasas por {formatCOP(-check.free)}: el plan no cabe en tu salario.</strong>
          ) : (
            <>
              Sin asignar: <strong>{formatCOP(check.free)}</strong>. Repártelo entre mercado, transporte, celular, salidas y ahorro, sin pasarte.
            </>
          )}
        </div>
      )}

      <Segmented
        label="Cuenta"
        value={account}
        onChange={setAccount}
        options={[
          { value: 'personal', label: 'Personal' },
          { value: 'negocio', label: 'Negocio' },
        ]}
      />
      <Segmented
        label="Periodo"
        value={view}
        onChange={setView}
        options={[
          { value: 'mes', label: 'Este mes' },
          { value: 'semana', label: 'Esta semana' },
        ]}
      />

      <Card>
        <ul className="space-y-4">
          {cats.map((c) => {
            const limit = view === 'mes' ? c.monthlyLimit : weeklyLimit(c.monthlyLimit)
            const spent = (view === 'mes' ? spentMonth : spentWeek).get(c.id) ?? 0
            const light = semaforo(spent, limit)
            return (
              <li key={c.id}>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-sm font-medium">
                    <CatIcon id={c.id} size={28} /> {c.name}
                  </span>
                  <LightBadge light={light} />
                </div>
                <div className="mb-1 flex justify-between text-xs text-slate-500 tabular-nums">
                  <span>Gastado: {formatCOP(spent)}</span>
                  <span>{limit ? `Límite ${view === 'mes' ? 'mensual' : 'semanal'}: ${formatCOP(limit)}` : 'Sin límite'}</span>
                </div>
                <Progress value={spent} max={limit ?? 0} light={light} />
                {view === 'mes' && (
                  <div className="mt-2">
                    <MoneyInput
                      label={`Límite mensual de ${c.name}`}
                      value={c.monthlyLimit ?? 0}
                      onChange={(n) => db.categories.update(c.id, { monthlyLimit: n || null })}
                    />
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        <p className="mt-4 text-xs text-slate-500">Límite semanal = mensual × 12 ÷ 52. Amarillo desde el 80 %, rojo cuando te pasas.</p>
      </Card>
    </div>
  )
}
