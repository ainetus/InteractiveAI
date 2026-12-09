# SPDX-License-Identifier: MPL-2.0
#
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.

from flask_sqlalchemy import SQLAlchemy

db = SQLAlchemy()


class FeedbackModel(db.Model):
    id_feedback = db.Column(db.String, primary_key=True)
    event_id = db.Column(db.String(255))
    context_id = db.Column(db.String(255))
    recommandation = db.Column(db.JSON)
    feedback = db.Column(db.Boolean)
    feedback_date = db.Column(db.DateTime)
    use_case = db.Column(db.String(10))
