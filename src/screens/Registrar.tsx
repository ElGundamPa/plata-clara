import { useMemo, useState } from 'react'
import { db, uid } from '../lib/db'
import { addPending, applyAllocations, saveMovement, type Draft } from '../lib/actions'
import { bucketBalance, historicAverages, inMonth, inWeek, splitQuincena, weeklyLimit, type Allocation } from '../lib/budget'
import { p2pRates, rateCheck, splitExtra } from '../lib/growth'
import { formatCOP, monthKey, todayISO, weekStart } from '../lib/money'
import type { Account, Method, Movement, MovType } from '../lib/types'
import { TYPE_LABEL } from '../lib/types'
import { Button, inputCls, Modal, MoneyInput, Segmented, toast, type Data } from '../ui'
import { CarTaxiFront, Clapperboard, Motorbike, ShoppingCart, UtensilsCrossed } from 'lucide-react'
import { BucketIcon, CatIcon } from '../icons'

const QUICK = [
  { label: 'Moto', icon: Motorbike, cat: 'transporte', note: 'Moto' },
  { label: 'Carro', icon: CarTaxiFront, cat: 'transporte', note: 'Carro' },
  { label: 'Mercado', icon: ShoppingCart, cat: 'mercado', note: '' },
  { label: 'Comida fuera', icon: UtensilsCrossed, cat: 'comida', note: '' },
  { label: 'Donación streamer', icon: Clapperboard, cat: 'donaciones', note: '' },
]

const OTHER_TYPES: MovType[] = ['ahorro', 'propio', 'prestamo_dado', 'prestamo_recibido', 'pago_deuda', 'cobro_prestamo']

type Confirm = { title: string; text: string; allowPause: boolean; draft: Draft }

export default function Registrar({ data, editing, onDone, initialType }: { data: Data; editing?: Movement; onDone: () => void; initialType?: MovType }) {
  const [type, setType] = useState<MovType>(editing?.type ?? initialType ?? 'gasto')
  const [amount, setAmount] = useState(editing?.amount ?? 0)
  const [categoryId, setCategoryId] = useState<string | null>(editing?.categoryId ?? null)
  const [account, setAccount] = useState<Account>(editing?.account ?? 'personal')
  const [method, setMethod] = useState<Method>(editing?.method ?? 'Nequi')
  const [date, setDate] = useState(editing?.date ?? todayISO())
  const [note, setNote] = useState(editing?.note ?? '')
  const [usdt, setUsdt] = useState(editing?.usdt ? String(editing.usdt) : '')
  const [bucketId, setBucketId] = useState(editing?.bucketId ?? 'colchon')
  const [debtId, setDebtId] = useState(editing?.debtId ?? '')
  const [person, setPerson] = useState('')
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [reparto, setReparto] = useState<{ movementId: string; amount: number; isSalary: boolean; date: string } | null>(null)

  const group = type === 'ingreso' ? 'ingreso' : 'gasto'
  const cats = data.categories.filter((c) => c.group === group && (type === 'ingreso' || c.account === account))
  const usdtNum = Number(usdt.replace(',', '.')) || 0
  const tasa = usdtNum > 0 && amount > 0 ? amount / usdtNum : null
  const needsCategory = type === 'gasto' || type === 'ingreso'
  const needsDebt = type === 'pago_deuda' || type === 'cobro_prestamo'
  const needsPerson = (type === 'prestamo_dado' || type === 'prestamo_recibido') && !editing
  const debtsFor = data.debts.filter((d) => !d.closed && d.direction === (type === 'pago_deuda' ? 'debo' : 'me_deben'))

  const canSave = amount > 0 && (!needsCategory || categoryId) && (!needsDebt || debtId) && (!needsPerson || person.trim())

  function pickCategory(id: string) {
    setCategoryId(id)
    const c = data.categories.find((x) => x.id === id)
    if (c) setAccount(c.account)
  }

  function quick(q: (typeof QUICK)[number]) {
    setType('gasto')
    pickCategory(q.cat)
    if (q.note) setNote(q.note)
  }

  function buildDraft(): Draft {
    return {
      date,
      amount,
      type,
      account: type === 'gasto' || type === 'ingreso' ? account : 'personal',
      categoryId: needsCategory ? categoryId : null,
      method,
      note: note.trim() || (needsPerson ? person.trim() : ''),
      usdt: type === 'ingreso' && usdtNum > 0 ? usdtNum : undefined,
      bucketId: type === 'ahorro' ? bucketId : undefined,
      debtId: needsDebt ? debtId : editing?.debtId,
    }
  }

  function historyText(categoryId: string) {
    const h = historicAverages(data.movements, monthKey(date))
    const avg = h.avg.get(categoryId)
    return avg ? ` En los meses anteriores gastaste en promedio ${formatCOP(avg)} al mes en esto.` : ''
  }

  function loansText() {
    const since = `${Number(date.slice(0, 4)) - 1}${date.slice(4)}`
    const total = data.movements
      .filter((m) => m.date > since && (m.type === 'prestamo_dado' || (m.type === 'gasto' && m.categoryId === 'regalos')))
      .reduce((s, m) => s + m.amount, 0)
    return total > 0 ? ` En los últimos 12 meses has prestado, regalado o ayudado con ${formatCOP(total)}.` : ''
  }

  async function submit() {
    if (!canSave) return
    const draft = buildDraft()
    const cat = data.categories.find((c) => c.id === draft.categoryId)
    // Alerta de compras por impulso (videojuegos, donaciones)
    if (!editing && draft.type === 'gasto' && cat?.alert === 'impulso') {
      const wk = inWeek(data.movements, weekStart(draft.date)).filter((m) => m.type === 'gasto' && m.categoryId === cat.id)
      const weekSpent = wk.reduce((s, m) => s + m.amount, 0)
      const monthSpent = inMonth(data.movements, monthKey(draft.date))
        .filter((m) => m.type === 'gasto' && m.categoryId === cat.id)
        .reduce((s, m) => s + m.amount, 0)
      const wl = weeklyLimit(cat.monthlyLimit)
      if (wl === null || weekSpent + draft.amount > wl) {
        setConfirm({
          title: `Antes de comprar: ${cat.name}`,
          text:
            `Este mes llevas ${formatCOP(monthSpent)} en ${cat.name}` +
            (cat.monthlyLimit ? ` (límite ${formatCOP(cat.monthlyLimit)}).` : ', y todavía no tiene límite.') +
            (wl !== null ? ` Con esta compra pasas el límite semanal de ${formatCOP(wl)}.` : '') +
            historyText(cat.id),
          allowPause: true,
          draft,
        })
        return
      }
    }
    // Alerta de préstamos y favores sin colchón
    if (!editing && (draft.type === 'prestamo_dado' || draft.categoryId === 'regalos')) {
      const colchon = data.buckets.find((b) => b.id === 'colchon')
      const bal = bucketBalance('colchon', data.bucketTxs)
      if (colchon?.goal && bal < colchon.goal) {
        setConfirm({
          title: 'Tu colchón todavía no está completo',
          text: `Tienes ${formatCOP(bal)} de ${formatCOP(colchon.goal)} en el colchón.${loansText()} ¿Seguro que quieres prestar o regalar ${formatCOP(draft.amount)} ahora?`,
          allowPause: false,
          draft,
        })
        return
      }
    }
    await commit(draft)
  }

  async function commit(draft: Draft) {
    let d = draft
    if (needsPerson) {
      const debt = {
        id: uid(),
        direction: type === 'prestamo_dado' ? ('me_deben' as const) : ('debo' as const),
        person: person.trim(),
        total: draft.amount,
        installment: null,
        note: draft.note,
        createdAt: Date.now(),
        closed: false,
      }
      await db.debts.add(debt)
      d = { ...draft, debtId: debt.id }
    }
    const id = await saveMovement(d, editing?.id)

    if (d.type === 'gasto' && d.categoryId === 'transporte') {
      const today = data.movements.filter((m) => m.type === 'gasto' && m.categoryId === 'transporte' && m.date === d.date && m.id !== id)
      const trips = today.length + 1
      const week = inWeek(data.movements, weekStart(d.date))
        .filter((m) => m.type === 'gasto' && m.categoryId === 'transporte' && m.id !== id)
        .reduce((s, m) => s + m.amount, d.amount)
      if (trips > data.maxViajesDia) toast(`Ya van ${trips} viajes hoy y ${formatCOP(week)} en transporte esta semana.`, 'warn')
      else toast('Guardado')
    } else toast('Guardado')

    if (!editing && d.type === 'ingreso' && d.usdt) {
      const rate = d.amount / d.usdt
      const check = rateCheck(rate, p2pRates(data.movements))
      if (check?.below) toast(`Ojo: vendiste a ${formatCOP(rate)} por USDT, ${Math.abs(check.diffPct * 100).toFixed(1)} % por debajo de tu promedio (${formatCOP(check.avg)}).`, 'warn')
    }
    if (!editing && d.type === 'ingreso' && d.account === 'personal') {
      setReparto({ movementId: id, amount: d.amount, isSalary: d.categoryId === 'ing_salario', date: d.date })
      return
    }
    reset()
    onDone()
  }

  function reset() {
    setAmount(0)
    setNote('')
    setUsdt('')
    setPerson('')
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">{editing ? 'Editar movimiento' : 'Registrar'}</h1>

      {!editing && (
        <div className="flex gap-2 overflow-x-auto pb-1" aria-label="Atajos">
          {QUICK.map((q) => (
            <button
              key={q.label}
              type="button"
              onClick={() => quick(q)}
              className="flex shrink-0 items-center gap-1.5 rounded-full bg-violet-50 px-3 py-2 text-sm font-medium text-violet-700 ring-1 ring-violet-200 dark:bg-violet-500/10 dark:text-violet-200 dark:ring-violet-500/20"
            >
              <q.icon size={16} aria-hidden />
              {q.label}
            </button>
          ))}
        </div>
      )}

      <MoneyInput value={amount} onChange={setAmount} big autoFocus label="Valor en pesos" />

      <Segmented
        label="Tipo"
        value={type === 'gasto' || type === 'ingreso' ? type : 'otro'}
        onChange={(v) => {
          setType(v === 'otro' ? 'ahorro' : v)
          setCategoryId(null)
        }}
        options={[
          { value: 'gasto', label: 'Gasto' },
          { value: 'ingreso', label: 'Ingreso' },
          { value: 'otro', label: 'Otro' },
        ]}
      />

      {type !== 'gasto' && type !== 'ingreso' && (
        <select aria-label="Tipo de movimiento" className={inputCls} value={type} onChange={(e) => setType(e.target.value as MovType)}>
          {OTHER_TYPES.map((t) => (
            <option key={t} value={t}>
              {TYPE_LABEL[t]}
            </option>
          ))}
        </select>
      )}

      {type === 'gasto' && (
        <Segmented
          label="Cuenta"
          value={account}
          onChange={(v) => {
            setAccount(v)
            setCategoryId(null)
          }}
          options={[
            { value: 'personal', label: 'Personal' },
            { value: 'negocio', label: 'Negocio' },
          ]}
        />
      )}

      {needsCategory && (
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Categoría">
          {cats.map((c) => (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={categoryId === c.id}
              onClick={() => pickCategory(c.id)}
              className={`flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-2xl p-2 text-center text-xs leading-tight ring-1 transition ${
                categoryId === c.id
                  ? 'bg-violet-600/15 text-violet-900 ring-2 ring-violet-500 dark:text-white'
                  : 'bg-white ring-slate-200 hover:bg-slate-50 dark:bg-[#12141f] dark:ring-white/5 dark:hover:bg-white/5'
              }`}
            >
              <CatIcon id={c.id} size={34} />
              {c.name.replace('Negocio: ', '')}
            </button>
          ))}
        </div>
      )}

      {type === 'ingreso' && (
        <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
          <label className="block text-sm font-medium">
            Venta P2P: USDT vendidos <span className="font-normal text-slate-500">(opcional)</span>
            <input inputMode="decimal" className={`${inputCls} mt-1`} value={usdt} onChange={(e) => setUsdt(e.target.value)} placeholder="Ej: 800" />
          </label>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            {tasa ? (
              <>
                Tasa neta real: <strong>{formatCOP(tasa)}</strong> por USDT
              </>
            ) : (
              'Registra el ingreso una sola vez, con el total de pesos que recibiste, aunque te hayan pagado varios compradores.'
            )}
          </p>
        </div>
      )}

      {type === 'ahorro' && (
        <label className="block text-sm font-medium">
          ¿A qué bolsillo?
          <select className={`${inputCls} mt-1`} value={bucketId} onChange={(e) => setBucketId(e.target.value)}>
            {data.buckets.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
      )}

      {needsPerson && (
        <label className="block text-sm font-medium">
          {type === 'prestamo_dado' ? '¿A quién le prestas?' : '¿Quién te presta?'}
          <input className={`${inputCls} mt-1`} value={person} onChange={(e) => setPerson(e.target.value)} placeholder="Nombre" />
          <span className="mt-1 block text-xs font-normal text-slate-500">Se crea automáticamente en Deudas para hacerle seguimiento.</span>
        </label>
      )}

      {needsDebt && (
        <label className="block text-sm font-medium">
          {type === 'pago_deuda' ? '¿Qué deuda estás pagando?' : '¿Quién te está pagando?'}
          <select className={`${inputCls} mt-1`} value={debtId} onChange={(e) => setDebtId(e.target.value)}>
            <option value="">Elige…</option>
            {debtsFor.map((d) => (
              <option key={d.id} value={d.id}>
                {d.person} · {formatCOP(d.total)}
              </option>
            ))}
          </select>
          {debtsFor.length === 0 && <span className="mt-1 block text-xs font-normal text-slate-500">Primero crea la deuda en Más, sección Deudas.</span>}
        </label>
      )}

      <div className="grid grid-cols-2 gap-2">
        <label className="text-sm font-medium">
          Fecha
          <input type="date" className={`${inputCls} mt-1`} value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="text-sm font-medium">
          Medio
          <select className={`${inputCls} mt-1`} value={method} onChange={(e) => setMethod(e.target.value as Method)}>
            {['Nequi', 'Binance', 'Efectivo', 'Otro'].map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
      </div>

      <label className="block text-sm font-medium">
        Nota <span className="font-normal text-slate-500">(opcional)</span>
        <input className={`${inputCls} mt-1`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ej: almuerzo con un amigo" />
      </label>

      <div className="flex gap-2">
        {editing && (
          <Button variant="secondary" onClick={onDone} className="flex-1">
            Cancelar
          </Button>
        )}
        <Button onClick={submit} disabled={!canSave} className="flex-1 py-3 text-base">
          Guardar
        </Button>
      </div>

      <Modal open={!!confirm} onClose={() => setConfirm(null)} title={confirm?.title ?? ''}>
        <p className="mb-4 text-sm text-slate-700 dark:text-slate-300">{confirm?.text}</p>
        <div className="flex flex-col gap-2">
          {confirm?.allowPause && (
            <Button
              onClick={async () => {
                await addPending(confirm.draft)
                setConfirm(null)
                reset()
                toast('Lo guardé en pausa. Mañana te pregunto si todavía lo quieres.')
                onDone()
              }}
            >
              Pausa de 24 horas
            </Button>
          )}
          <Button
            variant={confirm?.allowPause ? 'secondary' : 'primary'}
            onClick={async () => {
              const d = confirm!.draft
              setConfirm(null)
              await commit(d)
            }}
          >
            Registrar igual
          </Button>
          <Button variant="ghost" onClick={() => setConfirm(null)}>
            Cancelar
          </Button>
        </div>
      </Modal>

      {reparto && (
        <Reparto
          data={data}
          {...reparto}
          onClose={() => {
            setReparto(null)
            reset()
            onDone()
          }}
        />
      )}
    </div>
  )
}

function Reparto({
  data,
  movementId,
  amount,
  isSalary,
  date,
  onClose,
}: {
  data: Data
  movementId: string
  amount: number
  isSalary: boolean
  date: string
  onClose: () => void
}) {
  const initial = useMemo<Allocation[]>(() => {
    if (isSalary) return splitQuincena(amount, data.buckets).allocations
    // Ingreso variable: regla de reparto (por defecto 50 % colchón, 30 % metas, 20 % libre).
    const colchon = data.buckets.find((b) => b.id === 'colchon')
    const room = colchon?.goal ? colchon.goal - bucketBalance('colchon', data.bucketTxs) : Number.POSITIVE_INFINITY
    const r = splitExtra(amount, data.repartoExtra, room)
    return [
      { bucketId: 'colchon', amount: r.colchon },
      { bucketId: 'metas', amount: r.metas },
    ].filter((a) => a.amount > 0)
  }, [amount, isSalary, data.buckets, data.bucketTxs])
  const [alloc, setAlloc] = useState<Record<string, number>>(() => Object.fromEntries(initial.map((a) => [a.bucketId, a.amount])))
  const total = Object.values(alloc).reduce((s, v) => s + v, 0)
  const free = amount - total

  return (
    <Modal open onClose={onClose} title={isSalary ? 'Reparte tu quincena' : 'Ingreso extra: ¿a dónde va?'}>
      <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">
        {isSalary
          ? 'Separa lo fijo el mismo día que te pagan. Lo que queda es lo que tienes para vivir hasta la próxima quincena.'
          : `Tus ingresos extra no son garantizados. Regla actual: ${data.repartoExtra.colchon} % colchón, ${data.repartoExtra.metas} % metas y ${data.repartoExtra.libre} % libre (cámbiala en Ajustes).`}
      </p>
      <div className="space-y-2">
        {data.buckets.map((b) => (
          <label key={b.id} className="flex items-center gap-2 text-sm">
            <span className="flex w-44 shrink-0 items-center gap-2">
              <BucketIcon id={b.id} size={28} /> {b.name}
            </span>
            <MoneyInput label={`Monto para ${b.name}`} value={alloc[b.id] ?? 0} onChange={(n) => setAlloc({ ...alloc, [b.id]: n })} />
          </label>
        ))}
      </div>
      <div className={`mt-4 rounded-xl p-3 text-sm ${free < 0 ? 'bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200' : 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200'}`}>
        {free < 0 ? (
          <>Estás repartiendo {formatCOP(-free)} más de lo que recibiste.</>
        ) : (
          <>
            Te queda para vivir: <strong className="text-lg">{formatCOP(free)}</strong>
          </>
        )}
      </div>
      <div className="mt-4 flex gap-2">
        <Button variant="secondary" onClick={onClose} className="flex-1">
          Ahora no
        </Button>
        <Button
          className="flex-1"
          disabled={free < 0}
          onClick={async () => {
            await applyAllocations(
              Object.entries(alloc).map(([bucketId, a]) => ({ bucketId, amount: a })),
              movementId,
              date,
            )
            toast('Reparto guardado en tus bolsillos')
            onClose()
          }}
        >
          Repartir
        </Button>
      </div>
    </Modal>
  )
}
