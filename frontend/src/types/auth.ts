// SPDX-License-Identifier: MPL-2.0
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

export type LoginResponse = {
  access_token: string
  expires_in: number
  refresh_expires_in: number
  refresh_token: string
  token_type: string
  'not-before-policy': number
  session_state: string
  scope: string
}

export type UserResponse = {
  userData: {
    login: string
    firstName: null | string
    lastName: null | string
    entities: string[]
    authorizedIPAddresses: string[]
    groups: string[]
  }
  computedPerimeters: string[]
  processesStatesNotNotified: any
}
