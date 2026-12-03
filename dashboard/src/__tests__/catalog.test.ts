import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import bundled from '../data/repair_catalog.json'

it('bundled repair_catalog.json is identical to track-health/rag/repair_catalog.json', () => {
  const backend = JSON.parse(readFileSync(resolve(process.cwd(), '../track-health/rag/repair_catalog.json'), 'utf-8'))
  expect(bundled).toEqual(backend)
})
