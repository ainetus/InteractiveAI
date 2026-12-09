# SPDX-License-Identifier: MPL-2.0
#
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.

cd "$(dirname "${BASH_SOURCE[0]}")"

 ./createRecommendationUsecase.sh PowerGridRecommendationUC $1
 ./createRecommendationUsecase.sh ATMRecommendationUC $1
 ./createRecommendationUsecase.sh RailwayRecommendationUC $1