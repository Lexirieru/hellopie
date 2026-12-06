// Gas sizing for the owner-signed configuration batches (src/bloxchain.ts batchGas / outerGasFor). No chain, no DB.
import assert from 'node:assert/strict'
import { test } from 'node:test'

// src/config.ts insists on these; the sizing never reads them.
process.env.ENGINE_API_KEY ||= 'unit-test'
process.env.SECRETS_MASTER_KEY ||= Buffer.alloc(32).toString('base64')
process.env.DATABASE_URL ||= 'postgres://unit-test@127.0.0.1:1/none'
const { BATCH_GAS, MAX_BATCH_ACTIONS, batchGas, outerGasFor, plannedWhitelist } = await import('../src/bloxchain.ts')

const unsignedWith = (gasLimit: bigint) => ({ txRecord: { params: { gasLimit } } }) as unknown as Parameters<typeof outerGasFor>[0]

// Measured on Base Sepolia (6 Dec 2026, through POST /v1/minds/{id}/wallet/setup): the full guard batch (9 actions) used
// 3,488,665 gas (tx 0xcfd331c6…), the full role batch (13 actions) 5,273,004 (tx 0x1c0d00eb…). On a fork trace the inner
// batch call used 1,262,119 and 1,691,580 of those.
const MEASURED = { guard: { actions: 9, total: 3_488_665n, inner: 1_262_119n }, role: { actions: 13, total: 5_273_004n, inner: 1_691_580n } }

test('the measured batches get at least 1.8x headroom on both limits', () => {
  for (const m of Object.values(MEASURED)) {
    const g = batchGas(m.actions)
    assert.ok(g.inner * 10n >= m.inner * 25n, `inner ${g.inner} vs used ${m.inner}`)
    assert.ok(g.outer * 10n >= m.total * 18n, `outer ${g.outer} vs used ${m.total}`)
  }
})

test('the old fixed limits are what ran out', () => {
  // 3M guard / 5M role reverted out of gas once Credits.deposit joined the whitelist.
  assert.ok(batchGas(MEASURED.guard.actions).outer > 3_000_000n)
  assert.ok(batchGas(MEASURED.role.actions).outer > 5_000_000n)
})

test('every allowed size fits the per-tx cap, and outerGasFor reads the size back from the signed inner limit', () => {
  let prev = 0n
  for (let n = 1; n <= MAX_BATCH_ACTIONS; n++) {
    const g = batchGas(n)
    assert.ok(g.outer > g.inner && g.inner > prev, `n=${n}`)
    assert.ok(g.outer <= BATCH_GAS.maxOuter, `n=${n}: ${g.outer}`)
    assert.equal(outerGasFor(unsignedWith(g.inner)), g.outer, `n=${n}`)
    prev = g.inner
  }
  assert.ok(BATCH_GAS.maxOuter < 2n ** 24n, 'under the EIP-7825 per-tx gas cap')
})

test('sizes outside 1..MAX are refused', () => {
  assert.throws(() => batchGas(0))
  assert.throws(() => batchGas(MAX_BATCH_ACTIONS + 1))
  assert.throws(() => batchGas(1.5))
})

test('a step stored before this sizing (fixed 3M / 5M inner) still gets a sane outer limit', () => {
  for (const inner of [3_000_000n, 5_000_000n]) {
    const g = outerGasFor(unsignedWith(inner))
    assert.ok(g > inner + BATCH_GAS.outerBase && g <= BATCH_GAS.maxOuter, `${inner} -> ${g}`)
  }
  assert.equal(outerGasFor(unsignedWith(0n)), BATCH_GAS.outerBase + BATCH_GAS.outerPerAction)
})

test('the planned whitelist fits one guard batch and one role batch (the two steps the web app shows)', () => {
  const plan = plannedWhitelist()
  const fns = [...new Set(plan.map((p) => p.fn))]
  const guardActions = fns.filter((f) => !f.builtIn).length + plan.length // registrations + whitelist entries (worst case: fresh account)
  const roleActions = 2 + 1 + fns.length * 2 + 2 // create + add wallet, request handler, Mind + broadcaster per function, time lock + owner review
  assert.ok(guardActions <= MAX_BATCH_ACTIONS, `guard ${guardActions} > ${MAX_BATCH_ACTIONS}`)
  assert.ok(roleActions <= MAX_BATCH_ACTIONS, `role ${roleActions} > ${MAX_BATCH_ACTIONS}`)
})
