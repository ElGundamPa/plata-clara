import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { applySetup, db, seedIfEmpty } from './db'
import { applyAllocations, deleteMovement, saveMovement, type Draft } from './actions'
import { bucketBalance, splitQuincena } from './budget'
import { decryptJSON, dumpAll, encryptJSON, restoreAll, toCSV, wipeAll } from './backup'
import { checkPin, hashPin } from './pin'

const draft = (p: Partial<Draft>): Draft => ({
  date: '2026-12-01',
  amount: 0,
  type: 'gasto',
  account: 'personal',
  categoryId: null,
  method: 'Nequi',
  note: '',
  ...p,
})

beforeEach(async () => {
  await wipeAll()
  await seedIfEmpty()
  await applySetup({ salario: 3_000_000, arriendo: 1_500_000, servicios: 250_000, internet: 100_000, saldo: 0 })
})

describe('bolsillos', () => {
  it('la quincena llena el bolsillo de arriendo y el pago lo descuenta', async () => {
    const id = await saveMovement(draft({ type: 'ingreso', categoryId: 'ing_salario', amount: 1_500_000 }))
    await applyAllocations(splitQuincena(1_500_000, await db.buckets.toArray()).allocations, id)
    expect(bucketBalance('arriendo', await db.bucketTxs.toArray())).toBe(750_000)

    const pay = await saveMovement(draft({ categoryId: 'arriendo', amount: 600_000 }))
    expect(bucketBalance('arriendo', await db.bucketTxs.toArray())).toBe(150_000)

    await deleteMovement(pay)
    expect(bucketBalance('arriendo', await db.bucketTxs.toArray())).toBe(750_000)
  })
  it('el ahorro va al bolsillo elegido', async () => {
    await saveMovement(draft({ type: 'ahorro', amount: 200_000, bucketId: 'colchon' }))
    expect(bucketBalance('colchon', await db.bucketTxs.toArray())).toBe(200_000)
  })
})

describe('deudas', () => {
  it('los pagos se descuentan de la deuda y editar no los duplica', async () => {
    await db.debts.add({ id: 'cel', direction: 'debo', person: 'Amigo', total: 900_000, installment: 150_000, note: 'celular', createdAt: 0, closed: false })
    const id = await saveMovement(draft({ type: 'pago_deuda', amount: 150_000, debtId: 'cel' }))
    await saveMovement(draft({ type: 'pago_deuda', amount: 200_000, debtId: 'cel' }), id)
    const txs = await db.debtTxs.where('debtId').equals('cel').toArray()
    expect(txs).toHaveLength(1)
    expect(txs[0].amount).toBe(200_000)
  })
})

describe('respaldo', () => {
  it('exporta cifrado, borra y restaura igual', async () => {
    await saveMovement(draft({ categoryId: 'transporte', amount: 15_000, note: 'Moto' }))
    const before = await dumpAll()
    const file = await encryptJSON(before, 'clave-segura')
    expect(file.data).not.toContain('Moto')
    await wipeAll()
    expect(await db.movements.count()).toBe(0)
    await restoreAll(await decryptJSON(file, 'clave-segura'))
    expect(await dumpAll()).toEqual(before)
  })
  it('rechaza una contraseña incorrecta', async () => {
    const file = await encryptJSON({ a: 1 }, 'correcta')
    await expect(decryptJSON(file, 'otra')).rejects.toThrow('Contraseña incorrecta')
  })
  it('el CSV tiene las columnas del Excel', async () => {
    await saveMovement(draft({ categoryId: 'transporte', amount: 15_000, note: 'Moto' }))
    const csv = toCSV(await db.movements.toArray(), await db.categories.toArray())
    expect(csv).toContain('Fecha,Descripción,Valor (COP),Tipo,Cuenta,Categoría,Medio de pago')
    expect(csv).toContain('01/12/2026,Moto,15000,Gasto,Personal,Transporte,Nequi')
  })
})

describe('PIN', () => {
  it('guarda un hash y valida', async () => {
    const rec = await hashPin('4821')
    expect(JSON.stringify(rec)).not.toContain('4821')
    expect(await checkPin('4821', rec)).toBe(true)
    expect(await checkPin('0000', rec)).toBe(false)
  })
})

describe('configuración inicial', () => {
  it('reparte la vivienda por quincena y fija las metas', async () => {
    expect((await db.buckets.get('arriendo'))?.perQuincena).toBe(750_000)
    expect((await db.buckets.get('servicios'))?.perQuincena).toBe(125_000)
    expect((await db.buckets.get('emergencia'))?.goal).toBe(9_000_000)
    expect((await db.categories.get('arriendo'))?.monthlyLimit).toBe(1_500_000)
    expect((await db.settings.get('configurado'))?.value).toBe(true)
  })
})

describe('v2: retos, premios, candado y embudo', () => {
  const base = async (today: string) => {
    const { snapshotFromDb } = await import('./testing')
    return snapshotFromDb(today)
  }
  it('al cerrar un reto ganado libera el premio a Premios y endurece el siguiente', async () => {
    const { settleChallenges, buyWish } = await import('./actions')
    const { bucketBalance } = await import('./budget')
    await db.bucketTxs.add({ id: 'c1', bucketId: 'colchon', date: '2026-12-01', amount: 1_000_000, note: '' })
    await db.challenges.add({
      id: 'r1', weekStart: '2026-12-07', templateId: 'transporte_max', kind: 'max_spend', categoryId: 'transporte',
      target: 240_000, baseline: 300_000, title: 'Transporte', status: 'activo', reward: 0, xp: 80,
    })
    await saveMovement(draft({ date: '2026-12-08', categoryId: 'transporte', amount: 100_000 }))
    const won = await settleChallenges(await base('2026-12-14'), 0.15, {})
    expect(won).toHaveLength(1)
    expect((await db.challenges.get('r1'))?.status).toBe('ganado')
    expect(bucketBalance('premios', await db.bucketTxs.toArray())).toBe(30_000)
    expect(((await db.settings.get('dificultad'))?.value as Record<string, { factor: number }>).transporte_max.factor).toBeCloseTo(0.9)
    // idempotente
    expect(await settleChallenges(await base('2026-12-15'), 0.15, {})).toHaveLength(0)
    // comprar un deseo descuenta del bolsillo de premios
    await db.wishes.add({ id: 'w', name: 'Juego', price: 20_000, categoryId: 'videojuegos', createdAt: 0 })
    await buyWish((await db.wishes.get('w'))!)
    expect(bucketBalance('premios', await db.bucketTxs.toArray())).toBe(10_000)
    expect((await db.movements.toArray()).some((m) => m.note === 'Premio: Juego' && m.categoryId === 'videojuegos')).toBe(true)
  })
  it('candado: no se puede sacar hasta 24 h después de pedirlo', async () => {
    const { canWithdraw } = await import('./actions')
    const b = { ...(await db.buckets.get('colchon'))!, lockUntil: '2099-01-01' }
    expect(canWithdraw(b, 0)).toBe(false)
    expect(canWithdraw({ ...b, unlockRequest: { at: Date.now() - 1000, reason: 'x' } }, 0)).toBe(false)
    expect(canWithdraw({ ...b, unlockRequest: { at: Date.now() - 25 * 3_600_000, reason: 'x' } }, 0)).toBe(true)
  })
  it('cobrar un proyecto registra el ingreso del negocio (anticipo + resto)', async () => {
    const { advanceProject } = await import('./actions')
    await db.projects.add({ id: 'p', client: 'Cliente', name: 'Landing', value: 1_500_000, advance: 0, hours: 0, stage: 'cotizado', stageDates: { cotizado: '2026-12-01' }, createdAt: 0 })
    await advanceProject((await db.projects.get('p'))!, 'anticipo', 500_000)
    await advanceProject((await db.projects.get('p'))!, 'entregado')
    await advanceProject((await db.projects.get('p'))!, 'cobrado')
    const web = (await db.movements.toArray()).filter((m) => m.categoryId === 'ing_web')
    expect(web.map((m) => m.amount).sort()).toEqual([1_000_000, 500_000].sort())
    expect(web.every((m) => m.account === 'negocio')).toBe(true)
    expect((await db.projects.get('p'))?.stage).toBe('cobrado')
  })
})
