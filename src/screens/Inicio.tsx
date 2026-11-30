import { useMemo, useState } from 'react'
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { CalendarCheck, ChevronRight, Eye, EyeOff, FileDown, Minus, PiggyBank, Plus, Settings, Sparkles, TrendingDown, TrendingUp, Wallet } from 'lucide-react'
import { db, setSetting } from '../lib/db'
import { cancelPending, checkinToday, pendingToWish, saveMovement } from '../lib/actions'
import { evaluate } from '../lib/challenges'
import { activeDays, levelFor, savedMoney, totalXp, xpEvents } from '../lib/rewards'
import { balanceSeries, bucketBalance, cashBalance, cushionDays, signedAmount } from '../lib/budget'
import { addDays, formatCOP, monthKey, parseISO, todayISO, toISO, weekStart } from '../lib/money'
import type { Movement, MovType } from '../lib/types'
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
type PeriodId = (typeof PERIODS)[number]['id']

const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const shortDate = (iso: string) => `${Number(iso.slice(8))} ${MES[Number(iso.slice(5, 7)) - 1]}`

function greeting(): string {
  const h = new Date().getHours()
  return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches'
}

function relDate(iso: string, today: string) {
  if (iso === today) return 'Hoy'
  if (iso === addDays(today, -1)) return 'Ayer'
  return shortDate(iso)
}

/** Descripciones más humanas para lo importado. */
function prettyNote(m: Movement): string {
  const n = m.note || ''
  const p2p = n.match(/^P2P \/ terceros: (\d+)/)
  if (p2p) return Number(p2p[1]) === 1 ? 'Ingreso P2P' : `Ingreso P2P (${p2p[1]} pagos)`
  return n
    .replace(/^Moto: (Para |ENVIO CON BRE-B A: )?/i, 'Moto · ')
    .replace(/^PAGO EN QR BRE-B:\s*/i, 'QR · ')
    .replace(/^ENVIO CON BRE-B A:\s*/i, 'Envío a ')
    .replace(/^Para /, 'Envío a ')
    .replace(/ \(paso a mi cuenta Bancolombia\)$/, '')
    .replace(/^4x1000 del mes \((\d+) cobros\)$/, '4x1000 del mes')
    .replace(/^QR · \s*$/, 'Pago con QR')
}

export default function Inicio({ data, go, register }: { data: Data; go: (tab: string) => void; register: (type: MovType) => void }) {
  const today = todayISO()
  const mk = monthKey(today)
  const hidden = data.settings.ocultarMontos === true
  const money = (n: number) => (hidden ? '$ •••••' : formatCOP(n))
  const lastData = data.movements.reduce((a, m) => (m.date > a ? m.date : a), '')
  const [period, setPeriod] = useState<PeriodId>('3M')
  // Si faltan datos recientes, los periodos se cuentan hacia atrás desde el último día con datos
  const end = lastData && lastData < today ? lastData : today

  const balances = new Map(data.buckets.map((b) => [b.id, bucketBalance(b.id, data.bucketTxs)]))
  const reserved = [...balances.values()].reduce((s, v) => s + Math.max(0, v), 0)
  // Una sola cuenta física (Nequi): el saldo incluye lo personal y lo de los negocios
  const cash = cashBalance(data.saldoInicial, data.movements, 'todo')
  const disponible = cash - reserved
  const savings = (balances.get('colchon') ?? 0) + (balances.get('emergencia') ?? 0)
  const dias = cushionDays(savings, data.salarioFijo)
  const porQuincena = data.buckets.filter((b) => b.kind === 'fijo').reduce((a, b) => a + b.perQuincena, 0)

  // Gráfica: solo hasta el último día con datos; en periodos largos, cierre semanal (sin picos diarios)
  const series = useMemo(() => balanceSeries(data.saldoInicial, data.movements, lastData || today), [data.saldoInicial, data.movements, lastData, today])
  const days = PERIODS.find((p) => p.id === period)!.days
  const shown = useMemo(() => {
    const inRange = days ? series.filter((p) => p.date >= addDays(end, -days)) : series
    if (days && days <= 30) return inRange
    const weekly = new Map<string, { date: string; saldo: number }>()
    for (const p of inRange) weekly.set(weekStart(p.date), p)
    return [...weekly.values()]
  }, [series, days, end])
  const start = shown[0]?.saldo ?? 0
  const change = cash - start
  // Un porcentaje sobre una base casi en cero (ej. +13.000 %) no dice nada: solo se muestra si es razonable
  const changePct = start > 0 && Math.abs(change / start) <= 5 ? change / start : null
  const stale = lastData && lastData < addDays(today, -2)

  const payday = lastPayday(today)
  const salaryArrived = data.movements.some((m) => m.type === 'ingreso' && m.categoryId === 'ing_salario' && m.date >= addDays(payday, -3))
  const daysLate = Math.round((parseISO(today).getTime() - parseISO(payday).getTime()) / 86_400_000)
  const lateAlert = data.movements.some((m) => m.categoryId === 'ing_salario') && !salaryArrived && daysLate >= 2

  const snap = snapshotOf(data, today)
  const lvl = levelFor(totalXp(xpEvents(snap)))
  const saved = savedMoney(snap, mk)
  const activeCh = data.challenges.filter((c) => c.status === 'activo' && c.weekStart === weekStart(today))
  const loggedToday = activeDays(snap).has(today)
  const recent = [...data.movements].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt).slice(0, 6)
  const catName = (id: string | null) => data.categories.find((c) => c.id === id)?.name

  const ripe = data.pending.filter((p) => Date.now() - p.createdAt >= 24 * 3_600_000)
  const waiting = data.pending.length - ripe.length
  const nombre = String(data.settings.nombre ?? '').trim()
  const bucketsEmpty = [...balances.values()].every((v) => v === 0)

  return (
    <div className="space-y-5">
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          {nombre ? (
            <>
              <p className="text-sm text-slate-500 dark:text-slate-400">{greeting()},</p>
              <h1 className="truncate text-2xl font-bold">{nombre}</h1>
            </>
          ) : (
            <>
              <h1 className="text-2xl font-bold">{greeting()}</h1>
              <button onClick={() => go('ajustes')} className="text-sm text-violet-600 hover:underline dark:text-violet-300">
                ¿Cómo te llamas? Ponle tu nombre
              </button>
            </>
          )}
        </div>
        <div className="flex items-center gap-2">
          {!data.modoSerio && (
            <button
              onClick={() => go('progreso')}
              className="flex items-center gap-2 rounded-full bg-slate-100 py-1.5 pl-1.5 pr-3 text-left dark:bg-white/5"
              aria-label={`Nivel ${lvl.level}, ${lvl.name}. Ver progreso`}
            >
              <Ring pct={lvl.progress} size={32} stroke={3.5} label="" color="#a78bfa">
                <span className="text-[11px]">{lvl.level}</span>
              </Ring>
              <span className="hidden text-xs leading-tight sm:block">
                <span className="block text-slate-500 dark:text-slate-400">Nivel {lvl.level}</span>
                <span className="block font-semibold">{lvl.name}</span>
              </span>
            </button>
          )}
          <button onClick={() => go('mas')} aria-label="Más opciones y ajustes" className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-600 dark:bg-white/5 dark:text-slate-300 lg:hidden">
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
          <strong>Tu saldo da negativo ({formatCOP(cash)}).</strong> Algo está mal cargado: revisa el saldo inicial en Ajustes, o si importaste un mismo movimiento dos veces.
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-12 lg:items-start">
        {/* Columna principal */}
        <div className="space-y-5 lg:col-span-7">
          <section className="relative overflow-clip rounded-3xl bg-white p-5 ring-1 ring-slate-200 dark:bg-gradient-to-b dark:from-[#1a1d31] dark:to-[#12141f] dark:ring-white/5 lg:p-6">
            <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-violet-600/25 blur-3xl" />
            <div className="relative flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                  Saldo total
                  <button onClick={() => setSetting('ocultarMontos', !hidden)} aria-label={hidden ? 'Mostrar montos' : 'Ocultar montos'} className="rounded-full p-1 hover:bg-black/5 dark:hover:bg-white/10">
                    {hidden ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                <p className={`mt-1 text-4xl font-bold tracking-tight tabular-nums lg:text-5xl ${cash < 0 ? 'text-rose-500' : ''}`}>{money(cash)}</p>
                {!hidden && shown.length > 1 && (
                  <p className={`mt-1.5 flex items-center gap-1 text-sm font-medium ${change >= 0 ? 'text-emerald-500' : 'text-rose-400'}`}>
                    {change >= 0 ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
                    {change >= 0 ? '+' : '−'}
                    {formatCOP(Math.abs(change))}
                    {changePct !== null && <span className="text-slate-500 dark:text-slate-400">({(changePct * 100).toFixed(1).replace('.', ',')} %)</span>}
                  </p>
                )}
              </div>
            </div>

            <div className="relative -mx-1 mt-4 h-36 lg:h-44" role="img" aria-label={`Evolución del saldo: de ${formatCOP(start)} a ${formatCOP(cash)}`}>
              {shown.length > 1 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={shown} margin={{ top: 6, right: 4, bottom: 0, left: 4 }}>
                    <defs>
                      <linearGradient id="saldoFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#8b5cf6" stopOpacity={0.4} />
                        <stop offset="100%" stopColor="#8b5cf6" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <XAxis
                      dataKey="date"
                      tickFormatter={shortDate}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                      interval="preserveStartEnd"
                      minTickGap={48}
                    />
                    <YAxis hide domain={['dataMin', 'dataMax']} />
                    <Tooltip
                      formatter={(v) => [hidden ? '•••••' : formatCOP(Number(v)), 'Saldo']}
                      labelFormatter={(d) => shortDate(String(d))}
                      contentStyle={{ background: '#161927', border: '1px solid rgba(255,255,255,.08)', borderRadius: 12, color: '#e2e8f0' }}
                    />
                    <Area type="monotone" dataKey="saldo" stroke="#a78bfa" strokeWidth={2.5} fill="url(#saldoFill)" dot={false} activeDot={{ r: 5, strokeWidth: 0 }} />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <p className="pt-12 text-center text-sm text-slate-500">La gráfica aparece cuando tengas movimientos.</p>
              )}
            </div>

            <div role="radiogroup" aria-label="Periodo de la gráfica" className="relative mt-3 flex gap-1 rounded-2xl bg-slate-100 p-1 dark:bg-black/20">
              {PERIODS.map((p) => (
                <button
                  key={p.id}
                  role="radio"
                  aria-checked={period === p.id}
                  onClick={() => setPeriod(p.id)}
                  className={`flex-1 rounded-xl py-1.5 text-xs font-semibold transition ${period === p.id ? 'bg-violet-600 text-white shadow' : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'}`}
                >
                  {p.id}
                </button>
              ))}
            </div>
            {stale && (
              <p className="relative mt-3 text-xs text-slate-500 dark:text-slate-400">
                Datos hasta el {shortDate(lastData)}.{' '}
                <button onClick={() => go('importar')} className="font-medium text-violet-600 hover:underline dark:text-violet-300">
                  Importa tu extracto
                </button>{' '}
                o registra tus gastos para ponerla al día.
              </p>
            )}
            {reserved > 0 && (
              <div className="relative mt-4 grid grid-cols-2 gap-3 border-t border-slate-200 pt-4 dark:border-white/5">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Disponible para vivir</p>
                  <p className={`text-lg font-bold tabular-nums ${disponible < 0 ? 'text-rose-400' : ''}`}>{money(disponible)}</p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Separado en bolsillos</p>
                  <p className="text-lg font-bold tabular-nums">{money(reserved)}</p>
                </div>
              </div>
            )}
          </section>

          {/* Acciones rápidas */}
          <div className="grid grid-cols-4 gap-3">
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
                className="group flex flex-col items-center gap-2 rounded-3xl bg-white py-4 text-xs font-semibold ring-1 ring-slate-200 transition hover:bg-slate-50 dark:bg-[#12141f] dark:ring-white/5 dark:hover:bg-[#171a2b]"
              >
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-violet-600/15 text-violet-600 transition group-hover:bg-violet-600 group-hover:text-white dark:text-violet-300">
                  <a.icon size={22} strokeWidth={2} />
                </span>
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
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-white py-3 text-sm font-medium text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-[#12141f] dark:text-slate-300 dark:ring-white/5 dark:hover:bg-[#171a2b]"
            >
              <CalendarCheck size={18} className="text-emerald-500" /> Hoy no gasté nada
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

          {/* Movimientos recientes */}
          <section className="rounded-3xl bg-white ring-1 ring-slate-200 dark:bg-[#12141f] dark:ring-white/5">
            <div className="flex items-center justify-between px-5 pt-5">
              <h2 className="text-base font-semibold">Movimientos recientes</h2>
              <button onClick={() => go('movimientos')} className="text-sm font-medium text-violet-600 hover:underline dark:text-violet-300">
                Ver todo
              </button>
            </div>
            {recent.length === 0 ? (
              <p className="px-5 pb-5 pt-2 text-sm text-slate-500">Todavía no hay movimientos. Registra uno o importa tu extracto.</p>
            ) : (
              <ul className="mt-2 pb-2">
                {recent.map((m) => {
                  const s = signedAmount(m)
                  const label = catName(m.categoryId) ?? ((m.type === 'gasto' || m.type === 'ingreso') && !m.categoryId ? 'Sin categoría' : TYPE_LABEL[m.type])
                  return (
                    <li key={m.id}>
                      <button onClick={() => go('movimientos')} className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-slate-50 dark:hover:bg-white/[0.03]">
                        <CatIcon id={m.categoryId} type={m.type} size={42} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold">{prettyNote(m) || label}</p>
                          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                            {relDate(m.date, today)} · {label}
                          </p>
                        </div>
                        <p className={`text-sm font-semibold tabular-nums ${s > 0 ? 'text-emerald-500' : ''}`}>
                          {hidden ? '•••••' : `${s > 0 ? '+' : s < 0 ? '−' : ''}${formatCOP(m.amount)}`}
                        </p>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </div>

        {/* Columna lateral */}
        <div className="space-y-5 lg:col-span-5">
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => go('progreso')}
              className={`rounded-3xl p-4 text-left ring-1 ${saved.noData ? 'bg-white ring-slate-200 dark:bg-[#12141f] dark:ring-white/5' : 'bg-emerald-50 ring-emerald-200 dark:bg-emerald-500/10 dark:ring-emerald-500/20'}`}
            >
              <span className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <Sparkles size={14} className="text-emerald-500" /> Plata salvada
              </span>
              {saved.noData ? (
                <span className="mt-1.5 block text-sm text-slate-600 dark:text-slate-300">Se calcula cuando registres gastos este mes</span>
              ) : (
                <span className="mt-1 block text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-300">{money(saved.total)}</span>
              )}
            </button>
            <button onClick={() => go('progreso')} className="rounded-3xl bg-white p-4 text-left ring-1 ring-slate-200 dark:bg-[#12141f] dark:ring-white/5">
              <span className="text-xs text-slate-500 dark:text-slate-400">Retos de la semana</span>
              {activeCh.length === 0 ? (
                <span className="mt-1.5 flex items-center gap-1 text-sm font-semibold text-violet-600 dark:text-violet-300">
                  Elige tus retos <ChevronRight size={16} />
                </span>
              ) : (
                <span className="mt-1.5 flex gap-1.5">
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

          {/* Bolsillos */}
          <section className="rounded-3xl bg-white ring-1 ring-slate-200 dark:bg-[#12141f] dark:ring-white/5">
            <div className="flex items-center justify-between px-5 pt-5">
              <h2 className="text-base font-semibold">Bolsillos</h2>
              <button onClick={() => go('bolsillos')} className="text-sm font-medium text-violet-600 hover:underline dark:text-violet-300">
                Ver todo
              </button>
            </div>
            {bucketsEmpty ? (
              <div className="px-5 pb-5 pt-3">
                <div className="flex -space-x-2">
                  {data.buckets.slice(0, 5).map((b) => (
                    <span key={b.id} className="rounded-2xl ring-4 ring-white dark:ring-[#12141f]">
                      <BucketIcon id={b.id} size={36} />
                    </span>
                  ))}
                </div>
                <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
                  Todavía no has separado plata. Cuando registres tu quincena, la app aparta{' '}
                  <strong className="text-slate-900 dark:text-white">{formatCOP(porQuincena)}</strong> para arriendo, servicios e internet, y te dice cuánto te queda para vivir.
                </p>
                <Button className="mt-4 w-full" onClick={() => register('ingreso')}>
                  <span className="flex items-center justify-center gap-2">
                    <Wallet size={18} /> Registrar mi quincena
                  </span>
                </Button>
              </div>
            ) : (
              <ul className="mt-2 pb-2">
                {data.buckets
                  .filter((b) => (balances.get(b.id) ?? 0) !== 0 || b.goal)
                  .map((b) => {
                    const bal = balances.get(b.id) ?? 0
                    return (
                      <li key={b.id} className="flex items-center gap-3 px-5 py-3">
                        <BucketIcon id={b.id} size={42} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold">{b.name}</p>
                          {b.goal ? (
                            <div className="mt-1.5">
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
            )}
            {!bucketsEmpty && (
              <p className="mx-5 mb-5 rounded-2xl bg-slate-50 p-3 text-sm dark:bg-white/5">
                Si el salario no llega, aguantas <strong>{dias} días</strong> con tus ahorros.
              </p>
            )}
          </section>

          <button onClick={() => go('analisis')} className="flex w-full items-center justify-between gap-3 rounded-3xl bg-gradient-to-br from-violet-600/20 to-fuchsia-600/10 p-5 text-left ring-1 ring-violet-500/20 hover:from-violet-600/25">
            <span>
              <span className="block font-semibold text-violet-800 dark:text-violet-100">Análisis de tus gastos</span>
              <span className="mt-0.5 block text-sm text-slate-600 dark:text-slate-400">Categorías, tendencias, días y a dónde se va tu plata</span>
            </span>
            <ChevronRight size={22} className="shrink-0 text-violet-500" />
          </button>
        </div>
      </div>
    </div>
  )
}
