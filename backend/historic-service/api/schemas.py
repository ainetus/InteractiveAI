# SPDX-License-Identifier: MPL-2.0
#
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.

from apiflask import Schema
from apiflask.fields import DateTime, Dict, String
from apiflask.validators import OneOf


class TraceIn(Schema):
    use_case = String(required=True)
    step = String(
        required=True,
        validate=OneOf(["EVENT", "ASKFORHELP", "SOLUTION", "AWARD"]),
    )
    date = DateTime(format="iso")
    data = Dict()


class TraceOut(Schema):
    id_trace = String()
    use_case = String(required=True)
    step = String(
        required=True,
        validate=OneOf(["EVENT", "ASKFORHELP", "SOLUTION", "AWARD"]),
    )
    date = DateTime(format="iso")
    data = Dict()
