// SPDX-License-Identifier: MPL-2.0
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

export type Node = {
  id: number
  selected: boolean
  x?: number
  y?: number
  fx?: number | null
  fy?: number | null
}

export type Link = {
  source: number | Node
  target: number | Node
  rank: number
  data: [string, number][]
}
