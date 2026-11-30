import { useMemo, useState } from 'react'
import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts'
import { ArrowDownLeft, ArrowUpRight, ChevronRight, Eye, EyeOff, FileDown, Minus, PiggyBank, Plus, Settings, TrendingDown, TrendingUp } from 'lucide-react'
import { db, setSetting } from '../lib/db'
import { cancelPending, checkinToday, pendingToWish, saveMovement } from '../lib/actions'
import { evaluate } from '../lib/challenges'
import { activeDays, levelFor, savedMoney, totalXp, xpEvents } from '../lib/rewards'
import { balanceSeries, bucketBalance, cashBalance, cushionDays, signedAmount } from '../lib/budget'
import { addDays, fmtDate, formatCOP, monthKey, parseISO, todayISO, toISO, weekStart } from '../lib/money'
import type { MovType } from '../lib/types'
import { TYPE_LABEL } from '../lib/types'
import { BucketIcon, CatIcon } from '../icons'
import { Button, Card, Progress, Ring, snapshotOf, toast, type Data } from '../ui'

/** Último día de pago esperado (15 o 30; en febrero, el último día). */
export function lastPayday(todayIso: string): string {
  const t = parseISO(todayIso)
  const y = t.getFullYear()
  const m = t.getMonth()
  const endDay = (yy: number, mm: number) => Math.min(30, new Date(yy, mm + 1, 0).getDate())
  if (t.getDate() >= endDay(y, m)) return toISO(new Date(y, m, endDay(y, m)))
  if (t.getDate() >= 15) return toISO(new Date(y, m, 15))
  const pm = new Date(y, m - 1, 1)
  return toISO(new Date(pm.getFullYear(), pm.getMonth(), endDay(pm.getFullYear(), pm.getMonth())))
}

const PERIODS = [
  { id: '1S', days: 7 },
  { id: '1M', days: 30 },
  { id: '3M', days: 91 },
  { id: '6M', days: 182 },
  { id: '1A', days: 365 },
  { id: 'Todo', days: 0 },
] as const

function greeting(): string {
  const h = new Date().getHours()
  return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches'
}

function relDate(iso: string, today: string) {
  if (iso === today) return 'Hoy'
  if (iso === addDays(today, -1)) return 'Ayer'
  return fmtDate(iso)
}

export default function Inicio({ data, go, register }: { data: Data; go: (tab: string) => void; register: (type: MovType) => void }) {
  const today = todayISO()
  const mk = monthKey(today)
  const hidden = data.settings.ocultarMontos === true
  const money = (n: number) => (hidden ? '$ •••••' : formatCOP(n))
  // Abre en el periodo más corto que tenga movimientos (si no hay nada reciente, todo el historial)
  const [period, setPeriod] = useState<(typeof PERIODS)[number]['id']>(() => {
    const last = data.movements.reduce((a, m) => (m.date > a ? m.date : a), '')
    if (!last) return '1M'
    const p = PERIODS.find((x) => x.days && last >= addDays(today, -x.days + 14))
    return p?.id ?? 'Todo'
  })

  const balances = new Map(data.buckets.map((b) => [b.id, bucketBalance(b.id, data.bucketTxs)]))
  const reserved = [...balances.values()].reduce((s, v) => s + Math.max(0, v), 0)
  // Una sola cuenta física (Nequi): el saldo incluye lo personal y lo de los negocios
  const cash = cashBalance(data.saldoInicial, data.movements, 'todo')
  const disponible = cash - reserved
  const savings = (balances.get('colchon') ?? 0) + (balances.get('emergencia') ?? 0)
  const dias = cushionDays(savings, data.salarioFijo)

  const series = useMemo(() => balanceSeries(data.saldoInicial, data.movements, today), [data.saldoInicial, data.movements, today])
  const days = PERIODS.find((p) => p.id === period)!.days
  const shown = days ? series.filter((p) => p.date >= addDays(today, -days)) : series
  const start = shown[0]?.saldo ?? 0
  const change = cash - start
  const changePct = start !== 0 ? change / Math.abs(start) : null

  const payday = lastPayday(today)
  const salaryArrived = data.movements.some((m) => m.type === 'ingreso' && m.categoryId === 'ing_salario' && m.date >= addDays(payday, -3))
  const daysLate = Math.round((parseISO(today).getTime() - parseISO(payday).getTime()) / 86_400_000)
  const lateAlert = data.movements.some((m) => m.categoryId === 'ing_salario') && !salaryArrived && daysLate >= 2

  const snap = snapshotOf(data, today)
  const lvl = levelFor(totalXp(xpEvents(snap)))
  const saved = savedMoney(snap, mk)
  const activeCh = data.challenges.filter((c) => c.status === 'activo' && c.weekStart === weekStart(today))
  const loggedToday = activeDays(snap).has(today)
  const recent = [...data.movements].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt).slice(0, 5)
  const catName = (id: string | null) => data.categories.find((c) => c.id === id)?.name

  const ripe = data.pending.filter((p) => Date.now() - p.createdAt >= 24 * 3_600_000)
  const waiting = data.pending.length - ripe.length
  const nombre = String(data.settings.nombre ?? '').trim()
  const initials = nombre ? nombre.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase() : lvl.level

  return (
    <div className="space-y-4">
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-slate-500 dark:text-slate-400">{greeting()},</p>
          <h1 className="truncate text-2xl font-bold">{nombre || 'qué bueno verte'}</h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => go('progreso')}
            aria-label={`Nivel ${lvl.level}, ${lvl.name}. Ver progreso`}
            className="relative flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-fuchsia-500 text-sm font-bold text-white"
          >
            {initials}
            {!data.modoSerio && (
              <span className="absolute -bottom-1 -right-1 rounded-full bg-[#0b0d14] px-1.5 text-[10px] font-semibold text-violet-300 ring-1 ring-violet-500/40">N{lvl.level}</span>
            )}
          </button>
          <button onClick={() => go('mas')} aria-label="Más opciones y ajustes" className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-600 dark:bg-white/5 dark:text-slate-300">
            <Settings size={20} />
          </button>
        </div>
      </header>

      {lateAlert && (
        <div role="alert" className="rounded-3xl bg-amber-100 p-4 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-1 dark:ring-amber-500/20">
          <strong>El salario del {payday.slice(8)} no ha llegado</strong> ({daysLate} días de retraso). Con tu colchón aguantas <strong>{dias} días</strong>. Evita gastos flexibles hasta que llegue.
        </div>
      )}

      {cash < 0 && (
        <div role="alert" className="rounded-3xl bg-rose-100 p-4 text-sm text-rose-900 dark:bg-rose-500/10 dark:text-rose-200 dark:ring-1 dark:ring-rose-500/20">
          <strong>Tu saldo da negativo ({formatCOP(cash)}).</strong> Una cuenta real no puede quedar así, entonces algo está mal cargado. Revisa el saldo inicial en Ajustes, o si importaste un mismo movimiento dos veces.
        </div>
      )}

      {/* Saldo total con gráfica */}
      <section className="relative overflow-clip rounded-3xl bg-white p-5 ring-1 ring-slate-200 dark:bg-gradient-to-b dark:from-[#171a2b] dark:to-[#12141f] dark:ring-white/5">
        <div aria-hidden className="pointer-events-none absolute -right-20 -top-20 h-56 w-56 rounded-full bg-violet-600/20 blur-3xl" />
        <div className="relative flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
          Saldo total
          <button onClick={() => setSetting('ocultarMontos', !hidden)} aria-label={hidden ? 'Mostrar montos' : 'Ocultar montos'} className="rounded-full p-1 hover:bg-white/10">
            {hidden ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
        <p className={`relative mt-1 text-4xl font-bold tracking-tight tabular-nums ${cash < 0 ? 'text-rose-500' : ''}`}>{money(cash)}</p>
        {!hidden && shown.length > 1 && (
          <p className={`relative mt-1 flex items-center gap-1 text-sm font-medium ${change >= 0 ? 'text-emerald-500' : 'text-rose-400'}`}>
            {change >= 0 ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
            {changePct !== null && `${(changePct * 100).toFixed(1).replace('.', ',')} % `}({change >= 0 ? '+' : ''}
            {formatCOP(change)}) en {period === 'Todo' ? 'total' : period}
          </p>
        )}
        <div className="relative -mx-2 mt-3 h-32" role="img" aria-label={`Evolución del saldo en ${period}: de ${formatCOP(start)} a ${formatCOP(cash)}`}>
          {shown.length > 1 ? (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={shown} margin={{ top: 4, right: 8, bottom: 0, left: 8 }}>
                <defs>
                  <linearGradient id="saldoFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#8b5cf6" stopOpacity={0.45} />
                    <stop offset="100%" stopColor="#8b5cf6" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <YAxis hide domain={['dataMin', 'dataMax']} />
                <Tooltip
                  formatter={(v) => [hidden ? '•••••' : formatCOP(Number(v)), 'Saldo']}
                  labelFormatter={(_, p) => (p?.[0]?.payload?.date ? fmtDate(p[0].payload.date) : '')}
                  contentStyle={{ background: '#161927', border: '1px solid rgba(255,255,255,.08)', borderRadius: 12, color: '#e2e8f0' }}
                />
                <Area type="monotone" dataKey="saldo" stroke="#a78bfa" strokeWidth={2.5} fill="url(#saldoFill)" dot={false} activeDot={{ r: 4 }} />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <p className="pt-10 text-center text-xs text-slate-500">La gráfica aparece cuando tengas movimientos.</p>
          )}
        </div>
        <div role="radiogroup" aria-label="Periodo de la gráfica" className="relative mt-2 flex justify-between rounded-2xl bg-slate-100 p-1 dark:bg-white/5">
          {PERIODS.map((p) => (
            <button
              key={p.id}
              role="radio"
              aria-checked={period === p.id}
              onClick={() => setPeriod(p.id)}
              className={`flex-1 rounded-xl py-1.5 text-xs font-semibold transition ${period === p.id ? 'bg-violet-600 text-white' : 'text-slate-500 dark:text-slate-400'}`}
            >
              {p.id}
            </button>
          ))}
        </div>
        <div className="relative mt-4 flex items-center justify-between gap-3 border-t border-slate-200 pt-3 dark:border-white/5">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Disponible para vivir</p>
            <p className={`text-lg font-bold tabular-nums ${disponible < 0 ? 'text-rose-400' : ''}`}>{money(disponible)}</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-slate-500 dark:text-slate-400">En bolsillos</p>
            <p className="text-lg font-bold tabular-nums">{money(reserved)}</p>
          </div>
        </div>
      </section>

      {/* Acciones rápidas */}
      <div className="grid grid-cols-4 gap-2">
        {(
          [
            { label: 'Gasto', icon: Minus, onClick: () => register('gasto') },
            { label: 'Ingreso', icon: Plus, onClick: () => register('ingreso') },
            { label: 'Ahorrar', icon: PiggyBank, onClick: () => register('ahorro') },
            { label: 'Importar', icon: FileDown, onClick: () => go('importar') },
          ] as const
        ).map((a) => (
          <button
            key={a.label}
            onClick={a.onClick}
            className="flex flex-col items-center gap-1.5 rounded-3xl bg-white py-3 text-xs font-medium ring-1 ring-slate-200 transition hover:bg-slate-50 dark:bg-[#12141f] dark:ring-white/5 dark:hover:bg-white/5"
          >
            <a.icon size={22} className="text-violet-500 dark:text-violet-400" />
            {a.label}
          </button>
        ))}
      </div>

      {!loggedToday && (
        <button
          onClick={async () => {
            await checkinToday()
            toast('Anotado: hoy no gastaste nada')
          }}
          className="w-full rounded-2xl border border-dashed border-slate-300 py-2.5 text-sm text-slate-600 dark:border-white/10 dark:text-slate-300"
        >
          Hoy no gasté nada
        </button>
      )}

      {ripe.map((p) => (
        <Card key={p.id} title="Pasaron 24 horas: ¿todavía lo quieres?">
          <div className="mb-3 flex items-center gap-3 text-sm">
            <CatIcon id={p.draft.categoryId} size={36} />
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{catName(p.draft.categoryId)}</span>
              <span className="block truncate text-xs text-slate-500">{p.draft.note}</span>
            </span>
            <strong className="tabular-nums">{formatCOP(p.draft.amount)}</strong>
          </div>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={async () => {
                await cancelPending(p)
                toast(`Te ahorraste ${formatCOP(p.draft.amount)} (+25 XP)`)
              }}
            >
              Ya no
            </Button>
            <Button
              variant="ghost"
              className="flex-1"
              onClick={async () => {
                await pendingToWish(p)
                toast('Pasó a tu lista de deseos')
              }}
            >
              A deseos
            </Button>
            <Button
              className="flex-1"
              onClick={async () => {
                await saveMovement({ ...p.draft, date: today })
                await db.pending.delete(p.id)
                toast('Registrado')
              }}
            >
              Lo compré
            </Button>
          </div>
        </Card>
      ))}
      {waiting > 0 && <p className="text-xs text-slate-500">{waiting} compra(s) en pausa de 24 horas.</p>}

      <div className="grid grid-cols-2 gap-3">
        <button onClick={() => go('progreso')} className="rounded-3xl bg-emerald-50 p-4 text-left ring-1 ring-emerald-200 dark:bg-emerald-500/10 dark:ring-emerald-500/20">
          <span className="text-xs text-emerald-800 dark:text-emerald-300">Plata salvada este mes</span>
          {saved.noData ? (
            <span className="mt-1 block text-sm font-semibold text-emerald-800 dark:text-emerald-300">Sin movimientos este mes todavía</span>
          ) : (
            <span className="mt-1 block text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-300">{money(saved.total)}</span>
          )}
        </button>
        <button onClick={() => go('progreso')} className="rounded-3xl bg-white p-4 text-left ring-1 ring-slate-200 dark:bg-[#12141f] dark:ring-white/5">
          <span className="text-xs text-slate-500 dark:text-slate-400">Retos de la semana</span>
          {activeCh.length === 0 ? (
            <span className="mt-1 flex items-center gap-1 text-sm font-semibold text-violet-600 dark:text-violet-300">
              Elige tus retos <ChevronRight size={16} />
            </span>
          ) : (
            <span className="mt-1 flex gap-1">
              {activeCh.map((c) => {
                const ev = evaluate(c, snap)
                return (
                  <Ring key={c.id} pct={ev.pct} size={40} stroke={5} color={ev.failed ? '#f43f5e' : '#8b5cf6'} label={`${c.title}: ${ev.label}`}>
                    {ev.failed ? '✕' : ''}
                  </Ring>
                )
              })}
            </span>
          )}
        </button>
      </div>

      {/* Bolsillos como "cuentas" */}
      <section className="rounded-3xl bg-white ring-1 ring-slate-200 dark:bg-[#12141f] dark:ring-white/5">
        <div className="flex items-center justify-between px-4 pt-4">
          <h2 className="font-semibold">Bolsillos</h2>
          <button onClick={() => go('bolsillos')} className="text-sm font-medium text-violet-600 dark:text-violet-300">
            Ver todo
          </button>
        </div>
        <ul className="divide-y divide-slate-100 dark:divide-white/5">
          {data.buckets.map((b) => {
            const bal = balances.get(b.id) ?? 0
            return (
              <li key={b.id} className="flex items-center gap-3 px-4 py-3">
                <BucketIcon id={b.id} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{b.name}</p>
                  {b.goal ? (
                    <div className="mt-1">
                      <Progress value={bal} max={b.goal} />
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">{b.perQuincena ? `${money(b.perQuincena)} por quincena` : 'Sin aporte fijo'}</p>
                  )}
                </div>
                <div className="text-right">
                  <p className="text-sm font-semibold tabular-nums">{money(bal)}</p>
                  {b.goal ? <p className="text-xs text-slate-500 tabular-nums">de {money(b.goal)}</p> : null}
                </div>
              </li>
            )
          })}
        </ul>
        <p className="mx-4 mb-4 rounded-2xl bg-slate-50 p-3 text-sm dark:bg-white/5">
          Si el salario no llega, aguantas <strong>{dias} días</strong> con tus ahorros.
        </p>
      </section>

      {/* Movimientos recientes */}
      <section className="rounded-3xl bg-white ring-1 ring-slate-200 dark:bg-[#12141f] dark:ring-white/5">
        <div className="flex items-center justify-between px-4 pt-4">
          <h2 className="font-semibold">Movimientos recientes</h2>
          <button onClick={() => go('movimientos')} className="text-sm font-medium text-violet-600 dark:text-violet-300">
            Ver todo
          </button>
        </div>
        {recent.length === 0 ? (
          <p className="px-4 pb-4 pt-2 text-sm text-slate-500">Todavía no hay movimientos. Registra uno o importa tu extracto.</p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-white/5">
            {recent.map((m) => {
              const inflow = signedAmount(m) > 0
              const label = catName(m.categoryId) ?? ((m.type === 'gasto' || m.type === 'ingreso') && !m.categoryId ? 'Sin categoría' : TYPE_LABEL[m.type])
              return (
                <li key={m.id} className="flex items-center gap-3 px-4 py-3">
                  <CatIcon id={m.categoryId} type={m.type} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{m.note || label}</p>
                    <p className="truncate text-xs text-slate-500">
                      {relDate(m.date, today)} · {label}
                    </p>
                  </div>
                  <p className={`flex items-center gap-0.5 text-sm font-semibold tabular-nums ${inflow ? 'text-emerald-500' : ''}`}>
                    {inflow ? <ArrowDownLeft size={14} /> : signedAmount(m) < 0 ? <ArrowUpRight size={14} className="text-slate-500" /> : null}
                    {money(m.amount)}
                  </p>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <button onClick={() => go('analisis')} className="flex w-full items-center justify-between rounded-3xl bg-violet-600/10 p-4 text-left text-sm ring-1 ring-violet-500/20">
        <span>
          <span className="block font-semibold text-violet-700 dark:text-violet-200">Ver el análisis de tus gastos</span>
          <span className="block text-xs text-slate-500 dark:text-slate-400">Categorías, tendencias, días y a dónde se va tu plata</span>
        </span>
        <ChevronRight size={20} className="text-violet-500" />
      </button>
    </div>
  )
}
