import { useEffect, useMemo, useState } from 'react'
import { Bar, BarChart, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { db, uid } from '../lib/db'
import { buyWish, checkinToday, settleChallenges } from '../lib/actions'
import { evaluate, proposeChallenges } from '../lib/challenges'
import { badges, dailyStreak, greenWeeks, healthScore, LEVELS, levelFor, maxActiveChallenges, SAVINGS, savedMoney, totalXp, weeklyStreak, xpEvents, activeDays } from '../lib/rewards'
import { bucketBalance } from '../lib/budget'
import { addDays, formatCOP, monthKey, monthLabel, prevMonthKey, todayISO, weekStart } from '../lib/money'
import { Button, Card, inputCls, MoneyInput, Progress, Ring, snapshotOf, toast, type Data } from '../ui'
import { CalendarCheck, CircleCheck, Flame, Footprints, Globe, Hand, HandCoins, LifeBuoy, Plus, ShieldCheck, Target, Trophy, Wallet, type LucideIcon } from 'lucide-react'
import { CatIcon } from '../icons'

const BADGE_ICONS: Record<string, LucideIcon> = {
  primeros: Footprints,
  racha7: Flame,
  racha30: Flame,
  colchon7: LifeBuoy,
  colchon30: ShieldCheck,
  verde: CircleCheck,
  freno: Hand,
  cobrador: HandCoins,
  cliente: Globe,
  ahorro10: Wallet,
  transporte: Footprints,
  retador: Target,
  revision: CalendarCheck,
}

function BadgeIcon({ id, done }: { id: string; done: boolean }) {
  const I = BADGE_ICONS[id] ?? Trophy
  return (
    <span
      aria-hidden
      className={`mb-1 flex h-10 w-10 items-center justify-center rounded-2xl ${done ? 'bg-amber-400/15 text-amber-400' : 'bg-white/5 text-slate-500'}`}
    >
      <I size={20} />
    </span>
  )
}

export default function Progreso({ data }: { data: Data }) {
  const today = todayISO()
  const s = useMemo(() => snapshotOf(data, today), [data, today])
  useEffect(() => {
    settleChallenges(s, data.premioPct, data.dificultad).then((won) => {
      for (const c of won) toast(`Ganaste: ${c.title}${c.reward ? ` · +${formatCOP(c.reward)} a Premios` : ''}`)
    })
    // solo al abrir la pantalla
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const xp = totalXp(xpEvents(s))
  const lvl = levelFor(xp)
  const events = xpEvents(s).slice(0, 8)
  const mk = monthKey(today)
  const saved = savedMoney(s, mk)
  const score = healthScore(s)
  const act = activeDays(s)
  const streak = dailyStreak(act, today)
  const green = weeklyStreak(greenWeeks(s), today, false)
  const reviews = weeklyStreak(data.reviews.map((r) => r.weekStart), today)
  const week = weekStart(today)
  const thisWeek = data.challenges.filter((c) => c.weekStart === week)
  const active = thisWeek.filter((c) => c.status === 'activo')
  const proposals = thisWeek.filter((c) => c.status === 'propuesto')
  const maxActive = maxActiveChallenges(lvl.level)
  const premios = bucketBalance('premios', data.bucketTxs)
  const arriendoDia = (data.categories.find((c) => c.id === 'arriendo')?.monthlyLimit ?? 0) / 30
  const colchonGoal = data.buckets.find((b) => b.id === 'colchon')?.goal ?? 0
  const catName = (id: string) => data.categories.find((c) => c.id === id)

  async function propose() {
    const props = proposeChallenges(s, lvl.level, data.dificultad)
    if (props.length === 0) return toast('Registra o importa algunos movimientos para que pueda calcular tus retos.', 'warn')
    await db.challenges.bulkAdd(props.map((p) => ({ ...p, id: uid() })))
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Progreso</h1>

      {!data.modoSerio && (
        <Card>
          <div className="flex items-center gap-4">
            <Ring pct={lvl.progress} size={72} stroke={8} label={`Nivel ${lvl.level}, ${Math.round(lvl.progress * 100)} % hacia el siguiente`}>
              <span className="text-lg">{lvl.level}</span>
            </Ring>
            <div className="min-w-0">
              <p className="text-xs text-slate-500">Nivel {lvl.level}</p>
              <p className="text-xl font-extrabold">{lvl.name}</p>
              <p className="text-sm text-slate-500 tabular-nums">
                {xp.toLocaleString('es-CO')} XP{lvl.next ? ` · faltan ${lvl.toNext.toLocaleString('es-CO')} para ${lvl.next.name}` : ''}
              </p>
            </div>
          </div>
          {lvl.next && <p className="mt-3 rounded-xl bg-violet-50 p-2 text-xs text-violet-900 dark:bg-violet-500/10 dark:text-violet-200">Nivel {lvl.next.level} desbloquea: {lvl.next.unlock}</p>}
        </Card>
      )}

      <Card title="Plata salvada este mes">
        {saved.noData && (
          <p className="mb-2 rounded-xl bg-slate-50 p-2 text-sm text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
            Todavía no hay movimientos este mes. Registra tus gastos (o importa el extracto) y aquí verás cuánto salvas frente a tu promedio.
          </p>
        )}
        <p className="text-4xl font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">{formatCOP(saved.total)}</p>
        {saved.total > 0 && !saved.noData && (
          <p className="mt-1 text-sm text-slate-500">
            {arriendoDia > 0 && `Equivale a ${Math.floor(saved.total / arriendoDia)} días de arriendo`}
            {colchonGoal > 0 && ` · ${Math.round((saved.total / colchonGoal) * 100)} % de tu colchón`}
          </p>
        )}
        <ul className="mt-3 space-y-1 text-sm">
          {[...saved.byCategory.entries()].map(([id, v]) => (
            <li key={id} className="flex justify-between">
              <span className="flex items-center gap-2">
                <CatIcon id={id} size={24} /> {catName(id)?.name}
              </span>
              <span className="tabular-nums">{formatCOP(v)}</span>
            </li>
          ))}
          {saved.cancelled > 0 && (
            <li className="flex justify-between">
              <span>Compras canceladas en pausa</span>
              <span className="tabular-nums">{formatCOP(saved.cancelled)}</span>
            </li>
          )}
        </ul>
        <p className="mt-2 text-xs text-slate-500">
          {saved.months > 0
            ? `Comparado con tu promedio de ${saved.months} mes(es) anteriores, solo hasta el último día del mes con movimientos.`
            : 'Importa tus extractos o registra un mes completo para calcular tu promedio.'}
        </p>
      </Card>

      <Card title="Retos de esta semana" right={<span className="text-xs text-slate-500">{active.length}/{maxActive} activos</span>}>
        {active.length === 0 && proposals.length === 0 && (
          <Button className="w-full" onClick={propose}>
            Ver mis retos de esta semana
          </Button>
        )}
        <ul className="space-y-3">
          {active.map((c) => {
            const ev = evaluate(c, s)
            const color = ev.failed ? '#ef4444' : c.kind === 'save' || c.kind === 'log_days' || c.kind === 'quotes' ? '#10b981' : ev.pct >= 0.8 ? '#f59e0b' : '#8b5cf6'
            return (
              <li key={c.id} className="flex items-center gap-3">
                <Ring pct={ev.pct} color={color} label={`${c.title}: ${ev.label}`}>
                  {Math.round(ev.pct * 100)}%
                </Ring>
                <div className="min-w-0">
                  <p className="text-sm font-semibold">{c.title}</p>
                  <p className={`text-xs ${ev.failed ? 'text-red-600 dark:text-red-400' : 'text-slate-500'}`}>
                    {ev.label} · termina el {addDays(c.weekStart, 6).slice(8)}/{addDays(c.weekStart, 6).slice(5, 7)}
                  </p>
                </div>
              </li>
            )
          })}
        </ul>
        {proposals.length > 0 && active.length >= maxActive && maxActive < 3 && (
          <p className="mt-3 text-xs text-slate-500">
            Tienes {maxActive === 1 ? 'tu reto' : 'tus retos'} de la semana. Sube al nivel {maxActive === 1 ? 2 : 5} para tener {maxActive + 1} retos activos.
          </p>
        )}
        {proposals.length > 0 && active.length < maxActive && (
          <>
            <p className="mb-2 mt-3 text-xs text-slate-500">Elige {maxActive === 1 ? '1 reto' : `hasta ${maxActive} retos`}. Calculados con tu promedio real.</p>
            <ul className="space-y-2">
              {proposals.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                  <div className="min-w-0 text-sm">
                    <p className="font-medium">{c.title}</p>
                    <p className="text-xs text-slate-500">
                      +{c.xp} XP{['max_spend', 'zero_spend'].includes(c.kind) ? ` · premio: ${Math.round(data.premioPct * 100)} % de lo que salves` : ''}
                    </p>
                  </div>
                  <Button
                    className="shrink-0 px-3 py-1.5 text-xs"
                    disabled={active.length >= maxActive}
                    onClick={async () => {
                      await db.challenges.update(c.id, { status: 'activo' })
                      toast('Reto aceptado')
                    }}
                  >
                    Aceptar
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )}
        {thisWeek.filter((c) => c.status === 'ganado').map((c) => (
          <p key={c.id} className="mt-2 text-sm text-emerald-700 dark:text-emerald-400">
            Ganado: {c.title}
            {c.reward ? ` · +${formatCOP(c.reward)} a Premios` : ''}
          </p>
        ))}
      </Card>

      <Card title="Rachas">
        <ul className="space-y-3 text-sm">
          <li className="flex items-center justify-between gap-2">
            <span>
              <Flame size={16} className="mr-1 inline text-orange-400" aria-hidden />Registro diario: <strong>{streak.current} días</strong> <span className="text-slate-500">(mejor: {streak.best})</span>
            </span>
            {!act.has(today) && (
              <Button
                variant="secondary"
                className="shrink-0 px-3 py-1.5 text-xs"
                onClick={async () => {
                  await checkinToday()
                  toast('Anotado: hoy no gastaste nada')
                }}
              >
                Hoy no gasté
              </Button>
            )}
          </li>
          <li>
            <CircleCheck size={16} className="mr-1 inline text-emerald-400" aria-hidden />Semanas en verde: <strong>{green.current}</strong> <span className="text-slate-500">(mejor: {green.best})</span>
          </li>
          <li>
            <CalendarCheck size={16} className="mr-1 inline text-violet-400" aria-hidden />Revisiones del domingo: <strong>{reviews.current}</strong> <span className="text-slate-500">(mejor: {reviews.best})</span>
          </li>
        </ul>
        <p className="mt-3 text-xs text-slate-500">Tienes 1 comodín por semana: si un día no registras, la racha no se pierde.</p>
      </Card>

      <Card title="Salud financiera">
        <div className="flex items-center gap-4">
          <Ring pct={score.total / 100} size={80} stroke={9} color={score.total >= 70 ? '#10b981' : score.total >= 40 ? '#f59e0b' : '#ef4444'} label={`Puntaje ${score.total} de 100`}>
            <span className="text-xl">{score.total}</span>
          </Ring>
          <div className="text-sm">
            {score.best ? (
              <>
                <p className="font-semibold">Lo que más te sube el puntaje:</p>
                <p className="text-slate-600 dark:text-slate-300">{score.best.tip}</p>
              </>
            ) : (
              <p className="font-semibold">¡Puntaje perfecto!</p>
            )}
          </div>
        </div>
        <ul className="mt-4 space-y-2 text-sm">
          {score.parts.map((p) => (
            <li key={p.key}>
              <div className="flex justify-between">
                <span>{p.label}</span>
                <span className="tabular-nums text-slate-500">
                  {p.score}/{p.max}
                </span>
              </div>
              <Progress value={p.score} max={p.max} light={p.score >= p.max * 0.8 ? 'verde' : p.score >= p.max * 0.4 ? 'amarillo' : 'rojo'} />
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-slate-500">El tamaño del arriendo no resta: se mide si está pagado o separado a tiempo.</p>
      </Card>

      <Premios data={data} premios={premios} />

      {!data.modoSerio && (
        <Card title="Insignias">
          <ul className="grid grid-cols-3 gap-2">
            {badges(s).map((b) => (
              <li
                key={b.id}
                title={b.how}
                className={`flex flex-col items-center rounded-xl p-2 text-center text-xs ring-1 ${
                  b.done ? 'bg-amber-50 ring-amber-200 dark:bg-amber-950/40 dark:ring-amber-900' : 'opacity-60 ring-slate-200 dark:ring-slate-800'
                }`}
              >
                <BadgeIcon id={b.id} done={b.done} />
                <span className="font-semibold">{b.name}</span>
                <span className="text-slate-500">{b.done ? 'Ganada' : b.progress || b.how}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {lvl.level >= 4 && <Tendencia data={data} />}
      {lvl.level >= 6 && <Proyeccion data={data} />}

      {!data.modoSerio && events.length > 0 && (
        <Card title="XP reciente">
          <ul className="space-y-1 text-sm">
            {events.map((e, i) => (
              <li key={i} className="flex justify-between gap-2">
                <span className="truncate">{e.label}</span>
                <span className="shrink-0 tabular-nums text-violet-600 dark:text-violet-300">+{e.xp}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {!data.modoSerio && (
        <details className="rounded-2xl bg-white p-4 text-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
          <summary className="cursor-pointer font-semibold">Todos los niveles</summary>
          <ul className="mt-2 space-y-1">
            {LEVELS.map((l) => (
              <li key={l.level} className={l.level <= lvl.level ? '' : 'text-slate-500'}>
                {l.level <= lvl.level ? 'Desbloqueado' : 'Bloqueado'} · {l.level}. {l.name} ({l.xp.toLocaleString('es-CO')} XP): {l.unlock}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

function Premios({ data, premios }: { data: Data; premios: number }) {
  const [name, setName] = useState('')
  const [price, setPrice] = useState(0)
  const open = data.wishes.filter((w) => !w.boughtAt)
  return (
    <Card title="Premios: plata sin culpa" right={<span className="font-bold tabular-nums">{formatCOP(premios)}</span>}>
      <p className="mb-3 text-xs text-slate-500">
        Cuando ganas un reto de gasto, el {Math.round(data.premioPct * 100)} % de lo que salvaste llega aquí (solo si tu colchón cubre 7 días o más). Úsalo en tu lista de deseos sin culpa.
      </p>
      <ul className="space-y-3">
        {open.map((w) => {
          const ok = premios >= w.price
          return (
            <li key={w.id}>
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="truncate">{w.name}</span>
                <span className="tabular-nums">{formatCOP(w.price)}</span>
              </div>
              <Progress value={premios} max={w.price} light={ok ? 'verde' : 'sin'} />
              <div className="mt-1 flex justify-end gap-2">
                <button className="text-xs text-slate-500" onClick={() => db.wishes.delete(w.id)}>
                  Quitar
                </button>
                {ok && (
                  <Button
                    className="px-3 py-1 text-xs"
                    onClick={async () => {
                      await buyWish(w)
                      toast(`¡Disfrútalo! ${w.name} se pagó con tus premios`)
                    }}
                  >
                    Comprar sin culpa
                  </Button>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      <div className="mt-3 grid grid-cols-[1fr_8rem_auto] gap-2">
        <input className={inputCls} placeholder="Algo que quieras" value={name} onChange={(e) => setName(e.target.value)} aria-label="Deseo" />
        <MoneyInput value={price} onChange={setPrice} label="Precio del deseo" />
        <Button
          className="px-3"
          disabled={!name.trim() || !price}
          onClick={async () => {
            await db.wishes.add({ id: uid(), name: name.trim(), price, categoryId: null, createdAt: Date.now() })
            setName('')
            setPrice(0)
          }}
        >
          <Plus size={18} aria-label="Agregar deseo" />
        </Button>
      </div>
    </Card>
  )
}

function Tendencia({ data }: { data: Data }) {
  const today = todayISO()
  const s = snapshotOf(data, today)
  const months: string[] = []
  let m = monthKey(today)
  for (let i = 0; i < 6; i++) {
    months.unshift(m)
    m = prevMonthKey(m)
  }
  const rows = months.map((mk) => ({
    mes: monthLabel(mk).slice(0, 3),
    'Plata salvada': savedMoney(s, mk).total,
    Ahorro: data.bucketTxs.filter((t) => t.amount > 0 && SAVINGS.includes(t.bucketId) && monthKey(t.date) === mk).reduce((a, t) => a + t.amount, 0),
  }))
  return (
    <Card title="Tendencia de 6 meses">
      <div style={{ height: 200 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows}>
            <XAxis dataKey="mes" tick={{ fontSize: 12, fill: 'currentColor' }} />
            <YAxis hide />
            <Tooltip formatter={(v) => formatCOP(Number(v))} />
            <Legend />
            <Bar dataKey="Plata salvada" fill="#10b981" radius={[4, 4, 0, 0]} />
            <Bar dataKey="Ahorro" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>
  )
}

function Proyeccion({ data }: { data: Data }) {
  const today = todayISO()
  const goal = data.buckets.find((b) => b.id === 'emergencia')?.goal ?? 0
  const have = bucketBalance('emergencia', data.bucketTxs)
  const months: string[] = []
  let m = prevMonthKey(monthKey(today))
  for (let i = 0; i < 3; i++) {
    months.push(m)
    m = prevMonthKey(m)
  }
  const avg = months.reduce((a, mk) => a + data.bucketTxs.filter((t) => t.bucketId === 'emergencia' && t.amount > 0 && monthKey(t.date) === mk).reduce((x, t) => x + t.amount, 0), 0) / 3
  const left = Math.max(0, goal - have)
  return (
    <Card title="Proyección del fondo de emergencia">
      {!goal ? (
        <p className="text-sm text-slate-500">Ponle una meta al fondo de emergencia en Bolsillos.</p>
      ) : left === 0 ? (
        <p className="text-sm">Tu fondo de emergencia está completo.</p>
      ) : avg <= 0 ? (
        <p className="text-sm">Te faltan {formatCOP(left)}. Con lo que has aportado en los últimos 3 meses, todavía no hay ritmo para proyectar.</p>
      ) : (
        <p className="text-sm">
          Aportando {formatCOP(avg)} al mes (tu promedio de 3 meses), completas los {formatCOP(goal)} en <strong>{Math.ceil(left / avg)} meses</strong>.
        </p>
      )}
    </Card>
  )
}
