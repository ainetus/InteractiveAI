# SPDX-License-Identifier: MPL-2.0
#
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.

# backend/context-service/resources/Railway/context_manager.py

from api.context_manager.base_context_manager import BaseContextManager

class RailwayContextManager(BaseContextManager):
    def __init__(self):
        super().__init__()
        self.use_case = "Railway"