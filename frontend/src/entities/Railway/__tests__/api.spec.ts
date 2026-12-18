// SPDX-License-Identifier: MPL-2.0
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { beforeEach, describe, expect, it, vi } from 'vitest'

const post = vi.fn()
vi.mock('@/plugins/http', () => ({ default: { post: (...args: unknown[]) => post(...args) } }))
const getContext = vi.fn()
vi.mock('@/api/services', () => ({ getContext: () => getContext() }))

describe('getLatestContext', () => {
  it('is the Railway context, or undefined if the request fails', async () => {
    const { getLatestContext } = await import('../api')
    const context = { use_case: 'Railway', data: { trains: [] } }
    getContext.mockResolvedValueOnce({ data: [{ use_case: 'PowerGrid' }, context] })
    expect(await getLatestContext()).toBe(context)
    getContext.mockRejectedValueOnce(new Error('502'))
    expect(await getLatestContext()).toBeUndefined()
  })
})

describe('applyRecommendation', () => {
  beforeEach(() => {
    post.mockReset()
    vi.stubEnv('VITE_RAILWAY_SIMU', '/railway-simu')
  })

  it("sends a simulator decision to the simulator's apply route", async () => {
    const { applyRecommendation } = await import('../api')
    const action = { scenario_id: 'scenario3', decision_index: 0, option_index: 1, event_id: 'ev' }
    await applyRecommendation(action)
    expect(post).toHaveBeenCalledWith('/railway-simu/api/v1/recommendations', action)
  })

  it('keeps /transport_plan for catalog recommendations', async () => {
    const { applyRecommendation } = await import('../api')
    await applyRecommendation({ simulation_name: 'x', targets_list: [] })
    expect(post).toHaveBeenCalledWith('/railway-simu/transport_plan', {
      simulation_name: 'x',
      targets_list: []
    })
  })
})

describe('session controls', () => {
  beforeEach(() => {
    post.mockReset()
    vi.stubEnv('VITE_RAILWAY_SIMU', '/railway-simu')
  })

  it('go to the simulator through /railway-simu/', async () => {
    const { endRun, nextScenario, startSession, stopSession } = await import('../api')
    await startSession({ session_id: 's1', kind: 'experiment' })
    await nextScenario()
    await endRun()
    await stopSession()
    // start and next without the platform's error modal: the start dialog shows the error
    expect(post.mock.calls).toEqual([
      ['/railway-simu/api/v1/session', { session_id: 's1', kind: 'experiment' }, { _silent: true }],
      ['/railway-simu/api/v1/session/next', undefined, { _silent: true }],
      ['/railway-simu/api/v1/session/end-run'],
      ['/railway-simu/api/v1/session/stop']
    ])
  })
})
