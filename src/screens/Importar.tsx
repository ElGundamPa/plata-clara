import { useMemo, useRef, useState } from 'react'
import { importMovements, type Draft } from '../lib/actions'
import { csvToDrafts, isDuplicate } from '../lib/csvImport'
import { setSetting } from '../lib/db'
import { buildProposals, openingBalance, parseNequiText, type Confidence, type NequiRow, type Proposal, type Rule } from '../lib/nequi'
import { fmtDate, formatCOP } from '../lib/money'
import { TYPE_LABEL, type Account, type MovType } from '../lib/types'
import { Button, Card, inputCls, Modal, MoneyInput, Segmented, toast, type Data } from '../ui'

interface FileInfo {
  name: string
  period: string
  rows: number
  breaks: number
}

interface PasswordAsk {
  fileName: string
  incorrect: boolean
  multiple: boolean
  resolve: (r: { password: string; reuse: boolean } | null) => void
}

type Choice = { type: MovType; categoryId: string | null; account: Account } | 'skip'
type Tab = 'revisar' | 'probable' | 'seguro' | 'duplicado'

const PAGE = 40
const EXTRA_TYPES: MovType[] = ['propio', 'prestamo_dado', 'prestamo_recibido', 'pago_deuda', 'cobro_prestamo']

const encode = (c: Choice) => (c === 'skip' ? 'skip' : c.categoryId ? `cat:${c.categoryId}` : `type:${c.type}`)

export default function Importar({ data, onDone }: { data: Data; onDone: () => void }) {
  const [files, setFiles] = useState<FileInfo[]>([])
  const [rows, setRows] = useState<NequiRow[]>([])
  const [busy, setBusy] = useState('')
  const [groupP2P, setGroupP2P] = useState(true)
  const [choices, setChoices] = useState<Record<string, Choice>>({})
  const [newRules, setNewRules] = useState<Rule[]>([])
  const [tab, setTab] = useState<Tab>('revisar')
  const [shown, setShown] = useState(PAGE)
  const [useOpening, setUseOpening] = useState(true)
  const [openings, setOpenings] = useState<{ from: string; value: number | null }[]>([])
  const [csv, setCsv] = useState<{ name: string; drafts: Draft[]; errors: { line: number; message: string }[]; looksLikeExport: boolean } | null>(null)
  const [csvSaldo, setCsvSaldo] = useState(0)
  const [pwAsk, setPwAsk] = useState<PasswordAsk | null>(null)
  const pwAskRef = useRef<PasswordAsk | null>(null)

  // Pide la contraseña de un PDF en un modal. Devuelve null si el usuario cancela.
  function askPassword(fileName: string, incorrect: boolean, multiple: boolean) {
    return new Promise<{ password: string; reuse: boolean } | null>((resolve) => {
      const ask: PasswordAsk = {
        fileName,
        incorrect,
        multiple,
        resolve: (r) => {
          pwAskRef.current = null
          setPwAsk(null)
          resolve(r)
        },
      }
      pwAskRef.current = ask
      setPwAsk(ask)
    })
  }

  const rules = useMemo(() => [...newRules, ...((data.settings.reglas as Rule[]) ?? [])], [newRules, data.settings.reglas])
  const proposals = useMemo(() => buildProposals(rows, rules, groupP2P), [rows, rules, groupP2P])

  const imported = useMemo(() => new Set(data.movements.flatMap((m) => m.importKeys ?? [])), [data.movements])
  const manual = useMemo(
    () => new Set(data.movements.filter((m) => !m.importKeys?.length).map((m) => `${m.date}|${m.amount}|${m.type}`)),
    [data.movements],
  )

  const catById = useMemo(() => new Map(data.categories.map((c) => [c.id, c])), [data.categories])

  const status = (p: Proposal): Tab => {
    if (p.keys.some((k) => imported.has(k)) || manual.has(`${p.date}|${p.amount}|${p.type}`)) return 'duplicado'
    return p.confidence as Confidence
  }
  const choiceOf = (p: Proposal): Choice => {
    if (choices[p.id]) return choices[p.id]
    if (status(p) === 'duplicado') return 'skip'
    return { type: p.type, categoryId: p.categoryId, account: p.account }
  }

  const groups: Record<Tab, Proposal[]> = { revisar: [], probable: [], seguro: [], duplicado: [] }
  for (const p of proposals) groups[status(p)].push(p)
  const toImport = proposals.filter((p) => choiceOf(p) !== 'skip')
  const pendingReview = groups.revisar.filter((p) => {
    const c = choiceOf(p)
    return c !== 'skip' && !c.categoryId && (c.type === 'gasto' || c.type === 'ingreso')
  }).length

  const earliest = rows.length ? rows.reduce((a, r) => (r.date < a.date ? r : a)).date : null
  const hasOlder = earliest ? data.movements.some((m) => m.date < earliest) : false
  // saldo de apertura del extracto más antiguo
  const opening = openings.length ? [...openings].sort((a, b) => a.from.localeCompare(b.from))[0].value : null

  async function onFiles(list: FileList | null) {
    if (!list?.length) return
    const first = list[0]
    if (/\.csv$/i.test(first.name) || first.type === 'text/csv') {
      const r = csvToDrafts(await first.text(), data.categories)
      setCsv({ name: first.name, ...r })
      setFiles([])
      setRows([])
      if (r.drafts.length === 0) toast('No encontré movimientos válidos en el CSV.', 'warn')
      return
    }
    setCsv(null)
    setBusy('Leyendo PDF…')
    try {
      const { pdfToText, PdfPasswordError } = await import('../lib/pdf')
      const pdfs = Array.from(list)
      const multiple = pdfs.length > 1
      // La contraseña vive solo en esta variable mientras se leen los archivos; no se guarda.
      let reusePw: string | null = null
      const isPwError = (e: unknown) => e instanceof PdfPasswordError

      const readPdf = async (f: File): Promise<string | null> => {
        const buf = await f.arrayBuffer()
        try {
          return await pdfToText(buf)
        } catch (e) {
          if (!isPwError(e)) throw e
        }
        if (reusePw !== null) {
          try {
            return await pdfToText(buf, reusePw)
          } catch (e) {
            if (!isPwError(e)) throw e
          }
        }
        let incorrect = false
        for (;;) {
          setBusy(`Esperando la contraseña de ${f.name}…`)
          const r = await askPassword(f.name, incorrect, multiple)
          if (!r) return null
          setBusy('Leyendo PDF…')
          try {
            const text = await pdfToText(buf, r.password)
            reusePw = r.reuse ? r.password : null
            return text
          } catch (e) {
            if (!isPwError(e)) throw e
            incorrect = true
          }
        }
      }

      const infos: FileInfo[] = []
      const all: NequiRow[] = []
      const ops: { from: string; value: number | null }[] = []
      const skipped: string[] = []
      for (const f of pdfs) {
        setBusy('Leyendo PDF…')
        const text = await readPdf(f)
        if (text === null) {
          skipped.push(f.name)
          continue
        }
        const parsed = parseNequiText(text)
        infos.push({
          name: f.name,
          period: parsed.period ? `${fmtDate(parsed.period.from)} a ${fmtDate(parsed.period.to)}` : 'Periodo no encontrado',
          rows: parsed.rows.length,
          breaks: parsed.breaks,
        })
        ops.push({ from: parsed.period?.from ?? parsed.rows.at(-1)?.date ?? '9999', value: openingBalance(parsed.rows) })
        all.push(...parsed.rows)
      }
      reusePw = null
      if (skipped.length) toast(skipped.length === 1 ? `Omití ${skipped[0]}: no se abrió con contraseña.` : `Omití ${skipped.length} archivos que no se abrieron con contraseña.`, 'warn')
      if (!infos.length) return
      const seen = new Set<string>()
      setRows(all.filter((r) => (seen.has(r.key) ? false : (seen.add(r.key), true))))
      setFiles(infos)
      setOpenings(ops)
      setChoices({})
      setShown(PAGE)
      if (!skipped.length && infos.every((i) => i.rows === 0)) toast('No encontré movimientos. ¿Es un extracto de Nequi?', 'warn')
    } catch (e) {
      toast(`No pude leer el PDF: ${(e as Error).message}`, 'warn')
    } finally {
      // si algo falló con el modal abierto, lo cerramos
      pwAskRef.current?.resolve(null)
      setBusy('')
    }
  }

  function setChoice(p: Proposal, value: string) {
    let c: Choice
    if (value === 'skip') c = 'skip'
    else if (value.startsWith('cat:')) {
      const cat = catById.get(value.slice(4))!
      c = { type: cat.group === 'ingreso' ? 'ingreso' : 'gasto', categoryId: cat.id, account: cat.account }
    } else c = { type: value.slice(5) as MovType, categoryId: null, account: 'personal' }
    setChoices((prev) => ({ ...prev, [p.id]: c }))
  }

  function applyToSimilar(p: Proposal) {
    const c = choiceOf(p)
    if (c === 'skip') return
    setNewRules((r) => [{ desc: p.desc, type: c.type, categoryId: c.categoryId, account: c.account }, ...r])
    // las filas iguales se reclasifican solas con la regla; limpiamos elecciones manuales de esas filas
    setChoices((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !proposals.find((x) => x.id === id && x.desc === p.desc))))
    toast(`Regla creada: "${p.desc}"`)
  }

  async function doImport() {
    setBusy('Importando…')
    try {
      const drafts: Draft[] = toImport.map((p) => {
        const c = choiceOf(p) as Exclude<Choice, 'skip'>
        return {
          date: p.date,
          amount: p.amount,
          type: c.type,
          account: c.account,
          categoryId: c.categoryId,
          method: 'Nequi',
          note: p.note,
          importKeys: p.keys,
        }
      })
      const n = await importMovements(drafts)
      if (newRules.length) await setSetting('reglas', rules)
      if (useOpening && !hasOlder && opening !== null && data.movements.length === 0) await setSetting('saldoInicial', opening)
      toast(`Importé ${n} movimientos`)
      onDone()
    } catch (e) {
      toast(`Error al importar: ${(e as Error).message}`, 'warn')
    } finally {
      setBusy('')
    }
  }

  const list = groups[tab]
  const similarCount = (p: Proposal) => list.filter((x) => x.desc === p.desc).length

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Importar extractos de Nequi</h1>
      <Card>
        <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">
          Elige uno o varios PDF del extracto mensual, o un CSV ya clasificado. Si el PDF tiene contraseña, te la pido y lo abro aquí mismo: ni el archivo ni la contraseña salen de este dispositivo.
        </p>
        <label className="block">
          <span className="sr-only">Elegir PDF</span>
          <input
            type="file"
            accept="application/pdf,.pdf,text/csv,.csv"
            multiple
            onChange={(e) => onFiles(e.target.files)}
            className="block w-full text-sm file:mr-3 file:rounded-xl file:border-0 file:bg-violet-600 file:px-4 file:py-2 file:font-semibold file:text-white"
          />
        </label>
        {busy && <p className="mt-3 text-sm font-medium">{busy}</p>}
      </Card>

      {pwAsk && <PasswordModal key={`${pwAsk.fileName}|${pwAsk.incorrect}`} ask={pwAsk} />}

      {csv && <CsvSummary csv={csv} imported={imported} existing={data.movements} saldo={csvSaldo} setSaldo={setCsvSaldo} empty={data.movements.length === 0} onDone={onDone} />}

      {files.length > 0 && (
        <>
          <Card title="Extractos leídos">
            <ul className="space-y-1 text-sm">
              {files.map((f) => (
                <li key={f.name} className="flex justify-between gap-2">
                  <span className="truncate">{f.period}</span>
                  <span className="shrink-0 tabular-nums">
                    {f.rows} movs · {f.breaks === 0 ? 'saldo cuadra' : `${f.breaks} filas no cuadran`}
                  </span>
                </li>
              ))}
            </ul>
            <label className="mt-3 flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={groupP2P} onChange={(e) => setGroupP2P(e.target.checked)} />
              Agrupar los ingresos P2P de cada día en un solo ingreso
            </label>
            {!hasOlder && data.movements.length === 0 && opening !== null && (
              <label className="mt-2 flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={useOpening} onChange={(e) => setUseOpening(e.target.checked)} />
                Usar {formatCOP(opening)} (saldo antes del primer movimiento) como saldo inicial
              </label>
            )}
          </Card>

          <Segmented
            label="Grupo"
            value={tab}
            onChange={(t) => {
              setTab(t)
              setShown(PAGE)
            }}
            options={[
              { value: 'revisar', label: `Revisar ${groups.revisar.length}` },
              { value: 'probable', label: `Probables ${groups.probable.length}` },
              { value: 'seguro', label: `Seguros ${groups.seguro.length}` },
              { value: 'duplicado', label: `Ya están ${groups.duplicado.length}` },
            ]}
          />
          <p className="text-xs text-slate-500">
            {tab === 'revisar' && 'Elige qué fue cada uno. "Aplicar a iguales" crea una regla para las próximas importaciones.'}
            {tab === 'probable' && 'Clasificados por patrón (ej: transferencias de hasta $30.000 = moto o carro). Corrige los que no sean.'}
            {tab === 'seguro' && 'Clasificados con certeza por el nombre del comercio.'}
            {tab === 'duplicado' && 'Ya estaban en la app (importados antes o registrados a mano el mismo día por el mismo valor). No se importan salvo que los cambies.'}
          </p>

          <ul className="space-y-2">
            {list.slice(0, shown).map((p) => {
              const c = choiceOf(p)
              const n = similarCount(p)
              const income = p.type === 'ingreso'
              return (
                <li key={p.id} className="rounded-2xl bg-white p-3 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs text-slate-500">{fmtDate(p.date)}</p>
                      <p className="truncate text-sm font-medium" title={p.desc}>
                        {p.desc}
                      </p>
                      {p.note !== p.desc && <p className="truncate text-xs text-slate-500">{p.note}</p>}
                    </div>
                    <span className={`shrink-0 text-sm font-semibold tabular-nums ${income ? 'text-emerald-600 dark:text-emerald-400' : ''}`}>
                      {income ? '+' : '−'}
                      {formatCOP(p.amount)}
                    </span>
                  </div>
                  <div className="mt-2 flex gap-2">
                    <select aria-label={`Clasificación de ${p.desc}`} className={`${inputCls} py-1.5 text-sm`} value={encode(c)} onChange={(e) => setChoice(p, e.target.value)}>
                      {c !== 'skip' && !c.categoryId && (c.type === 'gasto' || c.type === 'ingreso') && <option value={encode(c)}>— Elige qué fue —</option>}
                      <optgroup label={income ? 'Ingresos' : 'Gastos'}>
                        {data.categories
                          .filter((x) => x.group === (income ? 'ingreso' : 'gasto'))
                          .map((x) => (
                            <option key={x.id} value={`cat:${x.id}`}>
                              {x.name}
                            </option>
                          ))}
                      </optgroup>
                      <optgroup label="Otros">
                        {EXTRA_TYPES.map((t) => (
                          <option key={t} value={`type:${t}`}>
                            {TYPE_LABEL[t]}
                          </option>
                        ))}
                        <option value="skip">No importar</option>
                      </optgroup>
                    </select>
                    {tab === 'revisar' && n > 1 && c !== 'skip' && (c.categoryId || !['gasto', 'ingreso'].includes(c.type)) && (
                      <Button variant="secondary" className="shrink-0 px-3 py-1.5 text-xs" onClick={() => applyToSimilar(p)}>
                        Aplicar a {n} iguales
                      </Button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
          {list.length > shown && (
            <Button variant="ghost" className="w-full" onClick={() => setShown((s) => s + PAGE)}>
              Ver {Math.min(PAGE, list.length - shown)} más de {list.length - shown}
            </Button>
          )}

          <div className="sticky bottom-24 z-30 rounded-2xl bg-white p-3 shadow-lg ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
            {pendingReview > 0 && <p className="mb-2 text-xs text-amber-700 dark:text-amber-300">{pendingReview} quedarán "sin categoría". Puedes clasificarlos después en Movimientos.</p>}
            <Button className="w-full py-3" disabled={!toImport.length || !!busy} onClick={doImport}>
              Importar {toImport.length} movimientos
            </Button>
          </div>
        </>
      )}
    </div>
  )
}

function PasswordModal({ ask }: { ask: PasswordAsk }) {
  const [password, setPassword] = useState('')
  const [reuse, setReuse] = useState(true)
  const [error, setError] = useState(ask.incorrect)
  const cancel = () => ask.resolve(null)
  return (
    <Modal open onClose={cancel} title="Este PDF tiene contraseña">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (password) ask.resolve({ password, reuse: ask.multiple && reuse })
        }}
      >
        <p className="mb-3 truncate text-sm text-slate-600 dark:text-slate-400" title={ask.fileName}>
          {ask.fileName}
        </p>
        <label className="block text-sm font-medium">
          Contraseña del PDF
          <input
            type="password"
            autoFocus
            autoComplete="off"
            className={`${inputCls} mt-1`}
            value={password}
            aria-invalid={error}
            aria-describedby="pdf-pw-hint"
            onChange={(e) => {
              setPassword(e.target.value)
              setError(false)
            }}
          />
        </label>
        {error && (
          <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">
            La contraseña no es correcta. Revísala e inténtalo de nuevo.
          </p>
        )}
        <p id="pdf-pw-hint" className="mt-2 text-xs text-slate-500">
          En Nequi suele ser tu número de cédula. Se usa solo para abrir el archivo en este dispositivo y no se guarda.
        </p>
        {ask.multiple && (
          <label className="mt-3 flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1 accent-violet-600" checked={reuse} onChange={(e) => setReuse(e.target.checked)} />
            Probar esta contraseña con los demás archivos
          </label>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={cancel}>
            {ask.multiple ? 'Omitir este archivo' : 'Cancelar'}
          </Button>
          <button
            type="submit"
            disabled={!password}
            className="rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-700 disabled:bg-violet-300 dark:disabled:bg-violet-900"
          >
            Abrir PDF
          </button>
        </div>
      </form>
    </Modal>
  )
}

function CsvSummary({
  csv,
  imported,
  existing,
  saldo,
  setSaldo,
  empty,
  onDone,
}: {
  csv: { name: string; drafts: Draft[]; errors: { line: number; message: string }[]; looksLikeExport: boolean }
  imported: Set<string>
  existing: Data['movements']
  saldo: number
  setSaldo: (n: number) => void
  empty: boolean
  onDone: () => void
}) {
  const [busy, setBusy] = useState(false)
  const fresh = csv.drafts.filter((d) => !isDuplicate(d, existing, imported))
  const dup = csv.drafts.length - fresh.length
  const sinCat = fresh.filter((d) => (d.type === 'gasto' || d.type === 'ingreso') && !d.categoryId).length
  const dates = fresh.map((d) => d.date).sort()
  return (
    <Card title={`CSV: ${csv.name}`}>
      {!csv.looksLikeExport && (
        <p role="alert" className="mb-3 rounded-xl bg-amber-100 p-3 text-sm text-amber-900 dark:bg-amber-900/40 dark:text-amber-100">
          Este archivo no parece una exportación de Plata Clara (le faltan las columnas Tipo o Clave). Revisa que no sean movimientos que ya cargaste: la app solo puede detectar
          repetidos por fecha, valor y descripción.
        </p>
      )}
      <ul className="space-y-1 text-sm">
        <li>
          <strong>{fresh.length}</strong> movimientos listos para importar
          {dates.length > 0 && ` (${fmtDate(dates[0])} a ${fmtDate(dates[dates.length - 1])})`}
        </li>
        {dup > 0 && <li>{dup} ya estaban en la app (no se duplican)</li>}
        {sinCat > 0 && <li>{sinCat} quedan sin categoría: los puedes clasificar después en Movimientos</li>}
        {csv.errors.length > 0 && (
          <li className="text-red-600 dark:text-red-400">
            {csv.errors.length} filas con error (no se importan). Ej: línea {csv.errors[0].line}: {csv.errors[0].message}
          </li>
        )}
      </ul>
      {empty && (
        <label className="mt-3 block text-sm">
          Saldo que tenías antes del primer movimiento
          <MoneyInput label="Saldo inicial" value={saldo} onChange={setSaldo} />
          <span className="text-xs text-slate-500">Está en tu primer extracto como "saldo anterior". Sirve para que el saldo de la app cuadre con Nequi.</span>
        </label>
      )}
      <Button
        className="mt-3 w-full py-3"
        disabled={!fresh.length || busy}
        onClick={async () => {
          setBusy(true)
          try {
            const n = await importMovements(fresh)
            if (empty && saldo) await setSetting('saldoInicial', saldo)
            toast(`Importé ${n} movimientos`)
            onDone()
          } catch (e) {
            toast(`Error al importar: ${(e as Error).message}`, 'warn')
          } finally {
            setBusy(false)
          }
        }}
      >
        {busy ? 'Importando…' : `Importar ${fresh.length} movimientos`}
      </Button>
    </Card>
  )
}
