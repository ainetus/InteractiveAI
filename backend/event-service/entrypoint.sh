#!/bin/bash
# SPDX-License-Identifier: MPL-2.0
#
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.

# export CARDS_PUBLICATION_SERVICE="http://cards-publication:8080"
# export GATEWAY_SERVICE="http://web-ui:80"
#flask db init
# flask db migrate -m "Initial migration."
# flask db upgrade
flask run --host=0.0.0.0 --reload
