import { useEffect, useState } from 'react'
import { db, seedIfEmpty } from './lib/db'
import { checkPin, type PinRecord } from './lib/pin'
import type { Movement, MovType } from './lib/types'
import { ArrowLeftRight, ChartPie, ChevronLeft, LayoutDashboard, Lock as LockIcon, Plus, Trophy } from 'lucide-react'
import Analisis from './screens/Analisis'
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
  { id: 'inicio', label: 'Inicio', icon: LayoutDashboard },
  { id: 'movimientos', label: 'Movimientos', icon: ArrowLeftRight },
  { id: 'registrar', label: 'Registrar', icon: Plus },
  { id: 'analisis', label: 'Análisis', icon: ChartPie },
  { id: 'progreso', label: 'Progreso', icon: Trophy },
]
const SUB = ['bolsillos', 'deudas', 'revision', 'ajustes', 'importar', 'presupuesto', 'crecer', 'mas']

export default function App() {
  const [ready, setReady] = useState(false)
  const [locked, setLocked] = useState<boolean | null>(null)
  const [tab, setTab] = useState('inicio')
  const [editing, setEditing] = useState<Movement | undefined>()
  const [preset, setPreset] = useState<MovType | undefined>()
  const [catFilter, setCatFilter] = useState<string | undefined>()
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
      for (const c of won) toast(`Ganaste: ${c.title}${c.reward ? ` · +${formatCOP(c.reward)} a Premios` : ''}`)
    })
  }, [data, settled, locked])

  const go = (t: string) => {
    setEditing(undefined)
    setPreset(undefined)
    setCatFilter(undefined)
    setTab(t)
    window.scrollTo(0, 0)
  }

  if (!ready || locked === null || !data) return <div className="p-8 text-center text-slate-500">Cargando…</div>
  if (locked) return <Lock pin={data.settings.pin as PinRecord} onUnlock={() => setLocked(false)} />
  if (!data.settings.configurado && data.movements.length === 0) return <Setup onDone={() => go('inicio')} />

  const active = SUB.includes(tab) ? '' : tab

  return (
    <div className="mx-auto min-h-dvh max-w-md pb-28 md:max-w-2xl">
      <main className="space-y-4 px-4 pt-6">
        {SUB.includes(tab) && (
          <button className="flex items-center gap-1 text-sm font-medium text-violet-600 dark:text-violet-300" onClick={() => go(tab === 'mas' ? 'inicio' : 'mas')}>
            <ChevronLeft size={18} /> {tab === 'mas' ? 'Inicio' : 'Más'}
          </button>
        )}
        {tab === 'inicio' && (
          <Inicio
            data={data}
            go={go}
            register={(t) => {
              go('registrar')
              setPreset(t)
            }}
          />
        )}
        {tab === 'registrar' && (
          <Registrar key={(editing?.id ?? 'new') + (preset ?? '')} data={data} editing={editing} initialType={preset} onDone={() => go(editing ? 'movimientos' : 'inicio')} />
        )}
        {tab === 'analisis' && (
          <Analisis
            data={data}
            onOpenCategory={(id) => {
              go('movimientos')
              setCatFilter(id)
            }}
          />
        )}
        {tab === 'movimientos' && (
          <Movimientos
            key={catFilter ?? 'all'}
            initialCategory={catFilter}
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
        className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl dark:border-white/5 dark:bg-[#0b0d14]/90"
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
                      ? 'text-violet-600 dark:text-violet-300'
                      : 'text-slate-500'
                }`}
              >
                {n.id === 'registrar' ? (
                  <span className="-mt-6 flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-fuchsia-500 text-white shadow-lg shadow-violet-900/40">
                    <Plus size={28} strokeWidth={2.5} />
                  </span>
                ) : (
                  <n.icon size={22} strokeWidth={active === n.id ? 2.25 : 1.75} aria-hidden />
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
      <span className="flex h-16 w-16 items-center justify-center rounded-3xl bg-violet-600/15 text-violet-400" aria-hidden>
        <LockIcon size={30} />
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
