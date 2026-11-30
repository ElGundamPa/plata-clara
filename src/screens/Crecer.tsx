import { useState } from 'react'
import { db, setSetting, uid } from '../lib/db'
import { advanceProject } from '../lib/actions'
import { businessByMonth, extraIncomeScenarios, funnelStats, housingGoal, incomeThisMonth, nextStage, p2pRates, rateCheck, STAGES } from '../lib/growth'
import { inMonth } from '../lib/budget'
import { fmtDate, formatCOP, monthKey, monthLabel, prevMonthKey, todayISO } from '../lib/money'
import type { Project } from '../lib/types'
import { Button, Card, inputCls, Modal, MoneyInput, pct, Progress, toast, type Data } from '../ui'

export default function Crecer({ data }: { data: Data }) {
  const mk = monthKey(todayISO())
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Crecer ingresos</h1>
      <p className="text-sm text-slate-600 dark:text-slate-400">
        Tu arriendo no se puede bajar: la palanca es ganar más. Aquí ves cuánto te falta y de dónde puede salir.
      </p>
      <MetaVivienda data={data} mk={mk} />
      <IngresoExtra data={data} mk={mk} />
      <Embudo data={data} />
      <Negocios data={data} mk={mk} />
      <TasaP2P data={data} />
    </div>
  )
}

function MetaVivienda({ data, mk }: { data: Data; mk: string }) {
  const [shared, setShared] = useState(false)
  const g = housingGoal(data.categories, data.metaViviendaPct, shared)
  const income = incomeThisMonth(data.movements, mk)
  const falta = Math.max(0, g.needed - income)
  const share = data.salarioFijo ? g.vivienda / data.salarioFijo : null
  if (!g.vivienda) return <Card title="Meta: vivienda al 40 %"><p className="text-sm text-slate-500">Configura arriendo, servicios e internet en Presupuesto.</p></Card>
  return (
    <Card title={`Meta: que la vivienda pese el ${Math.round(data.metaViviendaPct * 100)} %`}>
      <p className="text-sm">
        Vivienda: <strong>{formatCOP(g.vivienda)}</strong> al mes ({pct(share)} de tu salario fijo). Para que pese el {Math.round(data.metaViviendaPct * 100)} %, necesitas ingresar{' '}
        <strong>{formatCOP(g.needed)}</strong> al mes.
      </p>
      <div className="mt-3">
        <div className="mb-1 flex justify-between text-xs text-slate-500 tabular-nums">
          <span>Este mes: {formatCOP(income)}</span>
          <span>Meta: {formatCOP(g.needed)}</span>
        </div>
        <Progress value={income} max={g.needed} light={income >= g.needed ? 'verde' : 'amarillo'} />
        <p className="mt-2 text-sm">{falta > 0 ? <>Te faltan <strong>{formatCOP(falta)}</strong> este mes.</> : 'Este mes ya lo lograste.'}</p>
      </div>
      <label className="mt-3 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />
        Simular con un compañero de vivienda que paga la mitad
      </label>
      {shared && (
        <p className="mt-2 rounded-xl bg-emerald-50 p-2 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
          Tu parte bajaría a {formatCOP(g.vivienda)} ({pct(share)} del salario) y te quedarían {formatCOP(data.salarioFijo - g.vivienda)} al mes para todo lo demás.
        </p>
      )}
    </Card>
  )
}

function IngresoExtra({ data, mk }: { data: Data; mk: string }) {
  const sc = extraIncomeScenarios(data.movements, mk)
  const sinClasificar = data.movements.filter((m) => m.type === 'ingreso' && !m.categoryId).reduce((a, m) => a + m.amount, 0)
  const meta = Number(data.settings.metaExtra ?? 0)
  const extra = inMonth(data.movements, mk)
    .filter((m) => m.type === 'ingreso' && m.categoryId && m.categoryId !== 'ing_salario')
    .reduce((a, m) => a + m.amount, 0)
  return (
    <Card title="Ingreso extra del mes">
      <label className="block text-sm">
        Tu meta de ingreso extra mensual
        <MoneyInput label="Meta de ingreso extra" value={meta} onChange={(n) => setSetting('metaExtra', n)} />
      </label>
      {meta > 0 && (
        <div className="mt-3">
          <div className="mb-1 flex justify-between text-xs tabular-nums text-slate-500">
            <span>Llevas {formatCOP(extra)}</span>
            <span>{Math.round((extra / meta) * 100)} %</span>
          </div>
          <Progress value={extra} max={meta} light={extra >= meta ? 'verde' : 'sin'} />
        </div>
      )}
      {sc ? (
        <dl className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
          {(
            [
              ['Pesimista', sc.pesimista],
              ['Normal', sc.normal],
              ['Optimista', sc.optimista],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="rounded-xl bg-slate-50 p-2 dark:bg-slate-800/60">
              <dt className="text-slate-500">{k}</dt>
              <dd className="font-bold tabular-nums">{formatCOP(v)}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-3 text-xs text-slate-500">Cuando tengas meses anteriores con ingresos clasificados, verás tus escenarios aquí.</p>
      )}
      {sc && <p className="mt-2 text-xs text-slate-500">Según tus últimos {sc.months} meses. Planea con el pesimista: el resto es ganancia.</p>}
      {sinClasificar > 0 && (
        <p className="mt-2 rounded-xl bg-amber-100 p-2 text-xs text-amber-900 dark:bg-amber-900/40 dark:text-amber-100">
          Tienes {formatCOP(sinClasificar)} en ingresos sin categoría (P2P, consignaciones). Los escenarios no los cuentan: clasifícalos en Movimientos, con el filtro Sin categoría, para que salgan reales.
        </p>
      )}
    </Card>
  )
}

function Embudo({ data }: { data: Data }) {
  const [open, setOpen] = useState(false)
  const [client, setClient] = useState('')
  const [name, setName] = useState('')
  const [value, setValue] = useState(0)
  const [adv, setAdv] = useState<Project | null>(null)
  const [advAmount, setAdvAmount] = useState(0)
  const st = funnelStats(data.projects)
  const live = data.projects.filter((p) => p.stage !== 'perdido' && p.stage !== 'cobrado').sort((a, b) => b.createdAt - a.createdAt)
  const done = data.projects.filter((p) => p.stage === 'cobrado').length

  async function advance(p: Project) {
    const to = nextStage(p.stage)
    if (!to) return
    if (to === 'anticipo') {
      setAdv(p)
      setAdvAmount(Math.round(p.value / 2))
      return
    }
    await advanceProject(p, to)
    toast(to === 'cobrado' ? `Cobrado: ${formatCOP(p.value - p.advance)} registrado como ingreso del negocio` : 'Proyecto actualizado')
  }

  return (
    <Card title="Embudo de páginas web" right={<Button className="px-3 py-1.5 text-xs" onClick={() => setOpen(true)}>Nuevo cliente</Button>}>
      <dl className="grid grid-cols-2 gap-2 text-xs">
        <Stat label="Por cobrar" value={formatCOP(st.porCobrar)} />
        <Stat label="Tasa de cierre" value={pct(st.tasaCierre)} />
        <Stat label="Valor promedio" value={st.valorPromedio ? formatCOP(st.valorPromedio) : '–'} />
        <Stat label="Te pagan por hora" value={st.porHora ? formatCOP(st.porHora) : '–'} />
      </dl>
      {live.length === 0 && <p className="mt-3 text-sm text-slate-500">Agrega a tus prospectos para hacerles seguimiento hasta cobrarles.</p>}
      <ul className="mt-3 space-y-2">
        {live.map((p) => {
          const to = nextStage(p.stage)
          return (
            <li key={p.id} className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
              <div className="flex justify-between gap-2 text-sm">
                <span className="min-w-0 truncate">
                  <strong>{p.client}</strong> · {p.name}
                </span>
                <span className="shrink-0 tabular-nums">{formatCOP(p.value)}</span>
              </div>
              <p className="text-xs text-slate-500">
                {STAGES.find((x) => x.id === p.stage)?.label}
                {p.advance ? ` · anticipo ${formatCOP(p.advance)}` : ''}
              </p>
              <div className="mt-2 flex items-center gap-2">
                <label className="flex items-center gap-1 text-xs">
                  Horas
                  <input
                    type="number"
                    min={0}
                    className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-950"
                    value={p.hours}
                    onChange={(e) => db.projects.update(p.id, { hours: Math.max(0, Number(e.target.value) || 0) })}
                    aria-label={`Horas de ${p.name}`}
                  />
                </label>
                <button className="ml-auto text-xs text-slate-500" onClick={() => db.projects.update(p.id, { stage: 'perdido' })}>
                  Perdido
                </button>
                {to && (
                  <Button className="px-3 py-1 text-xs" onClick={() => advance(p)}>
                    {STAGES.find((x) => x.id === to)?.label}
                  </Button>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      {done > 0 && <p className="mt-2 text-xs text-slate-500">{done} proyecto(s) cobrado(s) en total.</p>}

      <Modal open={open} onClose={() => setOpen(false)} title="Nuevo prospecto">
        <div className="space-y-3">
          <input className={inputCls} placeholder="Cliente" value={client} onChange={(e) => setClient(e.target.value)} aria-label="Cliente" />
          <input className={inputCls} placeholder="Proyecto (ej: landing para restaurante)" value={name} onChange={(e) => setName(e.target.value)} aria-label="Proyecto" />
          <label className="block text-sm">
            Valor
            <MoneyInput value={value} onChange={setValue} label="Valor del proyecto" />
          </label>
          <Button
            className="w-full"
            disabled={!client.trim() || !name.trim() || !value}
            onClick={async () => {
              await db.projects.add({ id: uid(), client: client.trim(), name: name.trim(), value, advance: 0, hours: 0, stage: 'prospecto', stageDates: { prospecto: todayISO() }, createdAt: Date.now() })
              setOpen(false)
              setClient('')
              setName('')
              setValue(0)
            }}
          >
            Guardar
          </Button>
        </div>
      </Modal>
      <Modal open={!!adv} onClose={() => setAdv(null)} title="¿Cuánto te dieron de anticipo?">
        <MoneyInput value={advAmount} onChange={setAdvAmount} label="Anticipo" />
        <p className="mt-2 text-xs text-slate-500">Se registra como ingreso del negocio (Páginas web).</p>
        <Button
          className="mt-3 w-full"
          disabled={!adv || advAmount > (adv?.value ?? 0)}
          onClick={async () => {
            if (!adv) return
            await advanceProject(adv, 'anticipo', advAmount)
            setAdv(null)
            toast('Anticipo registrado')
          }}
        >
          Registrar anticipo
        </Button>
      </Modal>
    </Card>
  )
}

function Negocios({ data, mk }: { data: Data; mk: string }) {
  const months = [prevMonthKey(prevMonthKey(mk)), prevMonthKey(mk), mk]
  const rows = businessByMonth(data.movements, months, data.socioPct)
  return (
    <Card title="Tus negocios por mes">
      <div className="overflow-x-auto">
        <table className="w-full text-xs tabular-nums">
          <thead className="text-slate-500">
            <tr>
              <th className="py-1 text-left font-medium">Mes</th>
              <th className="text-right font-medium">Ads</th>
              <th className="text-right font-medium">Trafficker</th>
              <th className="text-right font-medium">Retorno</th>
              <th className="text-right font-medium">Minutos (tu parte)</th>
              <th className="text-right font-medium">Páginas</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.month} className="border-t border-slate-100 dark:border-slate-800">
                <td className="py-1.5 capitalize">{monthLabel(r.month).slice(0, 3)}</td>
                <td className="text-right">{formatCOP(r.ads)}</td>
                <td className="text-right">{formatCOP(r.traf)}</td>
                <td className={`text-right font-semibold ${r.roi !== null && r.roi < 1 ? 'text-red-600 dark:text-red-400' : ''}`}>{r.roi === null ? '–' : `${r.roi.toFixed(1)}x`}</td>
                <td className="text-right">{formatCOP(r.voipMine)}</td>
                <td className="text-right">{formatCOP(r.web)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        Retorno = ingreso de trafficker ÷ gasto en Ads. Menos de 1x significa que la publicidad te está costando plata. Tu parte de minutos usa {Math.round((1 - data.socioPct) * 100)} % (ajústalo en Ajustes).
      </p>
    </Card>
  )
}

function TasaP2P({ data }: { data: Data }) {
  const sales = p2pRates(data.movements)
  const last = sales.slice(-10).reverse()
  const avg = last.length ? last.reduce((a, s) => a + s.rate, 0) / last.length : null
  return (
    <Card title="Tasa P2P (pesos por USDT)">
      {sales.length === 0 ? (
        <p className="text-sm text-slate-500">Cuando registres un ingreso con los USDT vendidos, verás aquí tu tasa real de cada venta.</p>
      ) : (
        <>
          <p className="text-sm">
            Promedio de tus últimas {last.length}: <strong>{avg ? formatCOP(avg) : '–'}</strong>
          </p>
          <ul className="mt-2 space-y-1 text-xs tabular-nums">
            {last.map((s, i) => {
              const check = rateCheck(s.rate, sales.slice(0, sales.length - 1 - i))
              return (
                <li key={s.id} className="flex justify-between">
                  <span>
                    {fmtDate(s.date)} · {s.usdt} USDT
                  </span>
                  <span className={check?.below ? 'text-red-600 dark:text-red-400' : ''}>
                    {formatCOP(s.rate)} {check?.below ? `(${(check.diffPct * 100).toFixed(1)} %)` : ''}
                  </span>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </Card>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-slate-50 p-2 dark:bg-slate-800/60">
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-sm font-bold tabular-nums">{value}</dd>
    </div>
  )
}
