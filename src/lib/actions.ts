// Operaciones que escriben en la base de datos. Mantienen bolsillos y deudas en sincronía.
import { db, uid } from './db'
import type { Allocation } from './budget'
import { bucketBalance } from './budget'
import type { Bucket, Challenge, Movement, Pending, Project, Stage, Wish } from './types'
import { addDays, todayISO, weekStart } from './money'
import type { Snapshot } from './rewards'
import { adapt, evaluate, rewardFor, type Difficulty } from './challenges'

export type Draft = Omit<Movement, 'id' | 'createdAt'>

/** Guarda un movimiento y aplica sus efectos en bolsillos y deudas. */
export async function saveMovement(draft: Draft, existingId?: string): Promise<string> {
  return db.transaction('rw', db.movements, db.bucketTxs, db.debtTxs, db.categories, async () => {
    if (existingId) await removeEffects(existingId)
    const id = existingId ?? uid()
    const old = existingId ? await db.movements.get(existingId) : undefined
    const m: Movement = { ...draft, id, createdAt: old?.createdAt ?? Date.now() }
    await db.movements.put(m)

    // Gasto de una categoría que se paga desde un bolsillo (arriendo, servicios, internet)
    if (m.type === 'gasto' && m.categoryId) {
      const cat = await db.categories.get(m.categoryId)
      if (cat?.bucketId) {
        const txs = await db.bucketTxs.where('bucketId').equals(cat.bucketId).toArray()
        const take = Math.min(m.amount, Math.max(0, bucketBalance(cat.bucketId, txs)))
        if (take > 0)
          await db.bucketTxs.add({ id: uid(), bucketId: cat.bucketId, date: m.date, amount: -take, note: `Pago: ${cat.name}`, movementId: id })
      }
    }
    // Ahorro: separa plata en un bolsillo
    if (m.type === 'ahorro' && m.bucketId) {
      await db.bucketTxs.add({ id: uid(), bucketId: m.bucketId, date: m.date, amount: m.amount, note: m.note || 'Ahorro', movementId: id })
    }
    // Pago o cobro de una deuda registrada
    if (m.debtId && (m.type === 'pago_deuda' || m.type === 'cobro_prestamo')) {
      await db.debtTxs.add({ id: uid(), debtId: m.debtId, date: m.date, amount: m.amount, movementId: id })
    }
    return id
  })
}

async function removeEffects(movementId: string) {
  await db.bucketTxs.where('movementId').equals(movementId).delete()
  await db.debtTxs.where('movementId').equals(movementId).delete()
}

export async function deleteMovement(id: string) {
  await db.transaction('rw', db.movements, db.bucketTxs, db.debtTxs, async () => {
    await removeEffects(id)
    await db.movements.delete(id)
  })
}

/** Aplica el reparto de una quincena (o de un ingreso variable) en los bolsillos. */
export async function applyAllocations(allocations: Allocation[], movementId: string, date = todayISO()) {
  await db.bucketTxs.bulkAdd(
    allocations
      .filter((a) => a.amount > 0)
      .map((a) => ({ id: uid(), bucketId: a.bucketId, date, amount: a.amount, note: 'Reparto de ingreso', movementId })),
  )
}

export async function moveBetweenBuckets(fromId: string | null, toId: string | null, amount: number, note: string) {
  const date = todayISO()
  const rows = []
  if (fromId) rows.push({ id: uid(), bucketId: fromId, date, amount: -amount, note })
  if (toId) rows.push({ id: uid(), bucketId: toId, date, amount, note })
  await db.bucketTxs.bulkAdd(rows)
}

/**
 * Importa movimientos de un extracto. No toca bolsillos ni deudas: son movimientos
 * que ya pasaron y su plata ya no está en los bolsillos.
 */
export async function importMovements(drafts: Draft[]): Promise<number> {
  const now = Date.now()
  const rows: Movement[] = drafts.map((d, i) => ({ ...d, id: uid(), createdAt: now + i }))
  await db.movements.bulkAdd(rows)
  return rows.length
}

export async function addPending(draft: Draft) {
  await db.pending.add({ id: uid(), createdAt: Date.now(), draft })
}

// ---------- Progreso, retos y premios ----------

/** "Ya no lo quiero": la compra en pausa se convierte en plata salvada. */
export async function cancelPending(p: Pending) {
  await db.transaction('rw', db.pending, db.savedPurchases, async () => {
    await db.savedPurchases.add({ id: uid(), date: todayISO(), amount: p.draft.amount, categoryId: p.draft.categoryId, note: p.draft.note })
    await db.pending.delete(p.id)
  })
}

/** Pasa una compra en pausa a la lista de deseos (para comprarla con plata de premios). */
export async function pendingToWish(p: Pending) {
  await db.transaction('rw', db.pending, db.wishes, async () => {
    await db.wishes.add({ id: uid(), name: p.draft.note || 'Compra pausada', price: p.draft.amount, categoryId: p.draft.categoryId, createdAt: Date.now() })
    await db.pending.delete(p.id)
  })
}

export async function checkinToday() {
  await db.checkins.put({ date: todayISO() })
}

export async function completeReview(weekStartISO: string, goal: string) {
  await db.reviews.put({ weekStart: weekStartISO, doneAt: Date.now(), goal })
}

export async function acceptChallenge(c: Omit<Challenge, 'id'>) {
  await db.challenges.add({ ...c, id: uid(), status: 'activo' })
}

/**
 * Cierra los retos que ya se ganaron o perdieron, libera los premios y ajusta la dificultad.
 * Descarta las propuestas de semanas pasadas. Es idempotente.
 */
export async function settleChallenges(s: Snapshot, premioPct: number, diff: Difficulty): Promise<Challenge[]> {
  const won: Challenge[] = []
  const current = weekStart(s.today)
  let nextDiff = diff
  await db.transaction('rw', db.challenges, db.bucketTxs, db.settings, async () => {
    for (const c of await db.challenges.toArray()) {
      if (c.status === 'propuesto' && c.weekStart < current) {
        await db.challenges.update(c.id, { status: 'descartado' })
        continue
      }
      if (c.status !== 'activo') continue
      const ev = evaluate(c, s)
      if (ev.done) {
        const reward = rewardFor(c, ev, s, premioPct)
        await db.challenges.update(c.id, { status: 'ganado', reward, closedAt: Date.now() })
        if (reward > 0) await db.bucketTxs.add({ id: uid(), bucketId: 'premios', date: s.today, amount: reward, note: `Premio: ${c.title}` })
        nextDiff = adapt(nextDiff, c.templateId, true)
        won.push({ ...c, reward, status: 'ganado' })
      } else if (ev.failed && s.today > addDays(c.weekStart, 6)) {
        await db.challenges.update(c.id, { status: 'perdido', closedAt: Date.now() })
        nextDiff = adapt(nextDiff, c.templateId, false)
      }
    }
    if (nextDiff !== diff) await db.settings.put({ key: 'dificultad', value: nextDiff })
  })
  return won
}

export async function buyWish(w: Wish) {
  await db.transaction('rw', db.wishes, db.movements, db.bucketTxs, db.debtTxs, db.categories, async () => {
    const id = await saveMovement({
      date: todayISO(),
      amount: w.price,
      type: 'gasto',
      account: 'personal',
      categoryId: w.categoryId ?? 'otros',
      method: 'Nequi',
      note: `Premio: ${w.name}`,
    })
    await db.bucketTxs.add({ id: uid(), bucketId: 'premios', date: todayISO(), amount: -w.price, note: `Compra sin culpa: ${w.name}`, movementId: id })
    await db.wishes.update(w.id, { boughtAt: Date.now() })
  })
}

// ---------- Candado de bolsillos ----------

export function isLocked(b: Bucket, balance: number, today = todayISO()): boolean {
  if (b.lockUntil && today < b.lockUntil) return true
  if (b.lockUntilGoal && b.goal && balance < b.goal) return true
  return false
}

export const UNLOCK_WAIT_MS = 24 * 3_600_000

/** Se puede sacar plata de un bolsillo con candado solo 24 h después de pedirlo con un motivo. */
export function canWithdraw(b: Bucket, balance: number, now = Date.now()): boolean {
  if (!isLocked(b, balance)) return true
  return !!b.unlockRequest && now - b.unlockRequest.at >= UNLOCK_WAIT_MS
}

// ---------- Crecer ingresos ----------

/** Avanza un proyecto de página web. El anticipo y el cobro crean el ingreso del negocio. */
export async function advanceProject(p: Project, to: Stage, advanceAmount = 0) {
  const date = todayISO()
  await db.transaction('rw', db.projects, db.movements, db.bucketTxs, db.debtTxs, db.categories, async () => {
    const patch: Partial<Project> = { stage: to, stageDates: { ...p.stageDates, [to]: date } }
    // Si salta etapas, se marcan las anteriores con la misma fecha (para estadísticas)
    for (const st of ['cotizado', 'anticipo', 'entregado'] as Stage[]) {
      if (to === 'cobrado' && !p.stageDates[st] && st !== 'anticipo') patch.stageDates![st] = date
    }
    if (to === 'anticipo' && advanceAmount > 0) {
      patch.advance = advanceAmount
      await saveMovement({ date, amount: advanceAmount, type: 'ingreso', account: 'negocio', categoryId: 'ing_web', method: 'Nequi', note: `Anticipo: ${p.name} (${p.client})` })
    }
    if (to === 'cobrado') {
      const rest = p.value - (patch.advance ?? p.advance)
      if (rest > 0)
        await saveMovement({ date, amount: rest, type: 'ingreso', account: 'negocio', categoryId: 'ing_web', method: 'Nequi', note: `Cobro: ${p.name} (${p.client})` })
    }
    await db.projects.update(p.id, patch)
  })
}

/** Cambia la categoría de varios movimientos. Los registrados a mano pasan por saveMovement (bolsillos). */
export async function recategorize(ids: string[], categoryId: string | null) {
  const cat = categoryId ? await db.categories.get(categoryId) : undefined
  for (const id of ids) {
    const m = await db.movements.get(id)
    if (!m) continue
    const patch = { categoryId, account: cat?.account ?? m.account }
    if (m.importKeys?.length) await db.movements.update(id, patch)
    else {
      const { id: _id, createdAt: _c, ...draft } = { ...m, ...patch }
      await saveMovement(draft, id)
    }
  }
}
