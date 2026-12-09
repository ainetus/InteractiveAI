# SPDX-License-Identifier: MPL-2.0
#
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.

from flask_sqlalchemy import SQLAlchemy

db = SQLAlchemy()


class TraceModel(db.Model):
    id_trace = db.Column(db.String, primary_key=True)
    use_case = db.Column(db.String(10))
    step = db.Column(db.String(10))
    date = db.Column(db.DateTime)
    data = db.Column(db.PickleType)
