import { useRef, useState } from 'react'
import { db, setSetting, uid } from '../lib/db'
import { moveBetweenBuckets } from '../lib/actions'
import { bucketBalance, inWeek, spentByCategory, weeklyLimit, semaforo } from '../lib/budget'
import { decryptJSON, download, dumpAll, encryptJSON, restoreAll, toCSV, wipeAll, type EncryptedBackup } from '../lib/backup'
import { hashPin } from '../lib/pin'
import { addDays, fmtDate, formatCOP, todayISO, weekStart } from '../lib/money'
import { Button, Card, inputCls, LightBadge, Modal, MoneyInput, Progress, Segmented, toast, type Data } from '../ui'

export function Mas({ go }: { go: (t: string) => void }) {
  const items = [
    ['bolsillos', '🗂️', 'Bolsillos', 'Arriendo, servicios, colchón y fondo de emergencia'],
    ['deudas', '🤝', 'Deudas y préstamos', 'Lo que debes y lo que te deben'],
    ['importar', '📥', 'Importar extractos de Nequi', 'Sube tus PDF y clasifica los movimientos'],
    ['revision', '🗓️', 'Revisión del domingo', '2 minutos para revisar la semana'],
    ['ajustes', '⚙️', 'Ajustes', 'Salario, PIN, respaldo y exportar'],
  ]
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Más</h1>
      {items.map(([id, e, t, d]) => (
        <button
          key={id}
          onClick={() => go(id)}
          className="flex w-full items-center gap-3 rounded-2xl bg-white p-4 text-left ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:ring-slate-800 dark:hover:bg-slate-800"
        >
          <span className="text-2xl" aria-hidden>
            {e}
          </span>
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
          <Card key={b.id} title={`${b.emoji} ${b.name}`} right={<span className="font-bold tabular-nums">{formatCOP(bal)}</span>}>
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
                  {b.emoji} {b.name}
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
                  {b.emoji} {b.name}
                </option>
              ))}
            </select>
          </label>
          <MoneyInput value={amount} onChange={setAmount} label="Monto a mover" />
          <Button
            className="w-full"
            disabled={!amount || from === to}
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
        Los pagos se registran en <strong>Registrar → Otro → Pago de deuda</strong> (o "Me pagaron un préstamo") y se descuentan aquí solos.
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
                      <button className="text-indigo-600 dark:text-indigo-300" onClick={() => db.debts.update(d.id, { closed: !d.closed })}>
                        {d.closed ? 'Reabrir' : left === 0 ? 'Cerrar ✓' : 'Cerrar'}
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
        ＋ Nueva deuda o préstamo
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
                  {c.emoji} {c.name}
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
          {sinCat === 0 ? '✅ Todo tiene categoría.' : `${sinCat} movimientos sin categoría.`} {data.pending.length > 0 && `${data.pending.length} compras en pausa.`}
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
            toast('Meta guardada')
          }}
        >
          Guardar meta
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
            Salario fijo mensual
            <MoneyInput label="Salario fijo mensual" value={data.salarioFijo} onChange={(n) => setSetting('salarioFijo', n)} />
          </label>
          <label className="block">
            Saldo con el que empiezas (lo que tienes hoy en Nequi)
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
