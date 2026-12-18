# SPDX-License-Identifier: MPL-2.0
#
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.

"""RailwayManager: the scripted simulator's decisions from recommendations.json, the catalog for
every other event (unchanged)."""

import json

import pytest
import requests
from resources.Railway.manager import SCENARIO_RECOMMENDATIONS_FILE, RailwayManager


def ask(**event):
    return RailwayManager().get_recommendation({"event": event, "context": {}})


def entry(key):
    with open(SCENARIO_RECOMMENDATIONS_FILE, encoding="utf-8") as f:
        return json.load(f)[key]


def test_decision_of_the_simulator_gets_its_entry():
    recos = ask(scenario_id="scenario3", decision_index=0, run_mode="colearning", mode=None)
    assert recos == entry("scenario3/0/colearning")
    assert recos[0]["actions"][0]["scenario_id"] == "scenario3"


def test_both_modes_have_their_own_entry():
    recommendation = ask(scenario_id="scenario1", decision_index=0, run_mode="recommendation")
    colearning = ask(scenario_id="scenario1", decision_index=0, run_mode="colearning")
    assert [r["title"] for r in recommendation] == [
        "S 18 Vorfahrt — S 17 und IC 3 warten",
        "IC 3 Vorfahrt — S 17 folgt nach 5, S 18 wartet",
        "S 17 Vorfahrt — S 18 wartet, IC 3 wartet",
    ]
    # computed by the simulator (usecases_examples/Railway/compute_kpis.py, F-21)
    assert recommendation[1]["kpis"] == {"delay": "10", "delay:S 17": "1", "delay:S 18": "9",
                                         "delay:IC 3": "0", "energy": "144"}
    assert colearning != recommendation and any("train" in r["actions"][0] for r in colearning if r["actions"])


def test_card_without_decision_or_unknown_key_gets_nothing():
    assert ask(scenario_id="scenario1", decision_index=None, run_mode="recommendation") == []
    assert ask(scenario_id="scenario9", decision_index=0, run_mode="recommendation") == []
    assert ask(scenario_id="scenario1", decision_index=0) == []


def test_events_without_scenario_id_still_get_the_catalog():
    recos = ask(id_event="1", event_type="INFRASTRUCTURE", mode="basic")
    assert recos and all(r["use_case"] == "Railway" for r in recos)


# ── the plans of an agent (A3S) at a decision ─────────────────────────────

A3S = "http://a3s/api/v1/recommendation"


def plan(branch, titles_steps, delay):
    """A3S's answer for one plan: one entry per step."""
    n = len(titles_steps)
    return [{"title": f"S 18 waits {branch} steps_step_{k}", "description": "All trains arrive.",
             "use_case": "Railway", "agent_type": "IA", "branch_index": branch, "step": k,
             "done": k == n, "env_timestep": 40 + k, "actions": [{"Train_0": a, "Train_1": 4}],
             "kpis": {"delay": delay if k == n else 0, "energy": 100 + k}}
            for k, a in enumerate(titles_steps, 1)]


def decision(step=40, run_mode="recommendation", scenario="scenario1"):
    """The request of the page at scenario 1's decision (step 40), its context at `step`."""
    return {
        "event": {"scenario_id": "scenario1", "decision_index": 0, "timestep": 40, "run_mode": run_mode},
        "context": {"scenario": {"id": scenario}, "environment_state": {
            "serializer": "flatland_replay_v1",
            "state": {"actions": [[2, 2]] * step, "max_episode_steps": 280}}},
    }


@pytest.fixture
def a3s(monkeypatch):
    """Sets the agent up and records what it is asked; its answer is a3s.answer."""
    class Agent:
        asked, answer = [], plan(0, [2, 2, 1], 5) + plan(1, [4, 2], 7)

    def post(url, params, json, timeout):
        Agent.asked.append((url, params, json))
        if isinstance(Agent.answer, Exception):
            raise Agent.answer
        response = requests.Response()
        response.status_code = 200
        response.json = lambda: Agent.answer
        return response

    monkeypatch.setenv("RAILWAY_AGENT_API_URL", A3S)
    monkeypatch.setattr("resources.Railway.a3s_agent.requests.post", post)
    return Agent


def test_agent_plans_the_decision(a3s):
    recos = RailwayManager().get_recommendation(decision())
    url, params, asked = a3s.asked[0]
    assert (url, params) == (A3S, {"use_case": "Railway"})
    assert asked["options"]["n_steps"] == 240                       # to the end of the episode
    assert [r["title"] for r in recos] == ["S 18 waits 0 steps", "S 18 waits 1 steps"]
    assert recos[0]["kpis"] == {"delay": "5", "energy": "103"}      # of the last step, as strings
    assert recos[0]["kpi_projection"] == [                          # of every step, by the run's clock
        {"step": 41, "kpis": {"delay": 0, "energy": 101}},
        {"step": 42, "kpis": {"delay": 0, "energy": 102}},
        {"step": 43, "kpis": {"delay": 5, "energy": 103}}]
    assert recos[0]["actions"] == [{
        "scenario_id": "scenario1", "decision_index": 0, "label": "S 18 waits 0 steps",
        "from_step": 40, "kpis": {"delay": 5, "energy": 103},
        "scripted_actions": {"Train_0": [2, 2, 1], "Train_1": [4, 4, 4]}}]


def test_agent_is_not_asked_for_another_step_or_run(a3s):
    scripted = entry("scenario1/0/recommendation")
    assert RailwayManager().get_recommendation(decision(step=38)) == scripted
    assert RailwayManager().get_recommendation(decision(scenario="scenario2")) == scripted
    assert a3s.asked == []


def test_colearning_keeps_its_entry(a3s):
    recos = RailwayManager().get_recommendation(decision(run_mode="colearning"))
    assert recos == entry("scenario1/0/colearning") and a3s.asked == []


@pytest.mark.parametrize("answer", [
    [], requests.ConnectionError("down"), {"message": "not a list"}, [{"title": "not a plan"}]])
def test_scripted_options_without_a_plan(a3s, answer):
    a3s.answer = answer
    assert RailwayManager().get_recommendation(decision()) == entry("scenario1/0/recommendation")


def test_scripted_options_for_a_context_the_agent_cannot_use(a3s):
    request = decision()
    del request["context"]["environment_state"]["state"]["max_episode_steps"]
    assert RailwayManager().get_recommendation(request) == entry("scenario1/0/recommendation")
