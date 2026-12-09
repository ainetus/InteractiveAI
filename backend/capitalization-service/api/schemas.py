# SPDX-License-Identifier: MPL-2.0
#
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.

from apiflask import Schema
from apiflask.fields import DateTime, Dict, String, Boolean


class FeedbackIn(Schema):
    event_id = String(required=True)
    context_id = String()
    recommandation = Dict()
    feedback = Boolean()
    feedback_date = DateTime(format="iso")
    use_case = String(required=True)


class FeedbackOut(Schema):
    id_feedback = String()
    event_id = String()
    context_id = String()
    recommandation = Dict()
    feedback = Boolean()
    feedback_date = DateTime(format="iso")
    use_case = String()
