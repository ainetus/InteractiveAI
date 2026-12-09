// SPDX-License-Identifier: MPL-2.0
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

export default {
  '*.{vue,ts,js,jsx,cjs,mjs,tsx,cts,mts}': ['eslint --fix', 'prettier --write'],
  '*.{css,scss,json,html,yml,md}': 'prettier --write',
  '*.svg': 'svgo --multipass'
}
