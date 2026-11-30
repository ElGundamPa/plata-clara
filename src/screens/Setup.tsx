import { useState } from 'react'
import { applySetup, setSetting, type SetupValues } from '../lib/db'
import { formatCOP } from '../lib/money'
import { Button, Card, inputCls, MoneyInput } from '../ui'

const FIELDS: { key: keyof SetupValues; label: string; hint: string }[] = [
  { key: 'salario', label: 'Salario fijo mensual', hint: 'Solo lo garantizado. Los ingresos variables no cuentan aquí.' },
  { key: 'arriendo', label: 'Arriendo mensual', hint: '' },
  { key: 'servicios', label: 'Servicios (agua, luz, gas) al mes', hint: 'Si no sabes, usa el promedio de los últimos recibos.' },
  { key: 'internet', label: 'Internet al mes', hint: '' },
  { key: 'saldo', label: '¿Cuánto tienes hoy en tu cuenta?', hint: 'Es el punto de partida. Si vas a importar extractos de Nequi, puedes dejarlo en $0.' },
]

export default function Setup({ onDone }: { onDone: () => void }) {
  const [v, setV] = useState<SetupValues>({ salario: 0, arriendo: 0, servicios: 0, internet: 0, saldo: 0 })
  const [nombre, setNombre] = useState('')
  const vivienda = v.arriendo + v.servicios + v.internet
  const share = v.salario ? vivienda / v.salario : 0

  return (
    <div className="mx-auto max-w-md space-y-4 px-4 py-8">
      <h1 className="text-2xl font-bold">Configura tu plan</h1>
      <p className="text-sm text-slate-600 dark:text-slate-400">
        Estos datos se guardan solo en este dispositivo. Los puedes cambiar después en Ajustes y Presupuesto.
      </p>
      <Card>
        <div className="space-y-4">
          <label className="block text-sm font-medium">
            ¿Cómo te llamo? <span className="font-normal text-slate-500">(opcional)</span>
            <input className={`${inputCls} mt-1`} value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Tu nombre" autoComplete="given-name" />
          </label>
          {FIELDS.map((f) => (
            <label key={f.key} className="block text-sm font-medium">
              {f.label}
              <div className="mt-1">
                <MoneyInput label={f.label} value={v[f.key]} onChange={(n) => setV({ ...v, [f.key]: n })} />
              </div>
              {f.hint && <span className="mt-1 block text-xs font-normal text-slate-500">{f.hint}</span>}
            </label>
          ))}
        </div>
      </Card>
      {v.salario > 0 && vivienda > 0 && (
        <div
          role="status"
          className="rounded-2xl bg-slate-100 p-4 text-sm text-slate-800 dark:bg-slate-800 dark:text-slate-100"
        >
          La vivienda se lleva el <strong>{Math.round(share * 100)} %</strong> de tu salario fijo. Te quedan{' '}
          <strong>{formatCOP(v.salario - vivienda)}</strong> al mes para todo lo demás.
          <br />
          Cada quincena se separarán {formatCOP(Math.round(vivienda / 2))} para vivienda.
          {share > 0.4 && (
            <>
              <br />
              Para que la vivienda pese el 40 %, tu ingreso tendría que ser {formatCOP(Math.round(vivienda / 0.4))} al mes. La app te ayuda a llegar ahí en “Crecer ingresos”.
            </>
          )}
        </div>
      )}
      <Button
        className="w-full py-3"
        disabled={!v.salario}
        onClick={async () => {
          await applySetup(v)
          if (nombre.trim()) await setSetting('nombre', nombre.trim())
          onDone()
        }}
      >
        Empezar
      </Button>
    </div>
  )
}
