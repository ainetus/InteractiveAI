# SPDX-License-Identifier: MPL-2.0
#
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.

import logging

logging.basicConfig(level=logging.INFO,
                    format='%(asctime)s - %(levelname)s - %(message)s')
IS_PAUSED = False

def set_pause(state: bool):
    """
    Sets the pause state of the simulation.

    Args:
        state: True to pause, False to resume.
    """
    global IS_PAUSED
    IS_PAUSED = state

def get_pause_status():
    """
    Retrieve the current pause status of the simulation.
    Returns:
        bool: The current pause status.
              True if the simulation is paused, False otherwise.
    """
    global IS_PAUSED
    return IS_PAUSED