import { useEffect, useMemo, useRef, useState } from 'react'
import BillForm from '../components/BillForm.jsx'
import BulkPanel from '../components/BulkPanel.jsx'
import LogoPanel from '../components/LogoPanel.jsx'
import PreviewPane from '../components/PreviewPane.jsx'
import { DEFAULT_LOGO } from '../cab/assets.js'
import { FIELDS, emptyBill, resolveFileBase, toInputTime } from '../cab/fields.js'
import { downloadOne, downloadText, downloadZip } from '../cab/exporter.js'
import { friendly, usePage } from '../shell.js'
import { templateCsv } from '../cab/csv.js'
import { downloadPng, openPdfTab, printPdf } from '../cab/preview.js'
import { PETROL_URL, UBER_URL } from '../links.js'
import { readShared, writeShared } from '../cab/shared.js'
import { useStored } from '../cab/store.js'

function useWide(q = '(min-width: 1000px)') {
  const [on, setOn] = useState(() => window.matchMedia(q).matches)
  useEffect(() => {
    const m = window.matchMedia(q), f = () => setOn(m.matches)
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [q])
  return on
}

const Chev = ({ dir }) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={dir === 'l' ? 'M15 18l-6-6 6-6' : 'M9 18l6-6-6-6'} />
  </svg>
)

export default function CabBill() {
  const [stored, setLogo, logoErr] = useStored('billlabs.cab.logo', DEFAULT_LOGO)
  const logo = useMemo(() => ({ ...DEFAULT_LOGO, ...stored }), [stored])
  const [records, setRecords, recErr] = useStored('billlabs.cab.records', [])
  const [tab, setTab] = useState('start')
  const [pendingCsv, setPendingCsv] = useState(null)
  const [badRows, setBadRows] = useState([])   // CSV rows that still need fixing (shown red in the bulk table)
  const [drag, setDrag] = useState(false)
  const [showPrev, setShowPrev] = useState(true)
  const [mobPrev, setMobPrev] = useState(false)
  const bodyRef = useRef(null)
  const [bill, setBill] = useState(emptyBill)
  const [editingId, setEditingId] = useState(null)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const wide = useWide()

  const fileBase = resolveFileBase(bill)

  const missing = () => {
    const m = FIELDS.filter((f) => f.required && !bill[f.key].trim()).map((f) => f.label)
    if (!bill.price.trim() && !bill.selectedPrice.trim()) m.push('Price')
    return m
  }
  const run = async (kind) => {
    const m = missing()
    if (m.length) return setMsg(`Please fill: ${m.join(', ')}.`)
    setMsg(''); setBusy(true)
    try { await downloadOne(bill, fileBase, kind, logo) } catch (e) { console.error(e); setMsg('Could not create the file. Please try again.') } finally { setBusy(false) }
  }
  // Open a saved bill in the form so it can be corrected.
  const editRecord = (r) => {
    // A name that simply follows the Ride ID stays automatic, so changing the Ride ID renames the file.
    const auto = resolveFileBase({ ...r.bill, fileName: '' })
    const isAuto = r.fileBase === auto || new RegExp(`^${auto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}_\\d+$`).test(r.fileBase)
    setBill({ ...emptyBill(), ...r.bill, rideTime: toInputTime(r.bill.rideTime), fileName: isAuto ? '' : r.fileBase })
    setEditingId(r.id); setMsg(''); setTab('single')
    bodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const editing = records.find((r) => r.id === editingId)
  // Writes the form back into the bill it was opened from. Returns false when something is missing.
  const commitEdit = () => {
    const m = missing()
    if (m.length) { setMsg(`Please fill: ${m.join(', ')}.`); return false }
    const used = new Set(records.filter((r) => r.id !== editingId).map((r) => r.fileBase.toLowerCase()))
    const wanted = resolveFileBase(bill)
    let base = wanted, n = 2
    while (used.has(base.toLowerCase())) base = `${wanted}_${n++}`
    setRecords(records.map((r) => (r.id === editingId ? { ...r, bill: { ...bill }, fileBase: base } : r)))
    return true
  }
  const saveEdit = () => {
    if (!commitEdit()) return
    setBill(emptyBill()); setEditingId(null); setMsg(''); setTab('bulk')
  }
  // previous / next bill of a bulk list, from the form header (the open bill is saved first)
  const editIdx = editingId ? records.findIndex((r) => r.id === editingId) : -1
  const goEntry = (d) => {
    const n = records[editIdx + d]
    if (!n || !commitEdit()) return
    editRecord(n)
  }
  const cancelEdit = () => { setBill(emptyBill()); setEditingId(null); setMsg('') }
  // What the shared navbar's Download window offers on this page.
  const dlBill = async (kind) => {
    const m = missing()
    if (m.length) { setTab('single'); throw friendly(`Please fill: ${m.join(', ')}.`) }
    await downloadOne(bill, fileBase, kind, logo)
  }
  const dlPng = async () => {
    const m = missing()
    if (m.length) { setTab('single'); throw friendly(`Please fill: ${m.join(', ')}.`) }
    await downloadPng(bill, fileBase, logo)
  }
  usePage(() => {
    const items = []
    if (tab === 'single') {
      items.push(
        { fmt: 'pdf', label: 'PDF', icon: 'file', run: () => dlBill('pdf') },
        { fmt: 'word', label: 'Word', icon: 'file', run: () => dlBill('docx') },
        { label: 'Image (PNG)', icon: 'image', run: () => dlPng() },
      )
    }
    if (records.length) {
            items.push(
        { label: 'All PDFs (ZIP)', icon: 'zip', run: () => downloadZip(records, 'pdf', logo, `cab-bills-pdf-${Date.now()}.zip`) },
        { label: 'All Word files (ZIP)', icon: 'zip', run: () => downloadZip(records, 'docx', logo, `cab-bills-docx-${Date.now()}.zip`) },
      )
    }
    // the file name the single bill will get, editable in place (it is the bill's File name field)
    const fileName = tab === 'single'
      ? { value: bill.fileName.trim() || (bill.rideId.trim() ? fileBase : ''), placeholder: 'CAB_RECEIPT_<Ride ID>', set: (v) => setBill((b) => ({ ...b, fileName: v })) }
      : null
    return { downloads: items, fileName }
  }, { bare: true })

  // What the preview pane shows and what its buttons act on.
  const shown = tab === 'single' || !records.length ? { bill, fileBase } : { bill: records[0].bill, fileBase: records[0].fileBase }
  const canAct = tab !== 'start' && (tab !== 'single' || missing().length === 0)
  const act = (fn) => async () => {
    if (tab === 'single') { const m = missing(); if (m.length) return setMsg(`Please fill: ${m.join(', ')}.`) }
    setMsg('')
    try { await fn(shown.bill, logo) } catch (e) { console.error(e); setMsg('Could not make the file. Please try again.') }
  }
  const switchBill = (v) => { if (v === 'uber') { writeShared(bill); window.location.href = UBER_URL } else if (v === 'petrol') window.location.href = PETROL_URL }
  // Coming from the Uber page: its inputs fill this form.
  useEffect(() => {
    const f = readShared()
    if (f) { setBill((b) => ({ ...b, ...f })); setTab('single') }
  }, [])

  return (
    <div className={`ws ${showPrev ? '' : 'ws-noprev'} ${mobPrev ? 'ws-mobprev' : ''}`}>
      <section className="ws-work">
        <header className="ws-head">
          <button type="button" className="ws-ib" onClick={() => window.BillLabs?.open('menu')} aria-label="Open menu" title="Menu">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
          </button>
          <div className="ws-type">
            {editIdx >= 0 && (
              <button type="button" className="ws-ib" disabled={editIdx <= 0} onClick={() => goEntry(-1)} aria-label="Previous bill" title="Previous bill"><Chev dir="l" /></button>
            )}
            <select value="rapido" onChange={(e) => switchBill(e.target.value)} aria-label="Bill type">
              <option value="rapido">Rapido</option>
              <option value="uber">Uber</option>
              <option value="petrol">Petrol</option>
            </select>
            {editIdx >= 0 && (
              <>
                <span className="muted small ws-count" aria-live="polite">{editIdx + 1} / {records.length}</span>
                <button type="button" className="ws-ib" disabled={editIdx >= records.length - 1} onClick={() => goEntry(1)} aria-label="Next bill" title="Next bill"><Chev dir="r" /></button>
              </>
            )}
          </div>
          <button type="button" className="ws-ib" onClick={() => (wide ? setShowPrev(!showPrev) : setMobPrev(true))} aria-label={wide ? (showPrev ? 'Hide preview' : 'Show preview') : 'Show preview'} title="Toggle preview">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M14 4v16" /></svg>
          </button>
        </header>
        <div className="ws-body" ref={bodyRef}>
          {(logoErr || recErr) && <p className="error" role="alert">{logoErr || recErr}</p>}

      {tab === 'start' ? (
        <div className="start">
          <p className="lead start-lead">Make a Rapido receipt. Drop a CSV for many bills at once, or fill one bill in a form.</p>
          <label
            className={`drop drop-big ${drag ? 'drop-on' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f) { setPendingCsv(f); setTab('bulk') } }}
          >
            <input type="file" accept=".csv,text/csv" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { setPendingCsv(f); setTab('bulk') } }} />
            <span className="drop-in">
              <svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 16V4M6 10l6-6 6 6M4 20h16" /></svg>
              <strong>Drop CSV for bulk create</strong>
              <span className="muted small">or click to choose a file</span>
              <span className="muted small">CSV needs the template headers: <code>CustomerName, RideID, DriverName, VehicleNumber, ModeOfVehicle, TimeOfRide, Price, SelectedPrice, FromLocation, ToLocation</code></span>
            </span>
          </label>
          <div className="row start-actions">
            <button type="button" className="btn" onClick={() => downloadText(templateCsv(), 'cab-bill-template.csv')}>Download template CSV</button>
            {records.length > 0 && <button type="button" className="btn" onClick={() => setTab('bulk')}>Open created bills <span className="count">{records.length}</span></button>}
          </div>
          <button type="button" className="startcard" onClick={() => setTab('single')}>
            <span><strong>Single create form</strong><span className="muted small">Fill one bill and see the PDF update as you type.</span></span>
            <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          </button>
        </div>
      ) : (
        <>
          <LogoPanel logo={logo} setLogo={setLogo} />

          <div className="tabs" role="tablist" aria-label="How to fill the bill">
            <button type="button" className="tab tab-back" onClick={() => setTab('start')} aria-label="Back to start" title="Back to start">
              <Chev dir="l" />
            </button>
            <button role="tab" aria-selected={tab === 'single'} className={tab === 'single' ? 'tab on' : 'tab'} onClick={() => setTab('single')}>Single</button>
            <button role="tab" aria-selected={tab === 'bulk'} className={tab === 'bulk' ? 'tab on' : 'tab'} onClick={() => setTab('bulk')}>
              Bulk{records.length > 0 && <span className="count">{records.length}</span>}
            </button>
          </div>
        </>
      )}

      {tab === 'start' ? null : tab === 'single' ? (
        <div>
          <div className="card">
            {editingId && (
              <div className="banner" role="status">
                {editing ? <>Editing <strong>{editing.fileBase}</strong> from your list.</> : 'This bill is no longer in the list.'}
              </div>
            )}
            <BillForm bill={bill} setBill={setBill} fileBase={bill.fileName.trim() || bill.rideId.trim() ? fileBase : 'CAB_RECEIPT_<Ride ID>'} />
            {msg && <p className="error" role="alert">{msg}</p>}
            <div className="row actions">
              {editing && <button type="button" className="btn btn-primary" onClick={saveEdit}>Save changes to list</button>}
              <button type="button" className={editing ? 'btn' : 'btn btn-primary'} disabled={busy} onClick={() => run('pdf')}>Download PDF</button>
              <button type="button" className="btn" disabled={busy} onClick={() => run('docx')}>Download Word</button>
              <button type="button" className="btn btn-ghost" onClick={cancelEdit}>{editingId ? 'Cancel edit' : 'Clear form'}</button>
            </div>
          </div>
        </div>
      ) : (
        <BulkPanel logo={logo} records={records} setRecords={setRecords} bad={badRows} setBad={setBadRows} onPreview={(r) => editRecord(r)} initialFile={pendingCsv} onInitialFile={() => setPendingCsv(null)} />
      )}
        </div>
      </section>
      {(wide ? showPrev : mobPrev) && (
        <PreviewPane
          bill={shown.bill} logo={logo} disabled={!canAct}
          onOpen={act(openPdfTab)} onPrint={act(printPdf)}
          onDownload={() => window.BillLabs?.open('downloads')}
          onClose={wide ? null : () => setMobPrev(false)}
        />
      )}
    </div>
  )
}
