# SPDX-License-Identifier: MPL-2.0
#
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.

import requests
import json
from settings import HISTORIC_SERVICE


class HistoricClient:
    def __init__(self) -> None:
        self.base_url = HISTORIC_SERVICE

    def create_trace(self, event_data):
        url = f"{self.base_url}/api/v1/traces"
        payload = json.dumps(
            {
                "data": event_data,
                "step": "EVENT",
                "use_case": event_data["use_case"],
                "date": event_data.get("start_date"),
            }
        )
        headers = {"Content-Type": "application/json"}

        response = requests.request("POST", url, headers=headers, data=payload)
        response.raise_for_status()
