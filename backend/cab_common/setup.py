# SPDX-License-Identifier: MPL-2.0
#
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.

from setuptools import setup

setup(
    name="cab_common",
    version="0.1.0",
    license="MPL-2.0",
    packages=["cab_common_auth"],
    install_requires=[
        "python-keycloak",
    ],
)
