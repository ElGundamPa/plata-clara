import { useEffect, useState } from 'react'
import { db, seedIfEmpty } from './lib/db'
import { checkPin, type PinRecord } from './lib/pin'
import type { Movement } from './lib/types'
import { Button, inputCls, snapshotOf, toast, Toaster, useData } from './ui'
import Inicio from './screens/Inicio'
import Registrar from './screens/Registrar'
import Movimientos from './screens/Movimientos'
import Presupuesto from './screens/Presupuesto'
import Importar from './screens/Importar'
import Setup from './screens/Setup'
import Progreso from './screens/Progreso'
import Crecer from './screens/Crecer'
import { settleChallenges } from './lib/actions'
import { formatCOP } from './lib/money'
import { Ajustes, Bolsillos, Deudas, Mas, Revision } from './screens/Mas'

const NAV = [
  { id: 'inicio', label: 'Inicio', icon: '🏠' },
  { id: 'movimientos', label: 'Movimientos', icon: '📋' },
  { id: 'registrar', label: 'Registrar', icon: '＋' },
  { id: 'progreso', label: 'Progreso', icon: '🏆' },
  { id: 'mas', label: 'Más', icon: '☰' },
]
const SUB = ['bolsillos', 'deudas', 'revision', 'ajustes', 'importar', 'presupuesto', 'crecer']

export default function App() {
  const [ready, setReady] = useState(false)
  const [locked, setLocked] = useState<boolean | null>(null)
  const [tab, setTab] = useState('inicio')
  const [editing, setEditing] = useState<Movement | undefined>()
  const data = useData()

  useEffect(() => {
    seedIfEmpty().then(async () => {
      setLocked(!!(await db.settings.get('pin')))
      setReady(true)
    })
  }, [])

  // Tema: oscuro por defecto
  const tema = String(data?.settings.tema ?? 'oscuro')
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => document.documentElement.classList.toggle('dark', tema === 'oscuro' || (tema === 'sistema' && mq.matches))
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [tema])

  // Cierra retos ganados o perdidos al abrir la app
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    if (!data || settled || locked !== false) return
    setSettled(true)
    settleChallenges(snapshotOf(data), data.premioPct, data.dificultad).then((won) => {
      for (const c of won) toast(`🎯 Ganaste: ${c.title}${c.reward ? ` · +${formatCOP(c.reward)} a Premios` : ''}`)
    })
  }, [data, settled, locked])

  const go = (t: string) => {
    setEditing(undefined)
    setTab(t)
    window.scrollTo(0, 0)
  }

  if (!ready || locked === null || !data) return <div className="p-8 text-center text-slate-500">Cargando…</div>
  if (locked) return <Lock pin={data.settings.pin as PinRecord} onUnlock={() => setLocked(false)} />
  if (!data.settings.configurado && data.movements.length === 0) return <Setup onDone={() => go('inicio')} />

  const active = SUB.includes(tab) ? 'mas' : tab

  return (
    <div className="mx-auto min-h-dvh max-w-md pb-28 md:max-w-2xl">
      <main className="space-y-4 px-4 pt-6">
        {SUB.includes(tab) && (
          <button className="text-sm text-indigo-600 dark:text-indigo-300" onClick={() => go('mas')}>
            ‹ Más
          </button>
        )}
        {tab === 'inicio' && <Inicio data={data} go={go} />}
        {tab === 'registrar' && <Registrar key={editing?.id ?? 'new'} data={data} editing={editing} onDone={() => go(editing ? 'movimientos' : 'inicio')} />}
        {tab === 'movimientos' && (
          <Movimientos
            data={data}
            onEdit={(m) => {
              setEditing(m)
              setTab('registrar')
            }}
          />
        )}
        {tab === 'presupuesto' && <Presupuesto data={data} />}
        {tab === 'progreso' && <Progreso data={data} />}
        {tab === 'crecer' && <Crecer data={data} />}
        {tab === 'mas' && <Mas go={go} />}
        {tab === 'bolsillos' && <Bolsillos data={data} />}
        {tab === 'deudas' && <Deudas data={data} />}
        {tab === 'revision' && <Revision data={data} />}
        {tab === 'importar' && <Importar data={data} onDone={() => go('movimientos')} />}
        {tab === 'ajustes' && <Ajustes data={data} onLock={() => setLocked(true)} />}
      </main>

      <nav
        aria-label="Navegación principal"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur dark:border-slate-800 dark:bg-slate-950/95"
      >
        <ul className="mx-auto flex max-w-md md:max-w-2xl">
          {NAV.map((n) => (
            <li key={n.id} className="flex-1">
              <button
                onClick={() => go(n.id)}
                aria-current={active === n.id ? 'page' : undefined}
                className={`flex w-full flex-col items-center gap-0.5 py-2 text-[11px] ${
                  n.id === 'registrar'
                    ? ''
                    : active === n.id
                      ? 'text-indigo-600 dark:text-indigo-300'
                      : 'text-slate-500'
                }`}
              >
                {n.id === 'registrar' ? (
                  <span className="-mt-5 flex h-14 w-14 items-center justify-center rounded-full bg-indigo-600 text-3xl text-white shadow-lg">＋</span>
                ) : (
                  <span className="text-xl" aria-hidden>
                    {n.icon}
                  </span>
                )}
                {n.label}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <Toaster />
    </div>
  )
}

function Lock({ pin, onUnlock }: { pin: PinRecord; onUnlock: () => void }) {
  const [value, setValue] = useState('')
  const [error, setError] = useState(false)
  return (
    <div className="mx-auto flex min-h-dvh max-w-xs flex-col items-center justify-center gap-4 px-6">
      <span className="text-5xl" aria-hidden>
        🔒
      </span>
      <h1 className="text-lg font-bold">Ingresa tu PIN</h1>
      <form
        className="w-full space-y-3"
        onSubmit={async (e) => {
          e.preventDefault()
          if (await checkPin(value, pin)) onUnlock()
          else {
            setError(true)
            setValue('')
          }
        }}
      >
        <input
          type="password"
          inputMode="numeric"
          autoFocus
          aria-label="PIN"
          className={`${inputCls} text-center text-2xl tracking-[0.5em]`}
          value={value}
          onChange={(e) => {
            setError(false)
            setValue(e.target.value.replace(/\D/g, ''))
          }}
        />
        {error && <p className="text-center text-sm text-red-600">PIN incorrecto.</p>}
        <Button type="submit" className="w-full" disabled={value.length < 4}>
          Entrar
        </Button>
      </form>
    </div>
  )
}
