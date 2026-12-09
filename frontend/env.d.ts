// SPDX-License-Identifier: MPL-2.0
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API: string
  readonly VITE_DEFAULT_LOCALE: string
  readonly VITE_FALLBACK_LOCALE: string
  readonly VITE_POWERGRID_SIMU: string
  readonly VITE_RAILWAY_SIMU: string
  readonly VITE_ATM_SIMU: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
