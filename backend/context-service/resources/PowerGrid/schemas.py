# SPDX-License-Identifier: MPL-2.0
#
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.

from api.schemas import MetadataSchema
from apiflask.fields import Dict, String


class MetadataSchemaPowerGrid(MetadataSchema):
    topology = String(allow_none=False)
    observation = Dict(allow_none=False)
    # Serialized environment state, so agents can rebuild it by replay. Optional.
    environment_state = Dict(allow_none=True, required=False)
