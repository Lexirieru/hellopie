// The stream normalizer's run.finished event. No LLM or database: the model list fetch is stubbed.
import { test } from 'node:test'
import assert from 'node:assert/strict'

// src/events.ts reaches src/config.ts through the model list; placeholders, never used to call anything here.
for (const name of ['NEARAI_API_KEY', 'DATABASE_URL', 'ENGINE_API_KEY']) process.env[name] ||= 'unit-test-placeholder'

test('run.finished carries the model, next to usage and costUsd', async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = (async () => new Response(JSON.stringify({ models: [{ modelId: 'z-ai/glm-5.3-flash', inputCostPerToken: { amount: 1, scale: 6 }, outputCostPerToken: { amount: 2, scale: 6 }, metadata: { verifiable: true } }] }))) as typeof fetch
  try {
    const { createNormalizer } = await import('../src/events.ts')
    const normalize = createNormalizer({ mindId: 'mnd_1', threadId: 'thr_1', model: 'z-ai/glm-5.3-flash' })
    const [fin] = await normalize({ type: 'finish', runId: 'run_1', payload: { stepResult: { reason: 'stop' }, output: { usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } } } })
    assert.equal(fin.type, 'run.finished')
    assert.equal(fin.model, 'z-ai/glm-5.3-flash')
    assert.deepEqual(fin.usage, { inputTokens: 10, outputTokens: 5, reasoningTokens: 0, totalTokens: 15 })
    assert.ok(Math.abs((fin.costUsd as number) - (10 * 1e-6 + 5 * 2e-6)) < 1e-12)
  } finally {
    globalThis.fetch = realFetch
  }
})
