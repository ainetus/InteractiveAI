// SPDX-License-Identifier: MPL-2.0
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { ENTITIES_CONFIG as config, type EntitiesTypes } from '@/entities/config'

export const ENTITIES_CONFIG = config
Object.freeze(ENTITIES_CONFIG)

export const ENTITIES = Object.keys(ENTITIES_CONFIG) as (keyof typeof ENTITIES_CONFIG)[]
Object.freeze(ENTITIES)

export type Entity = keyof typeof ENTITIES_CONFIG

export type AppData<E extends Entity = Entity> = EntitiesTypes[E] extends { AppData: unknown }
  ? EntitiesTypes[E]['AppData']
  : any
export type Metadata<E extends Entity = Entity> = EntitiesTypes[E]['Metadata']
export type Context<E extends Entity = Entity> = EntitiesTypes[E]['Context']
export type Action<E extends Entity = Entity> = EntitiesTypes[E]['Action']
export type TaskTypes<E extends Entity = Entity> = EntitiesTypes[E] extends { TaskTypes: unknown }
  ? EntitiesTypes[E]['TaskTypes']
  : any
