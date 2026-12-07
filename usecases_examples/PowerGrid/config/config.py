import logging
import threading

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

# Set by POST /api/v1/rewind (request thread), cleared by the simulation loop once
# it has gone back to the last decision point. An Event, not a bare global: the
# two sides run in different threads.
_REWIND_REQUESTED = threading.Event()


def request_rewind():
    """Asks the simulation loop to go back to the last decision point."""
    _REWIND_REQUESTED.set()


def rewind_requested():
    """True while a rewind is waiting to be carried out by the simulation loop."""
    return _REWIND_REQUESTED.is_set()


def clear_rewind():
    """Called by the simulation loop once the rewind is done."""
    _REWIND_REQUESTED.clear()
