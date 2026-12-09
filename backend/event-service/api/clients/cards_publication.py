# SPDX-License-Identifier: MPL-2.0
#
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.

import requests
import json
from settings import CARDS_PUBLICATION_SERVICE, logger


class CardPubClient:
    def __init__(self) -> None:
        self.base_url = CARDS_PUBLICATION_SERVICE

    def create_card(self, card_payload):
        url = f"{self.base_url}/cards"
        payload = json.dumps(card_payload)
        headers = {"Content-Type": "application/json"}

        response = requests.request("POST", url, headers=headers, data=payload)
        logger.info(response.status_code)
        response.raise_for_status()
        return json.loads(response.text)

    def delete_card(self, card_id):
        url = f"{self.base_url}/cards/{card_id}"
        headers = {"Content-Type": "application/json"}

        response = requests.request("DELETE", url, headers=headers)
        logger.info(response.status_code)
        response.raise_for_status()

