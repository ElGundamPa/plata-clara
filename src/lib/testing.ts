// Ayuda para pruebas: arma el Snapshot leyendo la base de datos.
import { db } from './db'
import type { Snapshot } from './rewards'

export async function snapshotFromDb(today: string): Promise<Snapshot> {
  const setting = async (k: string, d: number) => Number((await db.settings.get(k))?.value ?? d)
  return {
    today,
    movements: await db.movements.toArray(),
    bucketTxs: await db.bucketTxs.toArray(),
    buckets: await db.buckets.toArray(),
    categories: await db.categories.toArray(),
    debts: await db.debts.toArray(),
    debtTxs: await db.debtTxs.toArray(),
    savedPurchases: await db.savedPurchases.toArray(),
    checkins: await db.checkins.toArray(),
    reviews: await db.reviews.toArray(),
    challenges: await db.challenges.toArray(),
    projects: await db.projects.toArray(),
    salarioFijo: await setting('salarioFijo', 0),
    maxViajesDia: await setting('maxViajesDia', 2),
  }
}
