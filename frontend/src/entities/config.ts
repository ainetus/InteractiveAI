// SPDX-License-Identifier: MPL-2.0
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Import your theme here
import './PowerGrid/assets/theme.scss'
import './Railway/assets/theme.scss'
import './ATM/assets/theme.scss'

// Import your types here
import type { PowerGrid } from './PowerGrid/types'
import type { Railway } from './Railway/types'
import type { ATM } from './ATM/types'
// Add your entity and config here
// darkMode: use dark mode
export const ENTITIES_CONFIG = {
  PowerGrid: { darkMode: false },
  Railway: {darkMode: false},
  ATM: {darkMode: false}
} as const
Object.freeze(ENTITIES_CONFIG)

// Bind your types here
export type EntitiesTypes = {
  PowerGrid: PowerGrid
  Railway: Railway
  ATM: ATM
}
