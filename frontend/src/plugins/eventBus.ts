// SPDX-License-Identifier: MPL-2.0
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import mitt from 'mitt'

import type { Card } from '@/types/cards'

const eventBus = mitt<{
  'graph:update': any
  'graph:showTooltip': any
  'notifications:ended': Card
}>()

export default eventBus
