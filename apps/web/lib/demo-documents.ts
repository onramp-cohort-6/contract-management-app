// Browser-only prototype storage. Never upload confidential documents to this demo.
const DATABASE = 'pactly-demo-documents-v1'
const STORE = 'pdfs'
export const MAX_PDF_BYTES = 20 * 1024 * 1024
export function validatePdf(file: File) {
  if (
    !file.name.toLowerCase().endsWith('.pdf') ||
    (file.type &&
      file.type !== 'application/pdf' &&
      file.type !== 'application/octet-stream')
  )
    return 'Please select a PDF file.'
  if (file.size === 0 || file.size > MAX_PDF_BYTES)
    return 'Choose a non-empty PDF up to 20 MB.'
  return ''
}
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
export async function savePdf(
  file: File,
  key = crypto.randomUUID(),
): Promise<string> {
  const error = validatePdf(file)
  if (error) throw new Error(error)
  if (
    new TextDecoder().decode(await file.slice(0, 5).arrayBuffer()) !== '%PDF-'
  )
    throw new Error('The selected file is not a valid PDF.')
  const db = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(file, key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
  return key
}
export async function getPdf(key: string): Promise<Blob | undefined> {
  const db = await openDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const request = db
        .transaction(STORE, 'readonly')
        .objectStore(STORE)
        .get(key)
      request.onsuccess = () =>
        resolve(request.result instanceof Blob ? request.result : undefined)
      request.onerror = () => reject(request.error)
    })
  } finally {
    db.close()
  }
}
export async function deletePdf(key?: string) {
  if (!key) return
  const db = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).delete(key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}
export async function downloadDocument(
  doc: { documentKey?: string; fileName?: string; text: string },
  name: string,
) {
  const pdf = doc.documentKey ? await getPdf(doc.documentKey) : undefined
  if (doc.documentKey && !pdf)
    throw new Error('The original PDF is unavailable in this browser.')
  if (!pdf && !doc.text.trim())
    throw new Error('No document is available to download.')
  const url = URL.createObjectURL(
    pdf || new Blob([doc.text], { type: 'text/plain' }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = pdf
    ? doc.fileName || 'document.pdf'
    : `${name.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'document'}.txt`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
