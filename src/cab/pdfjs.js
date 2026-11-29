import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

let pdfjsP
export const loadPdfjs = () => (pdfjsP ??= import('pdfjs-dist').then((m) => { m.GlobalWorkerOptions.workerSrc = workerSrc; return m }))
