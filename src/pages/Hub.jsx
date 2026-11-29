import { Card, CarIcon, FuelIcon, PinIcon } from './Home.jsx'
import { PETROL_URL, UBER_URL } from '../links.js'

const HUBS = {
  cabs: {
    title: 'Cabs',
    lead: 'Choose the cab company. Each one can make a single receipt or many from a CSV.',
    items: [
      {
        key: 'rapido', title: 'Rapido', tone: 'amber', Ico: CarIcon, to: '/cabs/rapido', cta: 'Open Rapido',
        body: 'A4 ride receipt that matches the client template exactly, in PDF and Word.',
        tags: ['Single', 'Bulk CSV', 'PDF', 'Word', 'ZIP of all'],
      },
      {
        key: 'uber', title: 'Uber', tone: 'blue', Ico: PinIcon, href: UBER_URL, cta: 'Open Uber',
        body: 'Receipt with route map, driver and fare. Flip through many receipts one by one with arrows.',
        tags: ['Single', 'Bulk CSV', 'Route map', 'PDF', 'Word'],
      },
    ],
  },
  bills: {
    title: 'Bills',
    lead: 'Pump bills in small or big style, ready for a thermal printer.',
    items: [
      {
        key: 'petrol', title: 'Petrol bill', tone: 'green', Ico: FuelIcon, href: PETROL_URL, cta: 'Open Petrol bill',
        body: 'Pump bills with logo editor. Prints to a Bluetooth thermal printer that reconnects by itself.',
        tags: ['Single', 'Bulk CSV', 'Thermal print', 'Images', 'PDF ZIP'],
      },
    ],
  },
}

export default function Hub({ kind }) {
  const h = HUBS[kind]
  return (
    <div className="home2">
      <section className="hero hero-sm">
        <h1>{h.title}</h1>
        <p className="lead">{h.lead}</p>
      </section>
      <div className="tools">{h.items.map((t) => <Card key={t.key} tool={t} />)}</div>
    </div>
  )
}
