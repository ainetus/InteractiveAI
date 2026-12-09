// SPDX-License-Identifier: MPL-2.0
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// The Railway feed's one section, with Railway's filter: only the running scenario's cards
// (see `currentRun.ts`). Passed to the shared feed through its `sections` option, so the shared
// component stays as it is.

import { isCardOfCurrentRun } from '@/entities/Railway/feed/currentRun'
import { useServicesStore } from '@/stores/services'
import type { Card } from '@/types/cards'
import type { Metadata } from '@/types/entities'

export const sections = [
  {
    name: 'main',
    weight: 1,
    filter: (card: Card) =>
      isCardOfCurrentRun(
        card.data.metadata as Partial<Metadata<'Railway'>>,
        useServicesStore().context('Railway')?.data
      )
  }
]
