import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { db } from '../lib/db'
import { cancelPending, checkinToday, pendingToWish, saveMovement } from '../lib/actions'
import { evaluate } from '../lib/challenges'
import { activeDays, levelFor, SAVINGS, savedMoney, totalXp, xpEvents } from '../lib/rewards'
import {
  bucketBalance,
  cashBalance,
  cushionDays,
  historicAverages,
  inMonth,
  monthIndicators,
  semaforo,
  spentByCategory,
  WATCHED,
} from '../lib/budget'
import { addDays, formatCOP, monthKey, monthLabel, parseISO, prevMonthKey, todayISO, toISO, weekStart } from '../lib/money'
import { Button, Card, LightBadge, Money, pct, Progress, Ring, snapshotOf, toast, type Data } from '../ui'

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

export default function Inicio({ data, go }: { data: Data; go: (tab: string) => void }) {
  const today = todayISO()
  const mk = monthKey(today)
  const movsMonth = inMonth(data.movements, mk)
  const savingsIds = new Set(SAVINGS)
  const savingsTxsMonth = data.bucketTxs.filter((t) => savingsIds.has(t.bucketId) && monthKey(t.date) === mk)
  const ind = monthIndicators(movsMonth, savingsTxsMonth, data.categories, data.salarioFijo)
  const prevTransport = spentByCategory(inMonth(data.movements, prevMonthKey(mk))).get('transporte') ?? 0

  const balances = new Map(data.buckets.map((b) => [b.id, bucketBalance(b.id, data.bucketTxs)]))
  const reserved = [...balances.values()].reduce((s, v) => s + Math.max(0, v), 0)
  // Una sola cuenta física (Nequi): el saldo incluye lo personal y lo de los negocios
  const cashPersonal = cashBalance(data.saldoInicial, data.movements, 'todo')
  const disponible = cashPersonal - reserved
  const savings = (balances.get('colchon') ?? 0) + (balances.get('emergencia') ?? 0)
  const dias = cushionDays(savings, data.salarioFijo)

  const payday = lastPayday(today)
  const salaryArrived = data.movements.some((m) => m.type === 'ingreso' && m.categoryId === 'ing_salario' && m.date >= addDays(payday, -3))
  const daysLate = Math.round((parseISO(today).getTime() - parseISO(payday).getTime()) / 86_400_000)
  const lateAlert = data.movements.some((m) => m.categoryId === 'ing_salario') && !salaryArrived && daysLate >= 2

  const spent = spentByCategory(movsMonth)
  const hist = historicAverages(data.movements, mk)
  const chart = data.categories
    .filter((c) => c.group === 'gasto' && (spent.get(c.id) ?? 0) > 0)
    .map((c) => ({ name: c.name.replace('Negocio: ', 'Neg: '), value: spent.get(c.id) ?? 0, light: semaforo(spent.get(c.id) ?? 0, c.monthlyLimit) }))
    .sort((a, b) => b.value - a.value)
  const color = { verde: '#10b981', amarillo: '#f59e0b', rojo: '#ef4444', sin: '#6366f1' }

  const snap = snapshotOf(data, today)
  const lvl = levelFor(totalXp(xpEvents(snap)))
  const saved = savedMoney(snap, mk)
  const activeCh = data.challenges.filter((c) => c.status === 'activo' && c.weekStart === weekStart(today))
  const loggedToday = activeDays(snap).has(today)
  const vivienda = ['arriendo', 'servicios', 'internet'].reduce((a, id) => a + (data.categories.find((c) => c.id === id)?.monthlyLimit ?? 0), 0)

  const ripe = data.pending.filter((p) => Date.now() - p.createdAt >= 24 * 3_600_000)
  const waiting = data.pending.length - ripe.length

  return (
    <div className="space-y-4">
      <header className="flex items-end justify-between gap-3">
        <div>
          <p className="text-sm text-slate-500 capitalize">{monthLabel(mk)}</p>
          <h1 className="text-xl font-bold">Hola 👋</h1>
        </div>
        {!data.modoSerio && (
          <button onClick={() => go('progreso')} className="w-40 text-right" aria-label={`Nivel ${lvl.level}, ${lvl.name}. Ver progreso`}>
            <span className="text-xs text-slate-500">
              Nivel {lvl.level} · <strong className="text-slate-800 dark:text-slate-100">{lvl.name}</strong>
            </span>
            <span className="mt-1 block h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <span className="block h-full rounded-full bg-gradient-to-r from-indigo-500 to-fuchsia-500" style={{ width: `${Math.round(lvl.progress * 100)}%` }} />
            </span>
          </button>
        )}
      </header>

      {lateAlert && (
        <div role="alert" className="rounded-2xl bg-amber-100 p-4 text-sm text-amber-900 dark:bg-amber-900/40 dark:text-amber-100">
          <strong>El salario del {payday.slice(8)} no ha llegado</strong> ({daysLate} días de retraso). Con tu colchón aguantas{' '}
          <strong>{dias} días</strong>. Evita gastos flexibles hasta que llegue.
        </div>
      )}

      {cashPersonal < 0 && (
        <div role="alert" className="rounded-2xl bg-red-100 p-4 text-sm text-red-900 dark:bg-red-900/40 dark:text-red-100">
          <strong>Tu saldo da negativo ({formatCOP(cashPersonal)}).</strong> Una cuenta real no puede quedar así, entonces algo está mal cargado. Revisa:
          <ul className="mt-1 list-disc pl-5">
            <li>el saldo inicial, en Más → Ajustes (es el "saldo anterior" de tu primer extracto);</li>
            <li>si importaste un mismo movimiento dos veces (en Movimientos, busca la descripción).</li>
          </ul>
        </div>
      )}

      {ripe.map((p) => {
        const cat = data.categories.find((c) => c.id === p.draft.categoryId)
        return (
          <Card key={p.id} title="Pasaron 24 horas: ¿todavía lo quieres?">
            <p className="mb-3 text-sm">
              {cat?.emoji} {cat?.name}: <strong>{formatCOP(p.draft.amount)}</strong> {p.draft.note && `· ${p.draft.note}`}
            </p>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                className="flex-1"
                onClick={async () => {
                  await cancelPending(p)
                  toast(`Te ahorraste ${formatCOP(p.draft.amount)} 💪 (+25 XP)`)
                }}
              >
                Ya no
              </Button>
              <Button
                variant="ghost"
                className="flex-1"
                onClick={async () => {
                  await pendingToWish(p)
                  toast('Pasó a tu lista de deseos: cómpralo con plata de premios')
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
                Sí, lo compré
              </Button>
            </div>
          </Card>
        )
      })}
      {waiting > 0 && <p className="text-xs text-slate-500">{waiting} compra(s) en pausa de 24 horas.</p>}

      <Card>
        <p className="text-sm text-slate-500">Disponible para vivir</p>
        <Money value={disponible} className={`text-4xl font-extrabold ${disponible < 0 ? 'text-red-600' : ''}`} />
        <p className="mt-1 text-xs text-slate-500">
          Saldo en tu cuenta {formatCOP(cashPersonal)} − separado en bolsillos {formatCOP(reserved)}
        </p>
        <div className="mt-3 flex gap-2">
          <Button className="flex-1 py-3" onClick={() => go('registrar')}>
            ＋ Registrar
          </Button>
          {!loggedToday && (
            <Button
              variant="secondary"
              className="py-3"
              onClick={async () => {
                await checkinToday()
                toast('Anotado: hoy no gastaste nada 🙌')
              }}
            >
              Hoy no gasté
            </Button>
          )}
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-3">
        <button onClick={() => go('progreso')} className="rounded-2xl bg-emerald-50 p-4 text-left ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:ring-emerald-900">
          <span className="text-xs text-emerald-800 dark:text-emerald-300">Plata salvada este mes</span>
          {saved.noData ? (
            <span className="mt-1 block text-sm font-semibold text-emerald-800 dark:text-emerald-300">Sin movimientos este mes todavía</span>
          ) : (
            <span className="mt-1 block text-2xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-300">{formatCOP(saved.total)}</span>
          )}
        </button>
        <button onClick={() => go('progreso')} className="rounded-2xl bg-white p-4 text-left ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
          <span className="text-xs text-slate-500">Retos de la semana</span>
          {activeCh.length === 0 ? (
            <span className="mt-1 block text-sm font-semibold text-indigo-600 dark:text-indigo-300">Elige tus retos →</span>
          ) : (
            <span className="mt-1 flex gap-1">
              {activeCh.map((c) => {
                const ev = evaluate(c, snap)
                return (
                  <Ring key={c.id} pct={ev.pct} size={40} stroke={5} color={ev.failed ? '#ef4444' : '#6366f1'} label={`${c.title}: ${ev.label}`}>
                    {ev.failed ? '✕' : ''}
                  </Ring>
                )
              })}
            </span>
          )}
        </button>
      </div>

      <Card title="Bolsillos" right={<button className="text-sm text-indigo-600 dark:text-indigo-300" onClick={() => go('bolsillos')}>Ver</button>}>
        <ul className="space-y-3">
          {data.buckets.map((b) => {
            const bal = balances.get(b.id) ?? 0
            return (
              <li key={b.id}>
                <div className="flex justify-between text-sm">
                  <span>
                    {b.emoji} {b.name}
                  </span>
                  <span className="tabular-nums font-semibold">
                    {formatCOP(bal)}
                    {b.goal ? <span className="font-normal text-slate-500"> / {formatCOP(b.goal)}</span> : null}
                  </span>
                </div>
                {b.goal ? <Progress value={bal} max={b.goal} /> : null}
              </li>
            )
          })}
        </ul>
        <p className="mt-3 rounded-xl bg-slate-50 p-2 text-sm dark:bg-slate-800">
          🛟 Si el salario no llega, aguantas <strong>{dias} días</strong> con tus ahorros.
        </p>
      </Card>

      <Card title="Semáforo" right={<button className="text-sm text-indigo-600 dark:text-indigo-300" onClick={() => go('presupuesto')}>Presupuesto</button>}>
        <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
          {data.categories
            .filter((c) => c.group === 'gasto' && c.monthlyLimit)
            .map((c) => (
              <li key={c.id} className="flex items-center justify-between py-2">
                <span>
                  {c.emoji} {c.name}
                </span>
                <LightBadge light={semaforo(spent.get(c.id) ?? 0, c.monthlyLimit)} />
              </li>
            ))}
        </ul>
      </Card>

      <Card title="Indicadores del mes">
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <Ind label="Ingresos personales" value={formatCOP(ind.ingresosPersonal)} hint={`Salario fijo: ${formatCOP(data.salarioFijo)}`} />
          <Ind label="Gastos personales" value={formatCOP(ind.gastosPersonal)} />
          <Ind label="Tasa de ahorro" value={pct(ind.tasaAhorro)} hint="Meta: 10 % o más" ok={ind.tasaAhorro === null ? null : ind.tasaAhorro >= 0.1} />
          <Ind label="Vivienda / salario" value={vivienda ? pct(vivienda / (data.salarioFijo || 1)) : '–'} hint={vivienda ? `Te quedan ${formatCOP(data.salarioFijo - vivienda)} para lo demás` : undefined} />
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
      </Card>

      <Card title="Gasto por categoría este mes">
        {chart.length === 0 ? (
          <p className="text-sm text-slate-500">Todavía no hay gastos este mes.</p>
        ) : (
          <div style={{ height: Math.max(120, chart.length * 34) }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart} layout="vertical" margin={{ left: 0, right: 12 }}>
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 12, fill: 'currentColor' }} />
                <Tooltip formatter={(v) => formatCOP(Number(v))} cursor={{ fill: 'rgba(99,102,241,.08)' }} />
                <Bar dataKey="value" radius={[0, 6, 6, 0]} maxBarSize={24}>
                  {chart.map((c) => (
                    <Cell key={c.name} fill={color[c.light]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>

      {hist.months > 0 && (
        <Card title={`Frente a tu promedio de ${hist.months === 1 ? 'el mes anterior' : `los ${hist.months} meses anteriores`}`}>
          <ul className="space-y-3 text-sm">
            {WATCHED.filter((id) => (hist.avg.get(id) ?? 0) > 0).map((id) => {
              const avg = hist.avg.get(id) ?? 0
              const c = data.categories.find((x) => x.id === id)
              const now = spent.get(id) ?? 0
              const light = now > avg ? 'rojo' : now >= avg * 0.8 ? 'amarillo' : 'verde'
              return (
                <li key={id}>
                  <div className="flex justify-between">
                    <span>
                      {c?.emoji} {c?.name}
                    </span>
                    <span className="tabular-nums">
                      {formatCOP(now)} <span className="text-slate-500">/ {formatCOP(avg)}</span>
                    </span>
                  </div>
                  <Progress value={now} max={avg} light={light} />
                </li>
              )
            })}
          </ul>
          <p className="mt-3 text-xs text-slate-500">Promedio de tus movimientos registrados o importados. La meta es quedar muy por debajo de la barra completa.</p>
        </Card>
      )}

    </div>
  )
}

function Ind({ label, value, hint, ok }: { label: string; value: string; hint?: string; ok?: boolean | null }) {
  return (
    <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 flex items-center gap-1 text-base font-bold tabular-nums">
        {ok === true && <span aria-label="cumple">✅</span>}
        {ok === false && <span aria-label="no cumple">⚠️</span>}
        {value}
      </dd>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  )
}
