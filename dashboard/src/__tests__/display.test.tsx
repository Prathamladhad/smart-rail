// DISPLAY RULE: suspicious shows the cause only (never solution, tools or cost); threat shows everything.
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { CauseRepair } from '../components/CauseRepair'
import { BUNDLED_CATALOG, catalogEntry, costRange } from '../data/catalog'
import { displayExplanation } from '../data/display'
import type { Explanation } from '../types'

const e = catalogEntry(BUNDLED_CATALOG, 'rail_crack')
const FULL: Explanation = {
  cause: 'CAUSE-TEXT', solution: 'SOLUTION-TEXT', alert: 'ALERT-TEXT', alert_hi: 'हिंदी',
  tools: e.tools, techniques: e.techniques, steps: e.steps, crew_size: e.crew_size, time_hours: e.time_hours,
  cost_inr: costRange(e.cost_inr, 30), speed_restriction_kmph: e.speed_restriction_kmph, safety: e.safety,
  sources: [{ source: 'rail_crack.md', section: 'Cause', score: 0.8 }],
}

afterEach(cleanup)

describe('displayExplanation', () => {
  it('normal and sensor_error show nothing', () => {
    expect(displayExplanation('normal', FULL)).toBeNull()
    expect(displayExplanation('sensor_error', FULL)).toBeNull()
  })
  it('suspicious keeps only cause + sources', () => {
    expect(Object.keys(displayExplanation('suspicious', FULL)!).sort()).toEqual(['cause', 'sources'])
  })
  it('threat keeps everything', () => {
    expect(displayExplanation('threat', FULL)).toEqual(FULL)
  })
})

describe('<CauseRepair>', () => {
  it('suspicious never renders solution, tools, cost or alert, even if the data has them', () => {
    const { container } = render(<CauseRepair status="suspicious" explanation={FULL} />)
    expect(screen.getByTestId('cause-repair-suspicious')).toBeTruthy()
    expect(screen.getByTestId('cause').textContent).toContain('CAUSE-TEXT')
    for (const id of ['solution', 'tools', 'cost', 'alert', 'cause-repair-threat']) expect(screen.queryByTestId(id)).toBeNull()
    const text = container.textContent ?? ''
    expect(text).not.toContain('SOLUTION-TEXT')
    expect(text).not.toContain('ALERT-TEXT')
    expect(text).not.toContain('₹')
    expect(text).not.toContain(e.tools[0])
  })
  it('threat renders cause, solution, alert, tools and cost', () => {
    render(<CauseRepair status="threat" explanation={FULL} />)
    expect(screen.getByTestId('cause-repair-threat')).toBeTruthy()
    for (const id of ['cause', 'solution', 'tools', 'cost', 'alert']) expect(screen.getByTestId(id)).toBeTruthy()
    expect(screen.getByTestId('tools').textContent).toContain(e.tools[0])
    expect(screen.getByTestId('cost').textContent).toContain('₹')
  })
  it('healthy shows "No action needed"', () => {
    const { container } = render(<CauseRepair status="normal" explanation={FULL} />)
    expect(container.textContent).toContain('No action needed')
    expect(container.textContent).not.toContain('CAUSE-TEXT')
  })
})

describe('costRange (same as display.cost_range)', () => {
  it('health 20-40 -> lower half, < 20 -> upper half, always min <= max', () => {
    const c = { min: 25000, max: 60000 }
    expect(costRange(c, 30)).toMatchObject({ min: 25000, max: 42500 })
    expect(costRange(c, 19)).toMatchObject({ min: 42500, max: 60000 })
    for (const h of [40, 25, 19, 0]) { const r = costRange(c, h); expect(r.min).toBeLessThanOrEqual(r.max) }
  })
})
