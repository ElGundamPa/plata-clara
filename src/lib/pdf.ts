// Extrae el texto de un PDF en el navegador, en el orden del documento.
// Se carga bajo demanda para que la app abra rápido.
// Los PDF con contraseña (como los extractos de Nequi) se abren aquí mismo:
// la contraseña solo se entrega a pdf.js y nunca se guarda.
import type { TextItem } from 'pdfjs-dist/types/src/display/api'

/** El PDF pide contraseña ('need') o la contraseña dada no sirve ('incorrect'). */
export class PdfPasswordError extends Error {
  readonly reason: 'need' | 'incorrect'
  constructor(reason: 'need' | 'incorrect') {
    super(reason === 'need' ? 'El PDF tiene contraseña' : 'La contraseña del PDF no es correcta')
    this.name = 'PdfPasswordError'
    this.reason = reason
  }
}

// Códigos de PasswordResponses en pdf.js
const NEED_PASSWORD = 1
const INCORRECT_PASSWORD = 2

/** Convierte la PasswordException de pdf.js en PdfPasswordError; cualquier otro error se devuelve igual. */
export function mapPdfError(e: unknown): unknown {
  if (e && typeof e === 'object' && (e as { name?: unknown }).name === 'PasswordException') {
    const code = (e as { code?: unknown }).code
    if (code === INCORRECT_PASSWORD) return new PdfPasswordError('incorrect')
    if (code === NEED_PASSWORD) return new PdfPasswordError('need')
  }
  return e
}

export async function pdfToText(data: ArrayBuffer, password?: string): Promise<string> {
  const pdfjs = await import('pdfjs-dist')
  const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  // pdf.js transfiere (y deja inutilizable) el buffer: copiamos para poder reintentar con otra contraseña.
  const task = pdfjs.getDocument({ data: new Uint8Array(data.slice(0)), password })
  try {
    return await textFromDoc(await task.promise)
  } catch (e) {
    throw mapPdfError(e)
  } finally {
    await task.destroy()
  }
}

interface DocLike {
  numPages: number
  getPage(n: number): Promise<{ getTextContent(): Promise<{ items: unknown[] }> }>
}

export async function textFromDoc(doc: DocLike): Promise<string> {
  let text = ''
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i)
    const content = await page.getTextContent()
    for (const it of content.items as TextItem[]) {
      if (typeof it.str !== 'string') continue
      text += it.str + (it.hasEOL ? '\n' : ' ')
    }
    text += '\n'
  }
  return text
}
