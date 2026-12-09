#!/bin/bash
# SPDX-License-Identifier: MPL-2.0
#
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.

cd "$(dirname "${BASH_SOURCE[0]}")"

servicename=$1
url=$2

if [ -z $url ]; then
    url="https://demo.interactiveai.irt-systemx.fr" #urt="https://frontend.cab-dev.irtsystemx.org"
fi

if [ -z $servicename ]; then
    echo "Usage : deleteServiceData servicename cab_url"
else
    source ./getTokenKube.sh "admin" $url
    echo "Sending delete request to $url/$servicename/api/v1/delete_all_data"
    curl -X DELETE $url/$servicename/api/v1/delete_all_data -H "Content-type:application/json" -H "Authorization:Bearer $token" -v
    echo ""
fi
