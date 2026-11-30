// Sistema de progreso: XP, niveles, rachas, plata salvada, puntaje e insignias.
// Todo se DERIVA de los datos con funciones puras: si se borra un movimiento, el XP se recalcula.
// No hay ninguna mecánica de azar (decisión de diseño por el historial de compras impulsivas).
import type { Bucket, BucketTx, Category, Challenge, Checkin, Debt, DebtTx, Movement, Project, Review, SavedPurchase } from './types'
import { bucketBalance, cushionDays, historicAverages, inMonth, semaforo, spentByCategory, WATCHED, weeklyLimit } from './budget'
import { addDays, monthKey, parseISO, toISO, weekStart } from './money'

export const SAVINGS = ['colchon', 'emergencia', 'metas']

export const XP = {
  registroMismoDia: 5,
  registroTopeDia: 50,
  reparto: 30,
  revision: 40,
  pausaCancelada: 25,
  semanaVerde: 100,
  diaSinViajesExtra: 10,
  ahorroPor10k: 1,
  ahorroTope: 200,
  deuda: 30,
  cotizacion: 10,
  cobroProyecto: 40,
} as const

export interface Snapshot {
  today: string
  movements: Movement[]
  bucketTxs: BucketTx[]
  buckets: Bucket[]
  categories: Category[]
  debts: Debt[]
  debtTxs: DebtTx[]
  savedPurchases: SavedPurchase[]
  checkins: Checkin[]
  reviews: Review[]
  challenges: Challenge[]
  projects: Project[]
  salarioFijo: number
  maxViajesDia: number
}

export interface XpEvent {
  date: string
  xp: number
  label: string
}

const manual = (m: Movement) => !m.importKeys?.length

/** Días en que el usuario usó la app: movimientos registrados a mano o "hoy no gasté". */
export function activeDays(s: Pick<Snapshot, 'movements' | 'checkins'>): Set<string> {
  const set = new Set<string>()
  // Solo cuenta lo registrado a tiempo (hasta 2 días después): cargar el pasado de golpe no da XP ni rachas
  for (const m of s.movements) if (manual(m) && toISO(new Date(m.createdAt)) <= addDays(m.date, 2)) set.add(m.date)
  for (const c of s.checkins) set.add(c.date)
  return set
}

function tripsByDay(movs: Movement[]) {
  const map = new Map<string, number>()
  for (const m of movs) if (m.type === 'gasto' && m.categoryId === 'transporte') map.set(m.date, (map.get(m.date) ?? 0) + 1)
  return map
}

/** Semanas ya terminadas, con actividad, en las que todas las categorías flexibles con límite quedaron en verde. */
export function greenWeeks(s: Snapshot): string[] {
  const flex = s.categories.filter((c) => c.group === 'gasto' && c.account === 'personal' && c.kind === 'flexible' && c.monthlyLimit)
  if (flex.length === 0) return []
  const current = weekStart(s.today)
  const weeks = new Set([...activeDays(s)].map(weekStart))
  const out: string[] = []
  for (const w of [...weeks].sort()) {
    if (w >= current) continue
    const spent = spentByCategory(s.movements.filter((m) => weekStart(m.date) === w))
    if (flex.every((c) => semaforo(spent.get(c.id) ?? 0, weeklyLimit(c.monthlyLimit)) === 'verde')) out.push(w)
  }
  return out
}

export function xpEvents(s: Snapshot): XpEvent[] {
  const ev: XpEvent[] = []
  // 1. Registrar el mismo día (con tope diario)
  const perDay = new Map<string, number>()
  for (const m of s.movements) {
    if (!manual(m) || toISO(new Date(m.createdAt)) !== m.date) continue
    perDay.set(m.date, (perDay.get(m.date) ?? 0) + XP.registroMismoDia)
  }
  for (const [date, xp] of perDay) ev.push({ date, xp: Math.min(xp, XP.registroTopeDia), label: 'Registraste tus gastos el mismo día' })
  // 2. Repartir un ingreso en bolsillos
  const repartos = new Map<string, string>()
  for (const t of s.bucketTxs) if (t.note === 'Reparto de ingreso' && t.movementId) repartos.set(t.movementId, t.date)
  for (const date of repartos.values()) ev.push({ date, xp: XP.reparto, label: 'Repartiste un ingreso en tus bolsillos' })
  // 3. Revisión del domingo
  for (const r of s.reviews) ev.push({ date: toISO(new Date(r.doneAt)), xp: XP.revision, label: 'Hiciste la revisión del domingo' })
  // 4. Compras canceladas en pausa
  for (const p of s.savedPurchases) ev.push({ date: p.date, xp: XP.pausaCancelada, label: 'Cancelaste una compra en pausa' })
  // 5. Semanas en verde
  for (const w of greenWeeks(s)) ev.push({ date: addDays(w, 6), xp: XP.semanaVerde, label: 'Semana completa en verde' })
  // 6. Días sin viajes extra (solo días con actividad, para no regalar XP)
  const trips = tripsByDay(s.movements)
  for (const d of activeDays(s)) {
    if (d > s.today) continue
    if ((trips.get(d) ?? 0) <= s.maxViajesDia) ev.push({ date: d, xp: XP.diaSinViajesExtra, label: 'Día sin viajes extra' })
  }
  // 7. Aportes al ahorro
  for (const t of s.bucketTxs) {
    if (t.amount <= 0 || !SAVINGS.includes(t.bucketId)) continue
    const xp = Math.min(XP.ahorroTope, Math.floor(t.amount / 10_000) * XP.ahorroPor10k)
    if (xp > 0) ev.push({ date: t.date, xp, label: 'Aportaste a tu ahorro' })
  }
  // 8. Deudas: pagar cuotas o cobrar préstamos
  for (const t of s.debtTxs) ev.push({ date: t.date, xp: XP.deuda, label: 'Moviste una deuda hacia cero' })
  // 9. Negocio de páginas web
  for (const p of s.projects) {
    if (p.stageDates.cotizado) ev.push({ date: p.stageDates.cotizado, xp: XP.cotizacion, label: `Cotizaste: ${p.name}` })
    if (p.stageDates.cobrado) ev.push({ date: p.stageDates.cobrado, xp: XP.cobroProyecto, label: `Cobraste: ${p.name}` })
  }
  // 10. Retos ganados
  for (const c of s.challenges)
    if (c.status === 'ganado') ev.push({ date: c.closedAt ? toISO(new Date(c.closedAt)) : addDays(c.weekStart, 6), xp: c.xp, label: `Reto: ${c.title}` })
  return ev.sort((a, b) => b.date.localeCompare(a.date))
}

export const totalXp = (ev: XpEvent[]) => ev.reduce((s, e) => s + e.xp, 0)

export const LEVELS = [
  { level: 1, name: 'Arrancando', xp: 0, unlock: 'Retos semanales de gasto' },
  { level: 2, name: 'Ordenado', xp: 300, unlock: 'Un segundo reto activo por semana' },
  { level: 3, name: 'Constante', xp: 900, unlock: 'Retos de ingresos (cotizaciones)' },
  { level: 4, name: 'Ahorrador', xp: 2000, unlock: 'Vista de tendencia de 6 meses en Progreso' },
  { level: 5, name: 'Estratega', xp: 4000, unlock: 'Un tercer reto activo por semana' },
  { level: 6, name: 'Blindado', xp: 7500, unlock: 'Proyección: cuándo completas tu fondo de emergencia' },
  { level: 7, name: 'Libre', xp: 12500, unlock: 'El título más alto. Ya sabes manejar tu plata.' },
] as const

export function levelFor(xp: number) {
  let i = 0
  while (i + 1 < LEVELS.length && xp >= LEVELS[i + 1].xp) i++
  const cur = LEVELS[i]
  const next = LEVELS[i + 1] ?? null
  const progress = next ? (xp - cur.xp) / (next.xp - cur.xp) : 1
  return { ...cur, next, progress, toNext: next ? next.xp - xp : 0 }
}

export const maxActiveChallenges = (level: number) => (level >= 5 ? 3 : level >= 2 ? 2 : 1)

/** Racha diaria con 1 comodín por semana (lunes a domingo). Si hoy aún no hay actividad, no rompe la racha. */
export function dailyStreak(active: Set<string>, today: string): { current: number; best: number } {
  if (active.size === 0) return { current: 0, best: 0 }
  const first = [...active].sort()[0]
  // mejor racha: recorrido hacia adelante
  let best = 0
  let run = 0
  const used = new Set<string>()
  for (let d = first; d <= today; d = addDays(d, 1)) {
    if (active.has(d)) {
      run++
      best = Math.max(best, run)
    } else if (d === today) {
      // hoy todavía puede registrar
    } else if (run > 0 && !used.has(weekStart(d))) {
      used.add(weekStart(d))
    } else run = 0
  }
  // racha actual: hacia atrás desde hoy (o ayer)
  let current = 0
  const usedBack = new Set<string>()
  let d = active.has(today) ? today : addDays(today, -1)
  while (d >= first) {
    if (active.has(d)) current++
    else if (current > 0 && !usedBack.has(weekStart(d))) usedBack.add(weekStart(d))
    else break
    d = addDays(d, -1)
  }
  return { current, best: Math.max(best, current) }
}

/** Racha de semanas seguidas en las que se cumplió algo (lista de lunes). */
export function weeklyStreak(weeks: string[], today: string, includeCurrent = true): { current: number; best: number } {
  const set = new Set(weeks)
  let best = 0
  let run = 0
  for (const w of [...set].sort()) {
    run = set.has(addDays(w, -7)) ? run + 1 : 1
    best = Math.max(best, run)
  }
  let w = weekStart(today)
  if (!(includeCurrent && set.has(w))) w = addDays(w, -7)
  let current = 0
  while (set.has(w)) {
    current++
    w = addDays(w, -7)
  }
  return { current, best }
}

function daysInMonth(key: string) {
  const [y, m] = key.split('-').map(Number)
  return new Date(y, m, 0).getDate()
}

/** Plata salvada en un mes: lo que gastaste por debajo de tu promedio en las categorías vigiladas + compras canceladas. */
export function savedMoney(s: Pick<Snapshot, 'movements' | 'savedPurchases' | 'today'> & Partial<Pick<Snapshot, 'checkins'>>, key: string) {
  const hist = historicAverages(s.movements, key)
  const movsM = inMonth(s.movements, key)
  // Solo se compara contra los días que tienen datos: un mes sin registros no es "plata salvada"
  const dates = [...movsM.map((m) => m.date), ...(s.checkins ?? []).filter((c) => monthKey(c.date) === key).map((c) => c.date)].sort()
  const lastDay = dates.length ? parseISO(dates[dates.length - 1]).getDate() : 0
  const isCurrent = key === monthKey(s.today)
  const factor = dates.length === 0 ? 0 : isCurrent ? Math.max(lastDay, parseISO(s.today).getDate()) / daysInMonth(key) : 1
  const spent = spentByCategory(movsM)
  const byCategory = new Map<string, number>()
  for (const id of WATCHED) {
    const avg = hist.avg.get(id)
    if (!avg || factor === 0) continue
    byCategory.set(id, Math.max(0, Math.round(avg * factor - (spent.get(id) ?? 0))))
  }
  const cancelled = s.savedPurchases.filter((p) => monthKey(p.date) === key).reduce((a, p) => a + p.amount, 0)
  const total = [...byCategory.values()].reduce((a, v) => a + v, 0) + cancelled
  return { total, byCategory, cancelled, months: hist.months, noData: dates.length === 0 }
}

export interface ScorePart {
  key: string
  label: string
  score: number
  max: number
  tip: string
}

/** Puntaje 0–100. La vivienda no resta por su tamaño: se mide si se paga a tiempo. */
export function healthScore(s: Snapshot): { total: number; parts: ScorePart[]; best: ScorePart | null } {
  const mk = monthKey(s.today)
  const day = parseISO(s.today).getDate()
  const movsM = inMonth(s.movements, mk)
  const spent = spentByCategory(movsM)
  const lim = (id: string) => s.categories.find((c) => c.id === id)?.monthlyLimit ?? 0
  const vivienda = lim('arriendo') + lim('servicios') + lim('internet')
  const restante = Math.max(0, s.salarioFijo - vivienda)
  const parts: ScorePart[] = []

  const savings = bucketBalance('colchon', s.bucketTxs) + bucketBalance('emergencia', s.bucketTxs)
  const dias = cushionDays(savings, s.salarioFijo)
  parts.push({ key: 'colchon', label: 'Días de colchón', score: Math.min(1, dias / 30) * 25, max: 25, tip: `Aporta al colchón: hoy cubre ${dias} de 30 días.` })

  const ingresos = movsM.filter((m) => m.type === 'ingreso' && m.account === 'personal').reduce((a, m) => a + m.amount, 0)
  const ahorro = s.bucketTxs.filter((t) => t.amount > 0 && SAVINGS.includes(t.bucketId) && monthKey(t.date) === mk).reduce((a, t) => a + t.amount, 0)
  const tasa = ingresos ? ahorro / ingresos : 0
  parts.push({ key: 'ahorro', label: 'Tasa de ahorro', score: Math.min(1, tasa / 0.1) * 20, max: 20, tip: 'Separa al menos el 10 % de lo que te entra este mes.' })

  const arr = lim('arriendo')
  const pagado = spent.get('arriendo') ?? 0
  const enBolsillo = bucketBalance('arriendo', s.bucketTxs)
  // Al día = ya pagaste el arriendo del mes, o tienes al menos una quincena de arriendo separada.
  const onTrack = arr > 0 && (pagado >= arr || pagado + enBolsillo >= arr / 2)
  parts.push({ key: 'vivienda', label: 'Vivienda al día', score: onTrack ? 15 : 0, max: 15, tip: 'Separa el arriendo apenas te paguen la quincena.' })

  const flex = s.categories.filter((c) => c.kind === 'flexible' && c.account === 'personal').reduce((a, c) => a + (spent.get(c.id) ?? 0), 0)
  const ref = restante * Math.min(1, day / daysInMonth(mk))
  const ratio = ref > 0 ? flex / ref : 0
  const flexScore = ref <= 0 ? 0 : ratio <= 0.35 ? 15 : ratio >= 0.7 ? 0 : ((0.7 - ratio) / 0.35) * 15
  parts.push({ key: 'flexible', label: 'Gasto flexible controlado', score: flexScore, max: 15, tip: 'Baja salidas, juegos y domicilios esta semana.' })

  const open = s.debts.filter((d) => d.direction === 'debo' && !d.closed && d.installment)
  const okDebts = open.filter((d) => s.debtTxs.filter((t) => t.debtId === d.id && monthKey(t.date) === mk).reduce((a, t) => a + t.amount, 0) >= (d.installment ?? 0))
  parts.push({ key: 'deudas', label: 'Deudas al día', score: open.length ? (okDebts.length / open.length) * 10 : 10, max: 10, tip: 'Paga la cuota de este mes de tus deudas.' })

  const act = activeDays(s)
  let n = 0
  for (let i = 0; i < 14; i++) if (act.has(addDays(s.today, -i))) n++
  parts.push({ key: 'constancia', label: 'Constancia en el registro', score: (n / 14) * 15, max: 15, tip: 'Registra todos los días, aunque sea "hoy no gasté".' })

  for (const p of parts) p.score = Math.round(p.score)
  const total = parts.reduce((a, p) => a + p.score, 0)
  const best = [...parts].sort((a, b) => b.max - b.score - (a.max - a.score))[0]
  return { total, parts, best: best && best.max - best.score > 0 ? best : null }
}

export interface Badge {
  id: string
  emoji: string
  name: string
  how: string
  done: boolean
  progress: string
}

export function badges(s: Snapshot): Badge[] {
  const act = activeDays(s)
  const streak = dailyStreak(act, s.today)
  const savings = bucketBalance('colchon', s.bucketTxs) + bucketBalance('emergencia', s.bucketTxs)
  const dias = cushionDays(savings, s.salarioFijo)
  const green = greenWeeks(s).length
  const cobros = s.debtTxs.filter((t) => s.debts.find((d) => d.id === t.debtId)?.direction === 'me_deben').length
  const clientes = s.projects.filter((p) => p.stageDates.cobrado).length
  const won = s.challenges.filter((c) => c.status === 'ganado').length
  const reviewStreak = weeklyStreak(s.reviews.map((r) => r.weekStart), s.today)

  const months = [...new Set(s.movements.map((m) => monthKey(m.date)))].sort()
  let ahorro10 = false
  let transporteBajo = false
  for (const mk of months) {
    const movsM = inMonth(s.movements, mk)
    const ing = movsM.filter((m) => m.type === 'ingreso' && m.account === 'personal').reduce((a, m) => a + m.amount, 0)
    const ah = s.bucketTxs.filter((t) => t.amount > 0 && SAVINGS.includes(t.bucketId) && monthKey(t.date) === mk).reduce((a, t) => a + t.amount, 0)
    if (ing > 0 && ah / ing >= 0.1) ahorro10 = true
    if (mk < monthKey(s.today)) {
      const avg = historicAverages(s.movements, mk).avg.get('transporte')
      const t = spentByCategory(movsM).get('transporte') ?? 0
      if (avg && t <= avg * 0.6) transporteBajo = true
    }
  }
  const b = (id: string, emoji: string, name: string, how: string, done: boolean, progress: string): Badge => ({ id, emoji, name, how, done, progress })
  return [
    b('primeros', '👣', 'Primeros pasos', 'Registra tu primer movimiento', s.movements.some(manual), ''),
    b('racha7', '🔥', 'Una semana sin fallar', 'Racha de registro de 7 días', streak.best >= 7, `${Math.min(streak.best, 7)}/7 días`),
    b('racha30', '🌋', 'Un mes de disciplina', 'Racha de registro de 30 días', streak.best >= 30, `${Math.min(streak.best, 30)}/30 días`),
    b('colchon7', '🛟', 'Primer salvavidas', 'Colchón que cubra 7 días', dias >= 7, `${Math.min(dias, 7)}/7 días`),
    b('colchon30', '🏰', 'Blindado contra retrasos', 'Colchón que cubra 30 días', dias >= 30, `${Math.min(dias, 30)}/30 días`),
    b('verde', '🟢', 'Semana en verde', 'Una semana con todo lo flexible en verde', green >= 1, `${green} semanas`),
    b('freno', '✋', 'Freno de mano', 'Cancela 3 compras en pausa', s.savedPurchases.length >= 3, `${Math.min(s.savedPurchases.length, 3)}/3`),
    b('cobrador', '🤝', 'Cobrador', 'Recupera plata que te debían', cobros >= 1, ''),
    b('cliente', '🌐', 'Primer cliente', 'Cobra un proyecto de página web', clientes >= 1, ''),
    b('ahorro10', '💰', 'Ahorrador del 10 %', 'Un mes ahorrando el 10 % o más', ahorro10, ''),
    b('transporte', '🚶', 'Pies en la tierra', 'Un mes con transporte al 60 % de tu promedio', transporteBajo, ''),
    b('retador', '🎯', 'Retador', 'Gana 5 retos', won >= 5, `${Math.min(won, 5)}/5`),
    b('revision', '🗓️', 'Domingo sagrado', '4 revisiones seguidas', reviewStreak.best >= 4, `${Math.min(reviewStreak.best, 4)}/4`),
  ]
}
