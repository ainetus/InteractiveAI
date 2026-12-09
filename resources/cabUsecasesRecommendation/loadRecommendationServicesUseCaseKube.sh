# SPDX-License-Identifier: MPL-2.0
#
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.

cd "$(dirname "${BASH_SOURCE[0]}")"
echo "Load recommendation usecases on Kube cluster##########################################"
 ./createRecommendationUsecaseKube.sh PowerGridRecommendationUC $1
 ./createRecommendationUsecaseKube.sh ATMRecommendationUC $1
 ./createRecommendationUsecaseKube.sh RailwayRecommendationUC $1