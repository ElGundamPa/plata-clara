import { useMemo, useState, type ReactNode } from 'react'
import { Bar, BarChart, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ChevronRight, CircleAlert, CircleCheck, Info, Lightbulb, TrendingDown, TrendingUp } from 'lucide-react'
import {
  accountResults,
  byCategory,
  byWeekday,
  inRange,
  insights,
  leaks,
  monthlySeries,
  PERIOD_OPTIONS,
  periodRange,
  previousRange,
  SAVING_BUCKETS,
  topNotes,
  totals,
  variation,
  type Insight,
  type PeriodKind,
} from '../lib/analysis'
import { inMonth, monthIndicators, semaforo, spentByCategory } from '../lib/budget'
import { fmtDate, formatCOP, monthKey, monthLabel, prevMonthKey, todayISO } from '../lib/money'
import { CatIcon, catColor } from '../icons'
import { LightBadge, pct, Progress, type Data } from '../ui'


const GREEN = '#22c55e'
const ROSE = '#f43f5e'
const VIOLET = '#8b5cf6'
const tooltipStyle = { borderRadius: 12, border: 'none', background: '#1e2130', color: '#f1f5f9', fontSize: 12 }

function Panel({ title, right, children, label }: { title?: string; right?: ReactNode; children: ReactNode; label?: string }) {
  return (
    <section aria-label={label ?? title} className="rounded-3xl bg-white p-4 ring-1 ring-slate-200 dark:bg-[#12141f] dark:ring-white/5">
      {title && (
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-800 dark:text-slate-100">{title}</h2>
          {right}
        </div>
      )}
      {children}
    </section>
  )
}

/** Variación con flecha y signo, para no depender solo del color. */
function Delta({ value, goodWhenUp, suffix }: { value: number | null; goodWhenUp: boolean; suffix?: string }) {
  if (value === null) return <span className="text-xs text-slate-500 dark:text-slate-400">Sin comparación</span>
  const r = Math.round(value * 100)
  if (r === 0) return <span className="text-xs text-slate-500 dark:text-slate-400">Igual{suffix ? ` ${suffix}` : ''}</span>
  const up = r > 0
  const good = up === goodWhenUp
  const I = up ? TrendingUp : TrendingDown
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium tabular-nums ${good ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
      <I size={14} aria-hidden />
      {up ? '+' : '−'}
      {Math.abs(r)} %{suffix ? <span className="font-normal text-slate-500 dark:text-slate-400"> {suffix}</span> : null}
    </span>
  )
}

function Kpi({ label, value, delta, goodWhenUp, tone }: { label: string; value: string; delta: number | null; goodWhenUp: boolean; tone?: string }) {
  return (
    <div className="rounded-2xl bg-slate-50 p-3 dark:bg-white/[0.03]">
      <p className="text-xs text-slate-500 dark:text-slate-400">{label}</p>
      <p className={`mt-0.5 truncate text-lg font-bold tabular-nums ${tone ?? ''}`}>{value}</p>
      <Delta value={delta} goodWhenUp={goodWhenUp} />
    </div>
  )
}

const INSIGHT_LOOK: Record<Insight['tone'], { icon: typeof Info; cls: string; sr: string }> = {
  info: { icon: Lightbulb, cls: 'text-violet-600 dark:text-violet-400 bg-violet-500/10', sr: 'Dato' },
  good: { icon: CircleCheck, cls: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10', sr: 'Bien' },
  warn: { icon: CircleAlert, cls: 'text-rose-600 dark:text-rose-400 bg-rose-500/10', sr: 'Atención' },
}

function Ind({ label, value, hint, ok }: { label: string; value: string; hint?: string; ok?: boolean | null }) {
  return (
    <div className="rounded-2xl bg-slate-50 p-3 dark:bg-white/[0.03]">
      <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="mt-0.5 flex items-center gap-1 text-base font-bold tabular-nums">
        {ok === true && <CircleCheck size={16} className="shrink-0 text-emerald-500" aria-label="cumple" />}
        {ok === false && <CircleAlert size={16} className="shrink-0 text-rose-500" aria-label="no cumple" />}
        {value}
      </dd>
      {hint && <p className="text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
    </div>
  )
}

export default function Analisis({ data, onOpenCategory }: { data: Data; onOpenCategory: (id: string) => void }) {
  const today = todayISO()
  // Si el mes actual aún no tiene movimientos (p. ej. falta importar el extracto), abre en el mes anterior
  const [kind, setKind] = useState<PeriodKind>(() => (data.movements.some((m) => monthKey(m.date) === monthKey(today)) ? 'mes' : 'mes_anterior'))

  const a = useMemo(() => {
    const range = periodRange(kind, today)
    const prevR = previousRange(range)
    const cur = inRange(data.movements, range)
    const prev = inRange(data.movements, prevR)
    const savingTxs = data.bucketTxs.filter((t) => SAVING_BUCKETS.includes(t.bucketId))
    return {
      range,
      prevR,
      cur,
      empty: cur.length === 0,
      t: totals(cur, inRange(savingTxs, range)),
      p: totals(prev, inRange(savingTxs, prevR)),
      cats: byCategory(cur, prev, data.categories),
      week: byWeekday(cur),
      notes: topNotes(cur, 8),
      series: monthlySeries(data.movements, monthKey(range.end), 6),
      accounts: accountResults(cur),
      leak: leaks(data.movements, range, data.categories),
      tips: insights(cur, prev, data.categories),
    }
  }, [kind, today, data.movements, data.bucketTxs, data.categories])

  // Semáforo e indicadores: el mes en que termina el periodo.
  const mk = monthKey(a.range.end)
  const movsMonth = inMonth(data.movements, mk)
  const savingsMonth = data.bucketTxs.filter((t) => SAVING_BUCKETS.includes(t.bucketId) && monthKey(t.date) === mk)
  const ind = monthIndicators(movsMonth, savingsMonth, data.categories, data.salarioFijo)
  const spentMonth = spentByCategory(movsMonth)
  const prevTransport = spentByCategory(inMonth(data.movements, prevMonthKey(mk))).get('transporte') ?? 0
  const viviendaLimit = ['arriendo', 'servicios', 'internet'].reduce((s, id) => s + (data.categories.find((c) => c.id === id)?.monthlyLimit ?? 0), 0)
  const limited = data.categories.filter((c) => c.group === 'gasto' && c.monthlyLimit)

  const totalSpent = a.cats.reduce((s, r) => s + r.amount, 0)
  const donut = a.cats.map((r) => ({ name: r.name, value: r.amount, color: r.id ? catColor(r.id) : '#64748b' }))
  const weekMax = Math.max(...a.week.map((w) => w.total))
  const notesMax = a.notes[0]?.total ?? 0
  const rangeText = `${fmtDate(a.range.start)} al ${fmtDate(a.range.end)}`
  const prevText = `${fmtDate(a.prevR.start)} al ${fmtDate(a.prevR.end)}`
  const hasNeg = a.accounts.negocio.ingresos > 0 || a.accounts.negocio.gastos > 0

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-xl font-bold">Análisis</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">En qué se va la plata y cómo vas frente al periodo anterior.</p>
      </header>

      <div role="radiogroup" aria-label="Periodo" className="-mx-4 overflow-x-auto px-4">
        <div className="flex min-w-max gap-1 rounded-2xl bg-slate-100 p-1 dark:bg-white/5">
          {PERIOD_OPTIONS.map((o) => (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={kind === o.value}
              onClick={() => setKind(o.value)}
              className={`whitespace-nowrap rounded-xl px-3 py-2 text-sm font-medium transition-colors motion-reduce:transition-none ${
                kind === o.value ? 'bg-violet-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Del {rangeText}, comparado con el {prevText}.
      </p>

      <Panel label="Resumen del periodo">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="Entró" value={formatCOP(a.t.entro)} delta={a.empty ? null : variation(a.t.entro, a.p.entro)} goodWhenUp tone="text-emerald-600 dark:text-emerald-400" />
          <Kpi label="Salió" value={formatCOP(a.t.salio)} delta={a.empty ? null : variation(a.t.salio, a.p.salio)} goodWhenUp={false} />
          <Kpi
            label="Neto"
            value={formatCOP(a.t.neto)}
            delta={a.empty ? null : variation(a.t.neto, a.p.neto)}
            goodWhenUp
            tone={a.t.neto < 0 ? 'text-rose-600 dark:text-rose-400' : undefined}
          />
          <Kpi
            label="Tasa de ahorro"
            value={pct(a.t.tasaAhorro)}
            delta={a.t.tasaAhorro !== null && a.p.tasaAhorro !== null ? variation(a.t.tasaAhorro, a.p.tasaAhorro) : null}
            goodWhenUp
          />
        </div>
      </Panel>

      <Panel title="Lo que dicen tus números">
        <ul className="space-y-2">
          {a.tips.map((tip) => {
            const look = INSIGHT_LOOK[tip.tone]
            const I = look.icon
            return (
              <li key={tip.text} className="flex items-start gap-3 text-sm">
                <span className={`mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-xl ${look.cls}`}>
                  <I size={16} aria-hidden />
                  <span className="sr-only">{look.sr}</span>
                </span>
                <span className="pt-1">{tip.text}</span>
              </li>
            )
          })}
        </ul>
      </Panel>

      <div className="space-y-4 lg:columns-2 lg:gap-4 lg:space-y-0 lg:[&>*]:mb-4 lg:[&>*]:break-inside-avoid">
      <Panel title="Gasto por categoría">
        {a.cats.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">No hay gastos en este periodo.</p>
        ) : (
          <>
            <div
              className="relative mx-auto h-52 w-full max-w-xs"
              role="img"
              aria-label={`Dona del gasto por categoría. Total ${formatCOP(totalSpent)}. ${a.cats
                .slice(0, 5)
                .map((r) => `${r.name}: ${Math.round(r.share * 100)} %`)
                .join(', ')}.`}
            >
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={donut} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="92%" paddingAngle={2} stroke="none" isAnimationActive={false}>
                    {donut.map((d) => (
                      <Cell key={d.name} fill={d.color} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v) => formatCOP(Number(v))} contentStyle={tooltipStyle} itemStyle={{ color: '#f1f5f9' }} />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-xs text-slate-500 dark:text-slate-400">Total</span>
                <span className="text-lg font-bold tabular-nums">{formatCOP(totalSpent)}</span>
              </div>
            </div>
            <ul className="mt-3 divide-y divide-slate-100 dark:divide-white/5">
              {a.cats.map((r) => {
                const body = (
                  <>
                    <CatIcon id={r.id} type="gasto" size={36} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{r.name}</span>
                      <span className="block text-xs tabular-nums text-slate-500 dark:text-slate-400">{Math.round(r.share * 100)} % del gasto</span>
                    </span>
                    <span className="text-right">
                      <span className="block text-sm font-semibold tabular-nums">{formatCOP(r.amount)}</span>
                      <Delta value={r.delta} goodWhenUp={false} />
                    </span>
                  </>
                )
                return (
                  <li key={r.id ?? 'sin'}>
                    {r.id ? (
                      <button
                        type="button"
                        onClick={() => onOpenCategory(r.id!)}
                        className="flex w-full items-center gap-3 rounded-xl py-2.5 text-left transition-colors hover:bg-slate-50 motion-reduce:transition-none dark:hover:bg-white/[0.03]"
                        aria-label={`${r.name}: ${formatCOP(r.amount)}, ${Math.round(r.share * 100)} % del gasto. Ver movimientos`}
                      >
                        {body}
                        <ChevronRight size={16} className="shrink-0 text-slate-400" aria-hidden />
                      </button>
                    ) : (
                      <div className="flex items-center gap-3 py-2.5">
                        {body}
                        <span className="w-4 shrink-0" />
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </Panel>

      <Panel title="Entradas y salidas por mes">
        <div className="h-56" role="img" aria-label={`Entradas y salidas de los últimos 6 meses. ${a.series.map((s) => `${s.label}: entró ${formatCOP(s.entradas)}, salió ${formatCOP(s.salidas)}`).join('; ')}.`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={a.series} margin={{ left: 0, right: 0, top: 8, bottom: 0 }} barGap={2}>
              <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: '#94a3b8' }} />
              <YAxis hide />
              <Tooltip formatter={(v) => formatCOP(Number(v))} contentStyle={tooltipStyle} itemStyle={{ color: '#f1f5f9' }} cursor={{ fill: 'rgba(139,92,246,.08)' }} />
              <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="entradas" name="Entradas" fill={GREEN} radius={[6, 6, 0, 0]} maxBarSize={18} isAnimationActive={false} />
              <Bar dataKey="salidas" name="Salidas" fill={ROSE} radius={[6, 6, 0, 0]} maxBarSize={18} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Panel>

      <Panel title="Gasto por día de la semana">
        {weekMax === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">No hay gastos en este periodo.</p>
        ) : (
          <>
            <div className="h-44" role="img" aria-label={`Gasto por día de la semana. ${a.week.map((w) => `${w.label}: ${formatCOP(w.total)}`).join(', ')}.`}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={a.week} margin={{ left: 0, right: 0, top: 8, bottom: 0 }}>
                  <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: '#94a3b8' }} />
                  <YAxis hide />
                  <Tooltip formatter={(v) => formatCOP(Number(v))} contentStyle={tooltipStyle} itemStyle={{ color: '#f1f5f9' }} cursor={{ fill: 'rgba(139,92,246,.08)' }} />
                  <Bar dataKey="total" name="Gasto" radius={[6, 6, 0, 0]} maxBarSize={28} isAnimationActive={false}>
                    {a.week.map((w) => (
                      <Cell key={w.day} fill={w.total === weekMax ? VIOLET : 'rgba(139,92,246,.35)'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-2 text-sm">
              El día que más gastas es el <strong>{a.week.find((w) => w.total === weekMax)?.label}</strong>:{' '}
              <span className="tabular-nums">{formatCOP(weekMax)}</span> en el periodo.
            </p>
          </>
        )}
      </Panel>

      <Panel title="¿A quién o dónde se va la plata?">
        {a.notes.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">Los gastos de este periodo no tienen descripción.</p>
        ) : (
          <ol className="space-y-3">
            {a.notes.map((x, i) => (
              <li key={x.note}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate">
                    <span className="mr-2 tabular-nums text-slate-400">{i + 1}.</span>
                    {x.note}
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums">{formatCOP(x.total)}</span>
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-white/5">
                    <div className="h-full rounded-full bg-violet-500" style={{ width: `${notesMax ? (x.total / notesMax) * 100 : 0}%` }} />
                  </div>
                  <span className="shrink-0 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    {x.count} {x.count === 1 ? 'vez' : 'veces'}
                  </span>
                </div>
              </li>
            ))}
          </ol>
        )}
      </Panel>

      <Panel title="Personal frente a negocio">
        <div className="grid grid-cols-2 gap-3">
          {(['personal', 'negocio'] as const).map((acc) => {
            const r = a.accounts[acc]
            const empty = acc === 'negocio' && !hasNeg
            return (
              <div key={acc} className="rounded-2xl bg-slate-50 p-3 dark:bg-white/[0.03]">
                <p className="text-xs text-slate-500 dark:text-slate-400">{acc === 'personal' ? 'Personal' : 'Negocios'}</p>
                <p className={`mt-0.5 text-lg font-bold tabular-nums ${r.resultado < 0 ? 'text-rose-600 dark:text-rose-400' : ''}`}>{formatCOP(r.resultado)}</p>
                {empty ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">Sin movimientos de negocio</p>
                ) : (
                  <>
                    <p className="text-xs tabular-nums text-slate-500 dark:text-slate-400">Ingresos {formatCOP(r.ingresos)}</p>
                    <p className="text-xs tabular-nums text-slate-500 dark:text-slate-400">Gastos {formatCOP(r.gastos)}</p>
                    <p className="mt-1 text-xs font-medium">{r.resultado >= 0 ? 'Te deja plata' : 'Te está quitando plata'}</p>
                  </>
                )}
              </div>
            )
          })}
        </div>
      </Panel>

      {a.leak.months > 0 && a.leak.rows.length > 0 && (
        <Panel title="Fugas frente a tu promedio">
          <ul className="space-y-3 text-sm">
            {a.leak.rows.map((r) => (
              <li key={r.id}>
                <div className="flex items-center gap-3">
                  <CatIcon id={r.id} size={32} />
                  <span className="min-w-0 flex-1 truncate">{r.name}</span>
                  <span className="shrink-0 text-right tabular-nums">
                    {formatCOP(r.now)} <span className="text-slate-500 dark:text-slate-400">/ {formatCOP(r.avg)}</span>
                  </span>
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <div className="flex-1">
                    <Progress value={r.now} max={r.avg} light={r.light} />
                  </div>
                  <LightBadge light={r.light} />
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            Gasto {a.range.months > 1 ? 'mensual promedio del periodo' : 'del mes'} frente al promedio de{' '}
            {a.leak.months === 1 ? 'el mes anterior' : `los ${a.leak.months} meses anteriores`}. La meta es quedar por debajo de la barra completa.
          </p>
        </Panel>
      )}

      {limited.length > 0 && (
        <Panel title={`Semáforo de ${monthLabel(mk)}`}>
          <ul className="divide-y divide-slate-100 text-sm dark:divide-white/5">
            {limited.map((c) => {
              const spent = spentMonth.get(c.id) ?? 0
              return (
                <li key={c.id} className="flex items-center gap-3 py-2">
                  <CatIcon id={c.id} size={32} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{c.name}</span>
                    <span className="block text-xs tabular-nums text-slate-500 dark:text-slate-400">
                      {formatCOP(spent)} de {formatCOP(c.monthlyLimit ?? 0)}
                    </span>
                  </span>
                  <LightBadge light={semaforo(spent, c.monthlyLimit)} />
                </li>
              )
            })}
          </ul>
        </Panel>
      )}

      <Panel title={`Indicadores de ${monthLabel(mk)}`}>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <Ind label="Ingresos personales" value={formatCOP(ind.ingresosPersonal)} hint={data.salarioFijo ? `Salario fijo: ${formatCOP(data.salarioFijo)}` : undefined} />
          <Ind label="Gastos personales" value={formatCOP(ind.gastosPersonal)} />
          <Ind label="Tasa de ahorro" value={pct(ind.tasaAhorro)} hint="Meta: 10 % o más" ok={ind.tasaAhorro === null ? null : ind.tasaAhorro >= 0.1} />
          <Ind
            label="Vivienda / salario"
            value={viviendaLimit && data.salarioFijo ? pct(viviendaLimit / data.salarioFijo) : '–'}
            hint={viviendaLimit && data.salarioFijo ? `Te quedan ${formatCOP(data.salarioFijo - viviendaLimit)} para lo demás` : undefined}
          />
          <Ind
            label="Gasto flexible / ingreso"
            value={pct(ind.flexibleSobreIngreso)}
            hint="Meta: 30 % o menos"
            ok={ind.flexibleSobreIngreso === null ? null : ind.flexibleSobreIngreso <= 0.3}
          />
          <Ind label="Categorías en rojo" value={String(ind.categoriasEnRojo)} ok={ind.categoriasEnRojo === 0} />
          <Ind
            label="Transporte"
            value={formatCOP(ind.transporte)}
            hint={`Mes anterior: ${formatCOP(prevTransport)}`}
            ok={prevTransport === 0 || movsMonth.length === 0 ? null : ind.transporte <= prevTransport}
          />
          <Ind
            label="Resultado negocios"
            value={formatCOP(ind.negocioResultado)}
            hint={
              ind.negocioIngresos === 0 && ind.negocioGastos === 0
                ? 'Sin movimientos de negocio'
                : ind.negocioResultado >= 0
                  ? 'Te dejan plata'
                  : 'Te están quitando plata'
            }
            ok={ind.negocioIngresos === 0 && ind.negocioGastos === 0 ? null : ind.negocioResultado >= 0}
          />
        </dl>
      </Panel>
      </div>
    </div>
  )
}
