// SPDX-License-Identifier: MPL-2.0
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import type { Entity, TaskTypes } from './entities'

export type Step<E extends Entity = Entity> = {
  taskIndex: number
  taskText: string
  taskType: TaskTypes<E>
  state?: 'doing' | 'done'
}

export type Block<E extends Entity = Entity> = {
  enableAssistance: boolean
  blockIndex: number
  blockText: string
  tasks: Step<E>[]
}

export type Procedure<E extends Entity = Entity> = {
  max_speed: number
  min_speed: number
  procedure: Block<E>[]
}
