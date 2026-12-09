// SPDX-License-Identifier: MPL-2.0
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import coverage from '@cypress/code-coverage/task'
import { defineConfig } from 'cypress'

export default defineConfig({
  e2e: {
    specPattern: 'cypress/e2e/**/*.{cy,spec}.{js,jsx,ts,tsx}',
    // railway.cy.ts needs a running platform and Railway simulator (usecases_examples/Railway/README.md
    // §2.3), so it only runs when a deployment is given with CYPRESS_BASE_URL, not on CI's preview server
    excludeSpecPattern: process.env.CYPRESS_BASE_URL ? [] : ['cypress/e2e/railway.cy.ts'],
    baseUrl: 'http://localhost:4173',
    chromeWebSecurity: false,
    // screenshots and a video of every run (gitignored), for the visual checks of the Railway plan
    video: true,
    setupNodeEvents(on, config) {
      coverage(on, config)
      // headless windows default to 1280x720 and cap the viewport of the screenshots
      on('before:browser:launch', (browser, launchOptions) => {
        if (browser.name === 'electron') {
          launchOptions.preferences.width = 1600
          launchOptions.preferences.height = 900
        } else if (browser.family === 'chromium') {
          launchOptions.args.push('--window-size=1600,900')
        }
        return launchOptions
      })

      return config
    }
  }
})
