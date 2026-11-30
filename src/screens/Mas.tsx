import { useRef, useState } from 'react'
import { db, setSetting, uid } from '../lib/db'
import { canWithdraw, completeReview, isLocked, moveBetweenBuckets, UNLOCK_WAIT_MS } from '../lib/actions'
import { bucketBalance, inWeek, spentByCategory, weeklyLimit, semaforo } from '../lib/budget'
import { decryptJSON, download, dumpAll, encryptJSON, restoreAll, toCSV, wipeAll, type EncryptedBackup } from '../lib/backup'
import { hashPin } from '../lib/pin'
import { addDays, fmtDate, formatCOP, todayISO, weekStart } from '../lib/money'
import { Button, Card, inputCls, LightBadge, Modal, MoneyInput, Progress, Segmented, toast, type Data } from '../ui'
import { CalendarCheck, FileDown, Gauge, HandCoins, Lock as LockIcon, PiggyBank, Rocket, Settings } from 'lucide-react'
import { BucketIcon, CatIcon, IconTile } from '../icons'

export function Mas({ go }: { go: (t: string) => void }) {
  const items = [
    ['crecer', Rocket, '#22c55e', 'Crecer ingresos', 'Meta de vivienda, clientes de páginas web, negocios y tasa P2P'],
    ['presupuesto', Gauge, '#fbbf24', 'Presupuesto', 'Límites por categoría y semáforo'],
    ['bolsillos', PiggyBank, '#a78bfa', 'Bolsillos', 'Arriendo, servicios, colchón, premios y candados'],
    ['deudas', HandCoins, '#fb7185', 'Deudas y préstamos', 'Lo que debes y lo que te deben'],
    ['importar', FileDown, '#38bdf8', 'Importar extractos de Nequi', 'Sube tus PDF (con o sin contraseña) o un CSV'],
    ['revision', CalendarCheck, '#818cf8', 'Revisión del domingo', '2 minutos para revisar la semana'],
    ['ajustes', Settings, '#94a3b8', 'Ajustes', 'Tu nombre, salario, PIN, respaldo y exportar'],
  ] as const
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Más</h1>
      {items.map(([id, Icon, color, t, d]) => (
        <button
          key={id}
          onClick={() => go(id)}
          className="flex w-full items-center gap-3 rounded-3xl bg-white p-4 text-left ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-[#12141f] dark:ring-white/5 dark:hover:bg-white/5"
        >
          <IconTile look={{ icon: Icon, color }} />
          <span>
            <span className="block font-semibold">{t}</span>
            <span className="block text-sm text-slate-500">{d}</span>
          </span>
        </button>
      ))}
    </div>
  )
}

export function Bolsillos({ data }: { data: Data }) {
  const [move, setMove] = useState(false)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('colchon')
  const [amount, setAmount] = useState(0)
  const fromB = data.buckets.find((b) => b.id === from)
  const fromLocked = !!fromB && !canWithdraw(fromB, bucketBalance(fromB.id, data.bucketTxs))
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Bolsillos</h1>
      <p className="text-sm text-slate-600 dark:text-slate-400">
        Cada quincena se reparte según el valor "por quincena". El arriendo, los servicios y el internet salen solos de su bolsillo cuando registras el pago.
      </p>
      {data.buckets.map((b) => {
        const bal = bucketBalance(b.id, data.bucketTxs)
        const txs = data.bucketTxs.filter((t) => t.bucketId === b.id).sort((a, z) => z.date.localeCompare(a.date)).slice(0, 4)
        return (
          <Card key={b.id} title={<span className="flex items-center gap-2"><BucketIcon id={b.id} size={32} /> {b.name}</span>} right={<span className="font-bold tabular-nums">{formatCOP(bal)}</span>}>
            {b.goal ? (
              <div className="mb-3">
                <Progress value={bal} max={b.goal} />
                <p className="mt-1 text-xs text-slate-500">
                  {Math.min(100, Math.round((bal / b.goal) * 100))} % de la meta de {formatCOP(b.goal)}
                </p>
              </div>
            ) : null}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <label>
                Por quincena
                <MoneyInput label={`Por quincena para ${b.name}`} value={b.perQuincena} onChange={(n) => db.buckets.update(b.id, { perQuincena: n })} />
              </label>
              <label>
                Meta
                <MoneyInput label={`Meta de ${b.name}`} value={b.goal ?? 0} onChange={(n) => db.buckets.update(b.id, { goal: n || null })} />
              </label>
            </div>
            {b.kind === 'ahorro' && b.id !== 'premios' && <Candado bucket={b} balance={bal} />}
            {txs.length > 0 && (
              <ul className="mt-3 space-y-1 text-xs text-slate-500">
                {txs.map((t) => (
                  <li key={t.id} className="flex justify-between">
                    <span>
                      {fmtDate(t.date)} · {t.note}
                    </span>
                    <span className="tabular-nums">{formatCOP(t.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )
      })}
      <Button className="w-full" variant="secondary" onClick={() => setMove(true)}>
        Mover plata entre bolsillos
      </Button>
      <Modal open={move} onClose={() => setMove(false)} title="Mover plata">
        <div className="space-y-3">
          <label className="block text-sm">
            Desde
            <select className={`${inputCls} mt-1`} value={from} onChange={(e) => setFrom(e.target.value)}>
              <option value="">Disponible para vivir</option>
              {data.buckets.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            Hacia
            <select className={`${inputCls} mt-1`} value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">Disponible para vivir</option>
              {data.buckets.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <MoneyInput value={amount} onChange={setAmount} label="Monto a mover" />
          {fromLocked && (
            <p className="rounded-xl bg-amber-100 p-2 text-xs text-amber-900 dark:bg-amber-900/40 dark:text-amber-100">
              Ese bolsillo tiene candado. Pide sacar la plata en su tarjeta: podrás hacerlo 24 horas después.
            </p>
          )}
          <Button
            className="w-full"
            disabled={!amount || from === to || fromLocked}
            onClick={async () => {
              await moveBetweenBuckets(from || null, to || null, amount, 'Movimiento entre bolsillos')
              setMove(false)
              setAmount(0)
              toast('Listo')
            }}
          >
            Mover
          </Button>
        </div>
      </Modal>
    </div>
  )
}

function Candado({ bucket: b, balance }: { bucket: Data['buckets'][number]; balance: number }) {
  const [until, setUntil] = useState(b.lockUntil ?? '')
  const [reason, setReason] = useState('')
  const locked = isLocked(b, balance)
  const ready = locked && canWithdraw(b, balance)
  const waitLeft = b.unlockRequest ? Math.max(0, UNLOCK_WAIT_MS - (Date.now() - b.unlockRequest.at)) : 0
  if (!locked)
    return (
      <details className="mt-3 text-xs">
        <summary className="cursor-pointer text-violet-600 dark:text-violet-300">Ponerle candado</summary>
        <p className="mt-2 text-slate-500">Un bolsillo con candado no se puede vaciar por impulso: para sacar plata antes de tiempo tienes que pedirlo y esperar 24 horas.</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input type="date" className={`${inputCls} w-auto py-1 text-xs`} value={until} onChange={(e) => setUntil(e.target.value)} aria-label="Bloquear hasta" />
          <Button className="px-3 py-1 text-xs" disabled={!until || until <= todayISO()} onClick={() => db.buckets.update(b.id, { lockUntil: until, unlockRequest: null })}>
            Hasta esa fecha
          </Button>
          {b.goal ? (
            <Button variant="secondary" className="px-3 py-1 text-xs" onClick={() => db.buckets.update(b.id, { lockUntilGoal: true, unlockRequest: null })}>
              Hasta la meta
            </Button>
          ) : null}
        </div>
      </details>
    )
  return (
    <div className="mt-3 rounded-xl bg-slate-50 p-2 text-xs dark:bg-slate-800/60">
      <p>
        <LockIcon size={14} className="mr-1 inline" aria-hidden /> Con candado {b.lockUntil && todayISO() < b.lockUntil ? `hasta el ${fmtDate(b.lockUntil)}` : 'hasta llegar a la meta'}.
      </p>
      {!b.unlockRequest ? (
        <div className="mt-2 flex gap-2">
          <input className={`${inputCls} py-1 text-xs`} placeholder="¿Para qué necesitas sacarla?" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Motivo" />
          <Button
            variant="secondary"
            className="shrink-0 px-3 py-1 text-xs"
            disabled={reason.trim().length < 5}
            onClick={() => db.buckets.update(b.id, { unlockRequest: { at: Date.now(), reason: reason.trim() } })}
          >
            Pedir
          </Button>
        </div>
      ) : ready ? (
        <div className="mt-2 flex items-center justify-between gap-2">
          <span>Ya puedes sacar plata (motivo: “{b.unlockRequest.reason}”).</span>
          <button className="text-violet-600 dark:text-violet-300" onClick={() => db.buckets.update(b.id, { lockUntil: null, lockUntilGoal: false, unlockRequest: null })}>
            Quitar candado
          </button>
        </div>
      ) : (
        <div className="mt-2 flex items-center justify-between gap-2">
          <span>
            Pediste sacarla: “{b.unlockRequest.reason}”. Faltan {Math.ceil(waitLeft / 3_600_000)} h.
          </span>
          <button className="text-violet-600 dark:text-violet-300" onClick={() => db.buckets.update(b.id, { unlockRequest: null })}>
            Me arrepentí
          </button>
        </div>
      )}
    </div>
  )
}

export function Deudas({ data }: { data: Data }) {
  const [open, setOpen] = useState(false)
  const [direction, setDirection] = useState<'debo' | 'me_deben'>('debo')
  const [person, setPerson] = useState('')
  const [total, setTotal] = useState(0)
  const [installment, setInstallment] = useState(0)
  const [note, setNote] = useState('')

  const paid = (id: string) => data.debtTxs.filter((t) => t.debtId === id).reduce((s, t) => s + t.amount, 0)
  const groups = [
    { dir: 'debo' as const, title: 'Lo que debo' },
    { dir: 'me_deben' as const, title: 'Lo que me deben' },
  ]

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Deudas y préstamos</h1>
      <p className="text-sm text-slate-600 dark:text-slate-400">
        Los pagos se registran en <strong>Registrar, tipo Otro, Pago de deuda</strong> (o "Me pagaron un préstamo") y se descuentan aquí solos.
      </p>
      {groups.map((g) => {
        const list = data.debts.filter((d) => d.direction === g.dir)
        const pendiente = list.filter((d) => !d.closed).reduce((s, d) => s + Math.max(0, d.total - paid(d.id)), 0)
        return (
          <Card key={g.dir} title={g.title} right={<span className="font-bold tabular-nums">{formatCOP(pendiente)}</span>}>
            {list.length === 0 && (
              <p className="text-sm text-slate-500">
                {g.dir === 'debo'
                  ? 'Nada registrado. Agrega la deuda del celular y, si la tienes que devolver, la ayuda para el primer arriendo.'
                  : 'Nadie te debe, o todavía no lo has registrado.'}
              </p>
            )}
            <ul className="space-y-4">
              {list.map((d) => {
                const p = paid(d.id)
                const left = Math.max(0, d.total - p)
                return (
                  <li key={d.id} className={d.closed ? 'opacity-50' : ''}>
                    <div className="flex justify-between text-sm">
                      <span className="font-medium">{d.person}</span>
                      <span className="tabular-nums">
                        Falta <strong>{formatCOP(left)}</strong> de {formatCOP(d.total)}
                      </span>
                    </div>
                    <Progress value={p} max={d.total} />
                    <div className="mt-1 flex justify-between text-xs text-slate-500">
                      <span>
                        {d.installment ? `Cuota ${formatCOP(d.installment)} · ` : ''}
                        {d.note}
                      </span>
                      <button className="text-violet-600 dark:text-violet-300" onClick={() => db.debts.update(d.id, { closed: !d.closed })}>
                        {d.closed ? 'Reabrir' : left === 0 ? 'Cerrar (pagada)' : 'Cerrar'}
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          </Card>
        )
      })}
      <Button className="w-full" onClick={() => setOpen(true)}>
        Nueva deuda o préstamo
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Nueva deuda o préstamo">
        <div className="space-y-3">
          <Segmented
            label="Dirección"
            value={direction}
            onChange={setDirection}
            options={[
              { value: 'debo', label: 'Yo debo' },
              { value: 'me_deben', label: 'Me deben' },
            ]}
          />
          <input className={inputCls} placeholder="Persona o entidad" value={person} onChange={(e) => setPerson(e.target.value)} aria-label="Persona" />
          <label className="block text-sm">
            Total
            <MoneyInput value={total} onChange={setTotal} label="Total" />
          </label>
          <label className="block text-sm">
            Cuota (opcional)
            <MoneyInput value={installment} onChange={setInstallment} label="Cuota" />
          </label>
          <input className={inputCls} placeholder="Nota (ej: celular)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Nota" />
          <Button
            className="w-full"
            disabled={!person.trim() || !total}
            onClick={async () => {
              await db.debts.add({ id: uid(), direction, person: person.trim(), total, installment: installment || null, note, createdAt: Date.now(), closed: false })
              setOpen(false)
              setPerson('')
              setTotal(0)
              setInstallment(0)
              setNote('')
              toast('Guardado')
            }}
          >
            Guardar
          </Button>
        </div>
      </Modal>
    </div>
  )
}

export function Revision({ data }: { data: Data }) {
  const monday = weekStart(addDays(todayISO(), -1)) // el domingo revisa la semana que termina
  const week = inWeek(data.movements, monday)
  const spent = spentByCategory(week)
  const trips = week.filter((m) => m.type === 'gasto' && m.categoryId === 'transporte').length
  const sinCat = week.filter((m) => (m.type === 'gasto' || m.type === 'ingreso') && !m.categoryId).length
  const flex = data.categories.filter((c) => c.group === 'gasto' && c.account === 'personal' && c.kind === 'flexible')
  const [meta, setMeta] = useState(String(data.settings.metaSemana ?? ''))

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Revisión del domingo</h1>
      <p className="text-sm text-slate-500">
        Semana del {fmtDate(monday)} al {fmtDate(addDays(monday, 6))}
      </p>
      {data.settings.metaSemana ? (
        <Card title="Tu meta de la semana pasada">
          <p className="text-sm">“{String(data.settings.metaSemana)}”</p>
        </Card>
      ) : null}
      <Card title="1. Gastos flexibles">
        <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
          {flex.map((c) => {
            const s = spent.get(c.id) ?? 0
            const wl = weeklyLimit(c.monthlyLimit)
            return (
              <li key={c.id} className="flex items-center justify-between py-2">
                <span>
                  <CatIcon id={c.id} size={28} /> {c.name}
                </span>
                <span className="flex items-center gap-2 tabular-nums">
                  {formatCOP(s)}
                  <LightBadge light={semaforo(s, wl)} />
                </span>
              </li>
            )
          })}
        </ul>
      </Card>
      <Card title="2. Transporte">
        <p className="text-sm">
          <strong>{trips} viajes</strong> por {formatCOP(spent.get('transporte') ?? 0)}. Tu promedio antes era de unos 3 viajes en cada día con viaje.
        </p>
      </Card>
      <Card title="3. Pendientes">
        <p className="text-sm">
          {sinCat === 0 ? 'Todo tiene categoría.' : `${sinCat} movimientos sin categoría.`} {data.pending.length > 0 && `${data.pending.length} compras en pausa.`}
        </p>
      </Card>
      <Card title="4. Meta para la próxima semana">
        <textarea
          className={inputCls}
          rows={2}
          value={meta}
          onChange={(e) => setMeta(e.target.value)}
          placeholder="Ej: máximo 1 viaje en moto por día fuera del trabajo"
          aria-label="Meta de la semana"
        />
        <Button
          className="mt-2 w-full"
          onClick={async () => {
            await setSetting('metaSemana', meta.trim())
            const first = !data.reviews.some((r) => r.weekStart === monday)
            await completeReview(monday, meta.trim())
            toast(first ? 'Revisión completada (+40 XP)' : 'Revisión actualizada')
          }}
        >
          {data.reviews.some((r) => r.weekStart === monday) ? 'Actualizar revisión' : 'Completar revisión'}
        </Button>
      </Card>
    </div>
  )
}

export function Ajustes({ data, onLock }: { data: Data; onLock: () => void }) {
  const [pwOpen, setPwOpen] = useState<'export' | 'import' | null>(null)
  const [pw, setPw] = useState('')
  const [pin, setPin] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<EncryptedBackup | null>(null)
  const hasPin = !!data.settings.pin

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Ajustes</h1>

      <Card title="Tus números base">
        <div className="space-y-3 text-sm">
          <label className="block">
            Tu nombre (para el saludo)
            <input className={inputCls} value={String(data.settings.nombre ?? '')} onChange={(e) => setSetting('nombre', e.target.value)} placeholder="Opcional" />
          </label>
          <label className="block">
            Salario fijo mensual
            <MoneyInput label="Salario fijo mensual" value={data.salarioFijo} onChange={(n) => setSetting('salarioFijo', n)} />
          </label>
          <label className="block">
            Saldo inicial: lo que tenías en tu cuenta antes del primer movimiento que registraste o importaste
            <MoneyInput label="Saldo inicial" value={data.saldoInicial} onChange={(n) => setSetting('saldoInicial', n)} />
          </label>
          <label className="block">
            Avisarme cuando pase de este número de viajes en un día
            <input
              type="number"
              min={1}
              className={inputCls}
              value={data.maxViajesDia}
              onChange={(e) => setSetting('maxViajesDia', Math.max(1, Number(e.target.value) || 1))}
            />
          </label>
        </div>
      </Card>

      <Card title="Apariencia y recompensas">
        <div className="space-y-4 text-sm">
          <div>
            <p className="mb-1 font-medium">Tema</p>
            <Segmented
              label="Tema"
              value={String(data.settings.tema ?? 'oscuro')}
              onChange={(v) => setSetting('tema', v)}
              options={[
                { value: 'oscuro', label: 'Oscuro' },
                { value: 'claro', label: 'Claro' },
                { value: 'sistema', label: 'Sistema' },
              ]}
            />
          </div>
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-1" checked={data.modoSerio} onChange={(e) => setSetting('modoSerio', e.target.checked)} />
            <span>
              <strong>Modo serio</strong>
              <span className="block text-xs text-slate-500">Oculta niveles, XP e insignias. Se mantienen los retos, la plata salvada y el puntaje.</span>
            </span>
          </label>
          <label className="block">
            Premio por reto ganado: % de lo que salves
            <input
              type="number"
              min={0}
              max={50}
              className={inputCls}
              value={Math.round(data.premioPct * 100)}
              onChange={(e) => setSetting('premioPct', Math.min(50, Math.max(0, Number(e.target.value) || 0)) / 100)}
            />
            <span className="text-xs text-slate-500">Solo se libera si tu colchón cubre 7 días o más. Máximo 50 %.</span>
          </label>
          <div>
            <p className="mb-1 font-medium">Reparto del ingreso extra (%)</p>
            <div className="grid grid-cols-3 gap-2">
              {(['colchon', 'metas', 'libre'] as const).map((k) => (
                <label key={k} className="text-xs">
                  {k === 'colchon' ? 'Colchón' : k === 'metas' ? 'Metas' : 'Libre'}
                  <input
                    type="number"
                    min={0}
                    max={100}
                    className={inputCls}
                    value={data.repartoExtra[k]}
                    onChange={(e) => {
                      const v = Math.min(100, Math.max(0, Number(e.target.value) || 0))
                      const next = { ...data.repartoExtra, [k]: v }
                      // "libre" absorbe la diferencia para que siempre sume 100
                      if (k !== 'libre') next.libre = Math.max(0, 100 - next.colchon - next.metas)
                      setSetting('repartoExtra', next)
                    }}
                  />
                </label>
              ))}
            </div>
            <span className="text-xs text-slate-500">El colchón recibe su parte hasta llenar su meta; lo que sobre va a Metas.</span>
          </div>
          <label className="block">
            Parte de tu socio en el negocio de minutos (%)
            <input
              type="number"
              min={0}
              max={100}
              className={inputCls}
              value={Math.round(data.socioPct * 100)}
              onChange={(e) => setSetting('socioPct', Math.min(100, Math.max(0, Number(e.target.value) || 0)) / 100)}
            />
          </label>
        </div>
      </Card>

      <Card title="PIN de acceso">
        <p className="mb-2 text-sm text-slate-500">
          {hasPin
            ? 'La app pide el PIN al abrirse.'
            : 'Sin PIN, cualquiera que use este dispositivo puede ver tus finanzas.'}{' '}
          El PIN bloquea la pantalla, pero no cifra los datos guardados en el dispositivo.
        </p>
        <div className="flex gap-2">
          <input
            className={inputCls}
            inputMode="numeric"
            maxLength={8}
            placeholder="Nuevo PIN (4 a 8 dígitos)"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            aria-label="Nuevo PIN"
          />
          <Button
            disabled={pin.length < 4}
            onClick={async () => {
              await setSetting('pin', await hashPin(pin))
              setPin('')
              toast('PIN guardado')
            }}
          >
            Guardar
          </Button>
        </div>
        {hasPin && (
          <div className="mt-2 flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={onLock}>
              Bloquear ahora
            </Button>
            <Button
              variant="ghost"
              className="flex-1"
              onClick={async () => {
                if (!confirm('¿Quitar el PIN?')) return
                await db.settings.delete('pin')
                toast('PIN eliminado')
              }}
            >
              Quitar PIN
            </Button>
          </div>
        )}
      </Card>

      <Card title="Respaldo">
        <p className="mb-3 text-sm text-slate-500">
          Tus datos solo están en este dispositivo. Si borras el navegador o pierdes el celular, se pierden. Haz un respaldo cifrado cada semana.
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Button onClick={() => setPwOpen('export')}>Exportar respaldo</Button>
          <Button variant="secondary" onClick={() => fileRef.current?.click()}>
            Restaurar respaldo
          </Button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            try {
              setFile(JSON.parse(await f.text()))
              setPwOpen('import')
            } catch {
              toast('Ese archivo no es un respaldo válido.', 'warn')
            }
          }}
        />
        <Button
          variant="ghost"
          className="mt-2 w-full"
          onClick={() => download(`movimientos-${todayISO()}.csv`, toCSV(data.movements, data.categories), 'text/csv;charset=utf-8')}
        >
          Exportar movimientos a CSV (para Excel)
        </Button>
      </Card>

      <Card title="Zona de peligro">
        <Button
          variant="danger"
          className="w-full"
          onClick={async () => {
            if (!confirm('Esto borra TODOS tus datos de este dispositivo y no se puede deshacer. ¿Hiciste un respaldo?')) return
            await wipeAll()
            location.reload()
          }}
        >
          Borrar todos los datos
        </Button>
      </Card>

      <Modal open={!!pwOpen} onClose={() => setPwOpen(null)} title={pwOpen === 'export' ? 'Contraseña del respaldo' : 'Contraseña para restaurar'}>
        <p className="mb-2 text-sm text-slate-500">
          {pwOpen === 'export'
            ? 'El archivo queda cifrado con esta contraseña. Si la olvidas, no se puede recuperar.'
            : 'Restaurar reemplaza todos los datos actuales por los del respaldo.'}
        </p>
        <input type="password" className={inputCls} value={pw} onChange={(e) => setPw(e.target.value)} aria-label="Contraseña" autoFocus />
        <Button
          className="mt-3 w-full"
          disabled={pw.length < 6}
          onClick={async () => {
            try {
              if (pwOpen === 'export') {
                const enc = await encryptJSON(await dumpAll(), pw)
                download(`respaldo-finanzas-${todayISO()}.json`, JSON.stringify(enc), 'application/json')
                toast('Respaldo descargado')
              } else if (file) {
                await restoreAll(await decryptJSON(file, pw))
                toast('Respaldo restaurado')
              }
              setPwOpen(null)
              setPw('')
            } catch (err) {
              toast((err as Error).message, 'warn')
            }
          }}
        >
          {pwOpen === 'export' ? 'Descargar' : 'Restaurar'}
        </Button>
        <p className="mt-2 text-xs text-slate-500">Mínimo 6 caracteres.</p>
      </Modal>
    </div>
  )
}
