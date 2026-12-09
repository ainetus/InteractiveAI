# SPDX-License-Identifier: MPL-2.0
#
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.

from api.context_manager.base_context_manager import BaseContextManager


class PowerGridContextManager(BaseContextManager):
    def __init__(self) -> None:
        super().__init__()
        self.use_case = "PowerGrid"
