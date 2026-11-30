import { renderPreview, saveBlob } from './exporter.js'
import { loadPdfjs } from './pdfjs.js'

const pdfUrl = (bytes) => URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))

// Full preview in a new tab (the browser's own PDF viewer: zoom, print, save).
export async function openPdfTab(bill, logo) {
  const w = window.open('', '_blank') // opened on the click itself so pop-up blockers allow it
  try {
    const { bytes } = await renderPreview(bill, logo)
    const url = pdfUrl(bytes)
    if (w) w.location.href = url; else window.location.href = url
    setTimeout(() => URL.revokeObjectURL(url), 60000)
  } catch (e) { w?.close(); throw e }
}

// Opens the print dialog for the generated PDF.
export async function printPdf(bill, logo) {
  const { bytes } = await renderPreview(bill, logo)
  printBytes(bytes)
}

// Every bill in one PDF (one page each) and the print dialog for it.
export async function printAllPdfs(records, logo, onProgress) {
  const { PDFDocument } = await import('pdf-lib')
  const out = await PDFDocument.create()
  for (let i = 0; i < records.length; i++) {
    const { bytes } = await renderPreview(records[i].bill, logo)
    const src = await PDFDocument.load(bytes)
    ;(await out.copyPages(src, src.getPageIndices())).forEach((pg) => out.addPage(pg))
    onProgress?.(i + 1, records.length)
  }
  printBytes(await out.save())
}

function printBytes(bytes) {
  const url = pdfUrl(bytes)
  const f = document.createElement('iframe')
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
  f.src = url
  f.onload = () => {
    try { f.contentWindow.focus(); f.contentWindow.print() } catch { window.open(url, '_blank') }
    setTimeout(() => { f.remove(); URL.revokeObjectURL(url) }, 60000)
  }
  document.body.appendChild(f)
}

// The same A4 page as a PNG image.
export async function downloadPng(bill, base, logo) {
  const { bytes } = await renderPreview(bill, logo)
  const pdfjs = await loadPdfjs()
  const task = pdfjs.getDocument({ data: bytes.slice() })
  try {
    const pdf = await task.promise
    const page = await pdf.getPage(1)
    const viewport = page.getViewport({ scale: 3 })
    const c = document.createElement('canvas')
    c.width = Math.round(viewport.width); c.height = Math.round(viewport.height)
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
    await page.render({ canvasContext: g, viewport }).promise
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'))
    saveBlob(new Uint8Array(await blob.arrayBuffer()), `${base}.png`, 'image/png')
  } finally { try { task.destroy() } catch { /* done */ } }
}
