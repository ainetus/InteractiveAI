// SPDX-License-Identifier: MPL-2.0
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { describe, expect, it } from 'vitest'

import { kpiRows, projectionLines } from '../kpis'

describe('kpiRows', () => {
  it('lists the delay, each train and the energy', () => {
    const kpis = {
      energy: '46',
      'delay:IC 3': '5',
      delay: '5',
      'delay:S 12': '0',
      feasible: 'True'
    }
    expect(kpiRows([kpis])).toEqual([
      { key: 'delay' },
      { key: 'delay:IC 3', train: 'IC 3' },
      { key: 'delay:S 12', train: 'S 12' },
      { key: 'energy' }
    ])
  })

  it('leaves out what no recommendation has', () => {
    expect(kpiRows([undefined, { feasible: 'False' }])).toEqual([])
  })
})

describe('projectionLines', () => {
  const plan = (...delays: number[]) => ({
    kpi_projection: delays.map((delay, i) => ({ step: 41 + i, kpis: { delay, energy: 9 } }))
  })

  it('keeps the last value of a plan that ends earlier', () => {
    expect(projectionLines([plan(0, 2), plan(0, 1, 2, 3)], 'delay')).toEqual({
      steps: [41, 42, 43, 44],
      lines: [
        [0, 2, 2, 2],
        [0, 1, 2, 3]
      ]
    })
  })

  it('is empty for the scripted options', () => {
    expect(projectionLines([{}], 'delay').steps).toEqual([])
    expect(projectionLines([], 'delay').steps).toEqual([])
  })
})
