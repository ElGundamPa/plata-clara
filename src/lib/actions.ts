// Operaciones que escriben en la base de datos. Mantienen bolsillos y deudas en sincronía.
import { db, uid } from './db'
import type { Allocation } from './budget'
import { bucketBalance } from './budget'
import type { Movement } from './types'
import { todayISO } from './money'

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
