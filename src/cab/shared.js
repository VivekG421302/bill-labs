// Inputs both bill types have in common, handed over when the bill type is switched.
// Rapido and Uber write and read the same localStorage entry (the Uber page has its own copy of
// this logic in public/uber-bill/index.html), so what is typed in one shows up in the other.
import { parseRideTime } from './fields.js'

const KEY = 'billlabs.shared', SEEN = 'billlabs.shared.seen.rapido'
const pad = (n) => String(n).padStart(2, '0')

export function writeShared(bill) {
  try {
    const d = parseRideTime(bill.rideTime)
    const next = {
      name: bill.customerName, driver: bill.driverName, plate: bill.vehicleNumber,
      price: bill.selectedPrice || bill.price, from: bill.from, to: bill.to,
      when: d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}` : '',
    }
    const old = JSON.parse(localStorage.getItem(KEY) || 'null')?.d || {}
    const merged = { ...old }
    Object.entries(next).forEach(([k, v]) => { if (String(v ?? '').trim()) merged[k] = String(v).trim() })
    localStorage.setItem(KEY, JSON.stringify({ src: 'rapido', ts: Date.now(), d: merged }))
  } catch { /* storage unavailable: nothing is handed over */ }
}

// Returns the fields to fill into a Rapido bill, once, when they came from the Uber page.
export function readShared() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null')
    if (!s || s.src !== 'uber' || s.ts <= +(localStorage.getItem(SEEN) || 0)) return null
    localStorage.setItem(SEEN, String(s.ts))
    const d = s.d || {}, out = {}
    if (d.name) out.customerName = d.name
    if (d.driver) out.driverName = d.driver
    if (d.plate) out.vehicleNumber = d.plate
    if (d.price) out.price = String(d.price).replace(/[^\d.]/g, '')
    if (d.from) out.from = d.from
    if (d.to) out.to = d.to
    if (d.when) out.rideTime = d.when
    return Object.keys(out).length ? out : null
  } catch { return null }
}
