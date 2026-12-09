// SPDX-License-Identifier: MPL-2.0
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// https://on.cypress.io/api

describe('Check login button', () => {
  it('visits the app root url', () => {
    cy.visit('/')
    cy.get('input[type="text"]').type('admin')
    cy.get('input[type="password"]').type('test')
    cy.contains('button', 'Log in').click()
  })
})
