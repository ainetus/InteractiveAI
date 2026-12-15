# SPDX-License-Identifier: MPL-2.0
#
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.

# backend/recommendation-service/resources/Railway/a3s_agent.py
"""
Asks an A3S (agent-as-a-service) for plans at a decision of the Railway simulator.

A3S rebuilds the run from the context's environment_state, lets its agent drive all trains to the
end of the episode, once per plan, and answers with one entry per plan (branch_index) and step. The
last entry of a plan holds the KPIs of its outcome; the actions of all its entries are the plan, and
their KPIs its projection, for the page's chart.
"""
import os

import requests

from api.exceptions import AgentError

import logging

logger = logging.getLogger(__name__)

# Plans to ask for: as many as fit next to each other on the recommendation panel
MAX_PLANS = 3
# Seconds A3S has to answer; it rolls about ten plans out. Keep it under the dev stack gateway's
# 60 s (and nginx's 120 s), so that the scripted options still get through when it does not answer.
TIMEOUT = 50


def agent_url():
    """The agent's URL (RAILWAY_AGENT_API_URL), "" when no agent is set up."""
    return os.environ.get("RAILWAY_AGENT_API_URL", "")


def ask_a3s(event_data, context_data):
    """
    The agent's plans for the open decision, as recommendations for the platform.

    Args:
        event_data (dict): The decision card's metadata
        context_data (dict): The Railway context, with its environment_state

    Returns:
        list[dict]: One recommendation per plan, best first

    Raises:
        AgentError: A3S failed, has no plan, or the context is not the decision's
    """
    environment = context_data.get("environment_state") or {}
    state = environment.get("state") or {}
    step = len(state.get("actions") or [])
    scenario_id = (context_data.get("scenario") or {}).get("id")
    # A plan for another step or run would be driven from the wrong positions
    if scenario_id != event_data["scenario_id"] or step != event_data.get("timestep"):
        raise AgentError(
            f"the context is {scenario_id} at step {step}, the decision is "
            f"{event_data['scenario_id']} at step {event_data.get('timestep')}"
        )
    payload = {
        "event": event_data,
        "context": {"environment_state": environment},
        "options": {
            "max_recommendations": MAX_PLANS,
            "n_steps": int(state["max_episode_steps"]) - step,
        },
    }
    try:
        response = requests.post(
            agent_url(),
            params={"use_case": "Railway"},
            json=payload,
            timeout=TIMEOUT,
        )
        response.raise_for_status()
        entries = response.json()
    except (requests.RequestException, ValueError) as e:
        raise AgentError(str(e)) from e
    plans = {}
    for entry in entries:
        plans.setdefault(entry["branch_index"], []).append(entry)
    if not plans:
        raise AgentError("no plan brings every train to its target")
    logger.info(f"Railway recommendation — {len(plans)} plan(s) from A3S")
    return [_recommendation(steps, event_data, step) for _, steps in sorted(plans.items())]


def _recommendation(steps, event_data, from_step):
    """One plan's entries as one recommendation; its action is what the simulator plays back."""
    first, last = steps[0], steps[-1]
    title = first["title"].removesuffix(f"_step_{first['step']}")
    return {
        "title": title,
        "description": last["description"],
        "use_case": "Railway",
        "agent_type": first["agent_type"],
        "kpis": {key: str(value) for key, value in last["kpis"].items()},
        "kpi_projection": [
            {"step": entry["env_timestep"], "kpis": entry["kpis"]} for entry in steps
        ],
        "actions": [{
            "scenario_id": event_data["scenario_id"],
            "decision_index": event_data["decision_index"],
            "label": title,
            "from_step": from_step,
            "scripted_actions": {
                train: [entry["actions"][0][train] for entry in steps]
                for train in first["actions"][0]
            },
            "kpis": last["kpis"],
        }],
    }
