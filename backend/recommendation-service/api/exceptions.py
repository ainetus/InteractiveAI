# SPDX-License-Identifier: MPL-2.0
#
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.

from apiflask import HTTPError


class InvalidUseCase(HTTPError):
    status_code = 400
    message = 'Use case invalid'


class AgentError(Exception):
    """A recommendation agent could not be reached or gave no valid answer."""
