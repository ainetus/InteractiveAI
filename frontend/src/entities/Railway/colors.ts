// SPDX-License-Identifier: MPL-2.0
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// One colour per train, by its place in the context's `trains`, the same in every Railway view.
const TRAIN_COLORS = ['#0084d4', '#00b388', '#7b5cd6', '#daaa00', '#e0607e', '#4a4a4a']

export const trainColor = (index: number) => TRAIN_COLORS[index % TRAIN_COLORS.length]
