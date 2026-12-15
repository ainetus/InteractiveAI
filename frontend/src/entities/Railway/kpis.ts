// SPDX-License-Identifier: MPL-2.0
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// The KPI rows of the simulator's recommendations (F-21): computed by the simulator ahead
// (compute_kpis.py), keyed "delay", "delay:<train name>" and "energy".

import type { Recommendation } from '@/types/services'

/** One row: `key` into the recommendation's kpis, `train` set for a train's own delay. */
export type KpiRow = { key: string; train?: string }

const TRAIN_DELAY = 'delay:'

/**
 * The rows for the KPI tables, in this order: the delay summed over all trains, each train's delay
 * (in the order the recommendations list them), the energy. Only keys
 * one of the recommendations has.
 */
export function kpiRows(kpis: (Record<string, string> | undefined)[]): KpiRow[] {
  const keys = [...new Set(kpis.flatMap((k) => Object.keys(k ?? {})))]
  const has = (key: string) => keys.includes(key)
  const trains = keys
    .filter((key) => key.startsWith(TRAIN_DELAY))
    .map((key) => ({ key, train: key.slice(TRAIN_DELAY.length) }))
  return [
    ...(has('delay') ? [{ key: 'delay' }] : []),
    ...trains,
    ...(has('energy') ? [{ key: 'energy' }] : [])
  ]
}

/**
 * One KPI of every plan over the steps it is projected for (A3S), in the plans' order. They all start
 * at the decision; a plan that ends before the longest one keeps its last value, since all its trains
 * have arrived. Empty for the scripted options, which have no projection.
 */
export function projectionLines(
  recommendations: Pick<Recommendation<'Railway'>, 'kpi_projection'>[],
  key: string
): { steps: number[]; lines: number[][] } {
  const projections = recommendations.map((r) => r.kpi_projection ?? [])
  if (!projections.length || projections.some((p) => !p.length)) return { steps: [], lines: [] }
  const longest = projections.reduce((a, b) => (b.length > a.length ? b : a))
  return {
    steps: longest.map(({ step }) => step),
    lines: projections.map((p) => longest.map((_, i) => (p[i] ?? p[p.length - 1]).kpis[key]))
  }
}
