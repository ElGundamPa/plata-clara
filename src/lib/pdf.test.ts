import { beforeEach, describe, expect, it, vi } from 'vitest'

// pdf.js simulado: un PDF cuya contraseña es "123".
const state = vi.hoisted(() => ({ destroyed: 0, received: [] as { data: Uint8Array; password?: string }[] }))

vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: 'worker.js' }))
vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: { workerSrc: '' },
  getDocument({ data, password }: { data: Uint8Array; password?: string }) {
    state.received.push({ data, password })
    // pdf.js transfiere el buffer al worker y lo deja inutilizable
    structuredClone(data.buffer, { transfer: [data.buffer] })
    const fail = (code: number) => Object.assign(new Error('pw'), { name: 'PasswordException', code })
    const promise =
      password === undefined
        ? Promise.reject(fail(1))
        : password !== '123'
          ? Promise.reject(fail(2))
          : Promise.resolve({
              numPages: 1,
              getPage: async () => ({ getTextContent: async () => ({ items: [{ str: 'hola', hasEOL: false }] }) }),
            })
    return {
      promise,
      destroy: async () => {
        state.destroyed++
      },
    }
  },
}))

import { mapPdfError, pdfToText, PdfPasswordError } from './pdf'

describe('PDF con contraseña', () => {
  beforeEach(() => {
    state.destroyed = 0
    state.received = []
  })

  it('convierte la PasswordException de pdf.js en PdfPasswordError', () => {
    const need = mapPdfError(Object.assign(new Error('x'), { name: 'PasswordException', code: 1 }))
    const bad = mapPdfError(Object.assign(new Error('x'), { name: 'PasswordException', code: 2 }))
    expect(need).toBeInstanceOf(PdfPasswordError)
    expect((need as PdfPasswordError).reason).toBe('need')
    expect((bad as PdfPasswordError).reason).toBe('incorrect')
    const other = new Error('InvalidPDFException')
    expect(mapPdfError(other)).toBe(other)
    expect(mapPdfError(null)).toBe(null)
  })

  it('pide contraseña, rechaza la incorrecta y abre con la correcta reusando el mismo buffer', async () => {
    const buf = new Uint8Array([1, 2, 3]).buffer
    await expect(pdfToText(buf)).rejects.toMatchObject({ name: 'PdfPasswordError', reason: 'need' })
    await expect(pdfToText(buf, 'mal')).rejects.toMatchObject({ reason: 'incorrect' })
    expect(await pdfToText(buf, '123')).toBe('hola \n')
    // el buffer original sigue intacto tras tres intentos
    expect(buf.byteLength).toBe(3)
    expect(state.received.map((r) => r.password)).toEqual([undefined, 'mal', '123'])
    // la tarea de carga se destruye siempre, también cuando falla
    expect(state.destroyed).toBe(3)
  })
})
