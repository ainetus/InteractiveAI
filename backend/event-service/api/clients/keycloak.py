# SPDX-License-Identifier: MPL-2.0
#
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.

import requests
from settings import GATEWAY_SERVICE

class KeycloakClient:
    def __init__(self) -> None:
        self.base_url = GATEWAY_SERVICE

    def login(self):
        url = f"{self.base_url}/auth/token"

        payload = 'grant_type=password&username=publisher_test&password=test&clientId=opfab-client'
        headers = {
            'Content-Type': 'application/x-www-form-urlencoded'
        }

        response = requests.request("POST", url, headers=headers, data=payload)
        response.raise_for_status()

        return response.json()
