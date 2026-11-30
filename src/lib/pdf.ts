// Extrae el texto de un PDF en el navegador, en el orden del documento.
// Se carga bajo demanda para que la app abra rápido.
import type { TextItem } from 'pdfjs-dist/types/src/display/api'

export async function pdfToText(data: ArrayBuffer): Promise<string> {
  const pdfjs = await import('pdfjs-dist')
  const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  const task = pdfjs.getDocument({ data: new Uint8Array(data) })
  try {
    return await textFromDoc(await task.promise)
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
