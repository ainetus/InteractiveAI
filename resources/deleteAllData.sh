#!/bin/bash
# SPDX-License-Identifier: MPL-2.0
#
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.

./deleteServiceData.sh cabcontext localhost
./deleteServiceData.sh cab_event localhost
./deleteServiceData.sh cabhistoric localhost
./deleteAllArchivedCards.sh
./deleteAllCards.sh
./deleteAllSettings.sh