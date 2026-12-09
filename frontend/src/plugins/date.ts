// SPDX-License-Identifier: MPL-2.0
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { format as formatFNS } from 'date-fns'
import { enUS, fr } from 'date-fns/locale'

const LOCALES = { fr, en: enUS }
Object.freeze(LOCALES)

export const format = (date: number | Date, pattern: string) =>
  formatFNS(date, pattern, {
    locale:
      LOCALES[
        (window.navigator.language.split('-')[0] ||
          import.meta.env.VITE_DEFAULT_LOCALE ||
          'en') as keyof typeof LOCALES
      ]
  })
