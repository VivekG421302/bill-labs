import { useEffect, useMemo, useRef, useState } from 'react'
import { parseBillCsv, templateCsv, validateBill } from '../cab/csv.js'
import { FIELDS, formatRideTime, parseRideTime, resolveFileBase } from '../cab/fields.js'
import { downloadText, downloadZip } from '../cab/exporter.js'
import { printAllPdfs } from '../cab/preview.js'

const PAGE_SIZE = 50
// Columns of the grid (the long free-text fields Description and Remark are edited in the form view)
const COLS = ['customerName', 'rideId', 'driverName', 'vehicleNumber', 'vehicleMode', 'rideTime', 'price', 'selectedPrice', 'from', 'to', 'fileName']
  .map((k) => FIELDS.find((f) => f.key === k))
const WIDE = new Set(['from', 'to'])

async function readText(file) {
  const buf = await file.arrayBuffer()
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf) }
  catch { return new TextDecoder('windows-1252').decode(buf) } // Excel "CSV (Comma delimited)"
}

const num = (b) => parseFloat(String(b.selectedPrice || b.price || '').replace(/[^\d.]/g, ''))
const money = (n) => `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(n)}`

const Ic = ({ d }) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
)

// Unique file name for a bill: File name column, else CAB_RECEIPT_<Ride ID>; repeated names get _2, _3 ...
function uniqueBase(bill, used) {
  const wanted = resolveFileBase(bill)
  let base = wanted, n = 2
  while (used.has(base.toLowerCase())) base = `${wanted}_${n++}`
  used.add(base.toLowerCase())
  return base
}
const newId = (i) => `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`

export default function BulkPanel({ logo, records, setRecords, bad, setBad, onPreview, initialFile, onInitialFile }) {
  const [note, setNote] = useState('')
  const [noteErr, setNoteErr] = useState(false)
  const [busy, setBusy] = useState('')
  const [q, setQ] = useState('')
  const [shown, setShown] = useState(PAGE_SIZE)
  const [drag, setDrag] = useState(false)
  const [edit, setEdit] = useState(null)       // { id, key, value }
  const clickTimer = useRef(null)

  const say = (t, err = false) => { setNote(t); setNoteErr(err) }

  const load = async (file) => {
    if (!file) return
    say('')
    try {
      const parsed = parseBillCsv(await readText(file))
      if (parsed.missingColumns.length) return say(`These columns are missing: ${parsed.missingColumns.join(', ')}. Use the template headers.`, true)
      const used = new Set(records.map((r) => r.fileBase.toLowerCase()))
      const made = parsed.rows.map(({ bill }, i) => ({ id: newId(i), bill, fileBase: uniqueBase(bill, used) }))
      setRecords([...made, ...records])
      setBad([...parsed.invalid.map((r, i) => ({ id: `bad-${newId(i)}`, line: r.line, bill: r.bill })), ...bad])
      const parts = [`${made.length} bills added from ${file.name}.`]
      if (parsed.invalid.length) parts.push(`${parsed.invalid.length} rows need fixing (red): double-click a cell to edit it.`)
      if (parsed.unknown.length) parts.push(`Ignored columns: ${parsed.unknown.join(', ')}.`)
      say(parts.join(' '), false)
    } catch { say('That file could not be read as a CSV.', true) }
  }

  // A CSV dropped on the start screen is read here as soon as this panel opens.
  useEffect(() => {
    if (initialFile) { load(initialFile); onInitialFile?.() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFile])

  // ---- rows: red rows (not valid yet) first, then the created bills
  const rows = useMemo(() => [
    ...bad.map((r) => ({ ...r, isBad: true, errors: validateBill(r.bill) })),
    ...records.map((r) => ({ ...r, isBad: false, errors: [] })),
  ], [bad, records])
  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return s ? rows.filter((r) => `${r.fileBase || ''} ${r.bill.customerName} ${r.bill.rideId} ${r.bill.from} ${r.bill.to}`.toLowerCase().includes(s)) : rows
  }, [rows, q])

  const stats = useMemo(() => {
    const p = records.map((r) => num(r.bill)).filter((n) => Number.isFinite(n))
    if (!p.length) return null
    const total = p.reduce((a, b) => a + b, 0)
    return { min: Math.min(...p), max: Math.max(...p), avg: total / p.length, total }
  }, [records])

  // ---- editing a cell in place
  const startEdit = (row, key) => setEdit({ id: row.id, key, value: row.bill[key] ?? '' })
  const commit = () => {
    if (!edit) return
    const { id, key, value } = edit
    setEdit(null)
    const v = value.trim()
    const bRow = bad.find((r) => r.id === id)
    if (bRow) {
      const bill = { ...bRow.bill, [key]: v }
      if (validateBill(bill).length) return setBad(bad.map((r) => (r.id === id ? { ...r, bill } : r)))
      // all fixed: it becomes a real bill (green)
      const used = new Set(records.map((r) => r.fileBase.toLowerCase()))
      setBad(bad.filter((r) => r.id !== id))
      setRecords([{ id: newId(0), bill, fileBase: uniqueBase(bill, used) }, ...records])
      return say('Row fixed and added to the bills.')
    }
    const rec = records.find((r) => r.id === id)
    if (!rec || v === String(rec.bill[key] ?? '')) return
    const bill = { ...rec.bill, [key]: v }
    const missing = validateBill(bill)
    if (missing.length && FIELDS.find((f) => f.key === key)?.required || (missing.includes('Price') && (key === 'price' || key === 'selectedPrice'))) {
      return say(`${FIELDS.find((f) => f.key === key).label} can't be empty.`, true)
    }
    // a file name that simply follows the Ride ID keeps following it
    let fileBase = rec.fileBase
    const auto = resolveFileBase({ ...rec.bill, fileName: '' })
    const followsId = !rec.bill.fileName && (rec.fileBase === auto || rec.fileBase.startsWith(`${auto}_`))
    if (key === 'fileName' || (key === 'rideId' && followsId)) {
      const used = new Set(records.filter((r) => r.id !== id).map((r) => r.fileBase.toLowerCase()))
      fileBase = uniqueBase(bill, used)
    }
    setRecords(records.map((r) => (r.id === id ? { ...r, bill, fileBase } : r)))
    say('')
  }

  // single click opens the form view, double click edits the cell (the click waits to see which one it is)
  const rowClick = (row) => {
    if (edit || row.isBad) return
    clearTimeout(clickTimer.current)
    clickTimer.current = setTimeout(() => onPreview(row), 260)
  }
  const cellDouble = (e, row, key) => { e.stopPropagation(); clearTimeout(clickTimer.current); startEdit(row, key) }

  const remove = (row) => (row.isBad ? setBad(bad.filter((r) => r.id !== row.id)) : setRecords(records.filter((r) => r.id !== row.id)))
  const removeAll = () => window.confirm(`Delete all ${rows.length} rows from this list?`) && (setRecords([]), setBad([]))

  const zip = async (kind) => {
    setBusy(`Preparing 0 of ${records.length}…`)
    try { await downloadZip(records, kind, logo, `cab-bills-${kind}-${Date.now()}.zip`, (d, n) => setBusy(`Preparing ${d} of ${n}…`)) }
    finally { setBusy('') }
  }
  const printAll = async () => {
    setBusy(`Preparing 0 of ${records.length}…`)
    try { await printAllPdfs(records, logo, (d, n) => setBusy(`Preparing ${d} of ${n}…`)) }
    catch (e) { console.error(e); say('Could not prepare the PDFs. Please try again.', true) }
    finally { setBusy('') }
  }

  const drop = (
    <label
      className={`drop ${drag ? 'drop-on' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); load(e.dataTransfer.files?.[0]) }}
    >
      <input type="file" accept=".csv,text/csv" onChange={(e) => { load(e.target.files?.[0]); e.target.value = '' }} />
      <span><strong>Choose a CSV file</strong> or drop it here</span>
    </label>
  )

  if (!rows.length) {
    return (
      <div className="bulk">
        <section className="card">
          <h2>Create bills from a CSV</h2>
          <ol className="steps">
            <li>
              Download the template. It has every column header filled in, plus one example row.
              <div><button type="button" className="btn" onClick={() => downloadText(templateCsv(), 'cab-bill-template.csv')}>Download template CSV</button></div>
            </li>
            <li>Fill one row per bill. Time of ride can be like <code>2026-10-30 07:16</code> or <code>30/10/2026 7:16 AM</code>. Leave Description and Remark empty to use the standard wording.</li>
            <li>Upload the file here. The bills open in an editable table.</li>
          </ol>
          {drop}
          {note && <p className={noteErr ? 'error' : 'muted'} role={noteErr ? 'alert' : 'status'}>{note}</p>}
        </section>
      </div>
    )
  }

  return (
    <div className="bulk grid-view">
      <div className="gstats" aria-label="Summary">
        <div className="gstat"><b>{records.length} {records.length === 1 ? 'Entry' : 'Entries'}</b>{bad.length > 0 && <span className="gbadge" title={`${bad.length} rows need fixing`}>{bad.length}</span>}</div>
        <div className="gstat"><span>Price Range</span><b>{stats ? `${money(stats.min)} – ${money(stats.max)}` : '–'}</b></div>
        <div className="gstat"><span>Average Price</span><b>{stats ? money(stats.avg) : '–'}</b></div>
        <div className="gstat"><span>Total Price</span><b>{stats ? money(stats.total) : '–'}</b></div>
      </div>

      <div className="gbar">
        <input type="search" className="search" placeholder="Search name, ride ID, address" value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE_SIZE) }} aria-label="Search bills" />
        <div className="row">
          <label className="btn gfile" title="Add bills from another CSV">
            <input type="file" accept=".csv,text/csv" onChange={(e) => { load(e.target.files?.[0]); e.target.value = '' }} />Add CSV
          </label>
          <button type="button" className="btn" onClick={() => downloadText(templateCsv(), 'cab-bill-template.csv')}>Template</button>
          <button type="button" className="btn gicon" disabled={!!busy || !records.length} onClick={() => zip('pdf')} title="Download a ZIP of all PDFs" aria-label="Download ZIP of all PDFs"><Ic d="M12 3v12M7 10l5 5 5-5M5 21h14" /> <span>PDFs</span></button>
          <button type="button" className="btn gicon" disabled={!!busy || !records.length} onClick={() => zip('docx')} title="Download a ZIP of all Word files" aria-label="Download ZIP of all Word files"><Ic d="M12 3v12M7 10l5 5 5-5M5 21h14" /> <span>Word</span></button>
          <button type="button" className="btn gicon" disabled={!!busy || !records.length} onClick={printAll} title="Print all PDFs" aria-label="Print all PDFs"><Ic d="M6 9V3h12v6M6 18H4v-7h16v7h-2M7 14h10v7H7z" /> <span>Print all</span></button>
          <button type="button" className="btn btn-danger" disabled={!!busy} onClick={removeAll}>Delete all</button>
        </div>
      </div>
      {(busy || note) && <p className={noteErr ? 'error' : 'muted'} role={noteErr ? 'alert' : 'status'}>{busy || note}</p>}
      <p className="muted small ghelp">Click a row to open it in the form. Double-click a cell to edit it here. <span className="gdot ok" /> ready <span className="gdot bad" /> needs fixing</p>

      <div className="gwrap" onDragOver={(e) => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); load(e.dataTransfer.files?.[0]) }}>
        <table className={`grid ${drag ? 'grid-drop' : ''}`}>
          <thead>
            <tr>
              <th className="gst" aria-label="Status" />
              {COLS.map((f) => <th key={f.key} className={WIDE.has(f.key) ? 'gw' : ''}>{f.label}</th>)}
              <th className="gact" aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {list.slice(0, shown).map((r) => (
              <tr key={r.id} className={r.isBad ? 'grow bad' : 'grow'} onClick={() => rowClick(r)}>
                <td className="gst"><span className={`gbar-st ${r.isBad ? 'bad' : 'ok'}`} title={r.isBad ? `Needs fixing: ${r.errors.join(', ')} missing` : 'Ready'} /></td>
                {COLS.map((f) => {
                  const editing = edit && edit.id === r.id && edit.key === f.key
                  const raw = r.bill[f.key] ?? ''
                  const miss = r.isBad && ((f.required && !raw) || (!raw && r.errors.includes('Price') && (f.key === 'price' || f.key === 'selectedPrice')))
                  const text = f.key === 'rideTime' && parseRideTime(raw) ? formatRideTime(raw) : f.key === 'fileName' && !r.isBad ? r.fileBase : raw
                  return (
                    <td key={f.key} className={`${WIDE.has(f.key) ? 'gw' : ''} ${miss ? 'gmiss' : ''}`} onDoubleClick={(e) => cellDouble(e, r, f.key)} tabIndex={0}
                      onKeyDown={(e) => { if (e.key === 'Enter' && !editing) { e.preventDefault(); startEdit(r, f.key) } }} title={String(text)}>
                      {editing ? (
                        <input
                          className="gedit" autoFocus value={edit.value} aria-label={`Edit ${f.label}`}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setEdit({ ...edit, value: e.target.value })}
                          onBlur={commit}
                          onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setEdit(null) }}
                        />
                      ) : <span className="gtxt">{text || (miss ? 'required' : '')}</span>}
                    </td>
                  )
                })}
                <td className="gact">
                  {!r.isBad && <button type="button" className="gbtn" onClick={(e) => { e.stopPropagation(); clearTimeout(clickTimer.current); onPreview(r) }} aria-label={`Open ${r.fileBase} in the form`} title="Open in the form"><Ic d="M7 17L17 7M8 7h9v9" /></button>}
                  <button type="button" className="gbtn" onClick={(e) => { e.stopPropagation(); remove(r) }} aria-label="Delete row" title="Delete row"><Ic d="M6 7h12M9 7V4h6v3M8 7l1 13h6l1-13" /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list.length === 0 && <p className="empty">Nothing matches “{q}”.</p>}
      {list.length > shown && <button type="button" className="btn" onClick={() => setShown(shown + PAGE_SIZE)}>Show {Math.min(PAGE_SIZE, list.length - shown)} more</button>}
    </div>
  )
}
