"""Going back to the last decision point to try another recommendation.

At a decision point the simulation waits for the operator's recommendation. Once
it is applied the simulation goes on - a *trial*. The operator can then ask to
go back (POST /api/v1/rewind): the simulation returns to the decision point, the
events published since are marked "abandoned" in InteractiveAI, and the incident
comes back for another trial. Every trial is measured so that they can be
compared afterwards (GET /api/v1/trials).

How: before every step the loop snapshots its whole state (grid, loop variables,
listener, communication). When that step turns out to be a decision point, its
snapshot becomes the decision's checkpoint. Going back restores the checkpoint
and replays the step: Grid2Op is deterministic (the opponent's random attacks
included, their generator is copied with the environment), so the replay raises
the same incident, republishes it and waits for the operator again.

Only the last decision point where a recommendation was applied can be gone back
to; an earlier one is final once a later decision has been made.
"""
import copy
import threading
from dataclasses import dataclass, field
from datetime import datetime, timezone

import numpy as np

# Fixed horizon on which every trial is also evaluated, so that trials of
# different lengths (the operator goes back whenever they want) compare fairly:
# 24 steps of 5 min = 2 h.
HORIZON_STEPS = 24


@dataclass
class LoopState:
    """The simulation loop's own variables (see Simulator.run_simulator)."""
    step_start_security_analysis: int
    event_resolved_trigger: bool = True
    done: bool = False
    silent_mode_msg_trigger: bool = True
    step_counter: int = 0
    clear_parade_flag: bool = False
    # Recommendation applied on the next env.step, awaiting confirmation
    pending_cab_act: dict = None
    # Action of the next env.step
    act: object = None

    def copy(self):
        state = copy.copy(self)
        state.pending_cab_act = copy.deepcopy(self.pending_cab_act)
        state.act = self.act.copy() if self.act is not None else None
        return state


class Snapshot:
    """Everything the loop needs to replay a step: taken before env.step."""

    def __init__(self, simu, com, state):
        self.env = simu.env.copy()
        self.state = state.copy()
        self.listen = copy.deepcopy(simu.listen)
        self.com = com.branch_state()

    def restore(self, simu, com):
        """Puts the simulation back in this state; can be done several times."""
        simu.env = self.env.copy()
        simu.obs = simu.env.get_obs()
        simu.listen = copy.deepcopy(self.listen)
        com.restore_branch_state(self.com)
        return self.state.copy()


class Metrics:
    """What happened to the grid over a trial (or over the fixed horizon)."""

    def __init__(self):
        self.steps = 0
        self.max_rho = 0.0
        self.overload_steps = 0
        self.max_lines_disconnected = 0
        self.game_over = False
        self.game_over_step = None
        self.last_step = None

    def observe(self, obs, done):
        self.steps += 1
        self.last_step = int(obs.current_step)
        if done:
            # The observation after a game over holds no meaningful flows
            self.game_over = True
            self.game_over_step = int(obs.current_step)
            return
        rho = float(np.max(obs.rho))
        self.max_rho = max(self.max_rho, rho)
        if rho >= 1.0:
            self.overload_steps += 1
        self.max_lines_disconnected = max(self.max_lines_disconnected,
                                          int(np.sum(~obs.line_status)))

    def to_dict(self):
        return {
            "steps": self.steps,
            "max_rho": round(self.max_rho, 4),
            "overload_steps": self.overload_steps,
            "max_lines_disconnected": self.max_lines_disconnected,
            "game_over": self.game_over,
            "game_over_step": self.game_over_step,
            "last_step": self.last_step,
        }


def evaluate_horizon(env, first_act, agent_reco, scripted_act, horizon=HORIZON_STEPS):
    """Plays the recommendation on a copy of the grid for `horizon` steps.

    After it, the grid is left to the automatic policy of the simulation loop:
    the scenario's scripted actions, otherwise line reconnection. No operator
    decides in between, so every trial is measured the same way.
    """
    env = env.copy()
    obs = env.get_obs()
    metrics = Metrics()
    noop = env.action_space({})
    act = first_act
    if act == noop:
        act = agent_reco.act(obs, 0)
    for _ in range(horizon):
        fixed, _ = scripted_act(env, obs)
        if fixed is not None:
            act = fixed
        obs, _, done, _ = env.step(act)
        metrics.observe(obs, done)
        if done:
            break
        act = agent_reco.act(obs, 0)
    return metrics


@dataclass
class Trial:
    number: int
    recommendation: dict
    applied_at: str
    start_published: int
    horizon: dict
    branch: Metrics = field(default_factory=Metrics)
    # running, rewind, next_decision
    ended_by: str = "running"
    incidents: int = 0

    def to_dict(self):
        return {
            "trial": self.number,
            "recommendation": self.recommendation,
            "applied_at": self.applied_at,
            "ended_by": self.ended_by,
            "incidents": self.incidents,
            "branch": self.branch.to_dict(),
            "horizon": self.horizon,
        }


@dataclass
class Decision:
    """A decision point: the step at which the operator was asked to choose."""
    number: int
    step: int
    context_date: str
    checkpoint: Snapshot
    trigger: list = field(default_factory=list)
    trials: list = field(default_factory=list)
    # open (waiting for a recommendation), decided, final, discarded
    status: str = "open"

    def to_dict(self):
        return {
            "decision": self.number,
            "step": self.step,
            "context_date": self.context_date,
            "trigger": self.trigger,
            "status": self.status,
            "trials": [trial.to_dict() for trial in self.trials],
        }


class BranchBook:
    """Decision points and their trials. Shared by the loop and the HTTP routes."""

    def __init__(self):
        self._lock = threading.RLock()
        self.decisions = []
        # Snapshot taken before the current step, promoted if it is a decision point
        self.pre_step = None
        # Set while replaying a rewound decision: its step, to reuse the decision
        self.replaying = None

    # ----- loop side -------------------------------------------------------
    def take_pre_step_snapshot(self, simu, com, state):
        self.pre_step = Snapshot(simu, com, state)

    def open_decision(self, step, context_date, com):
        """The current step is a decision point: reuse it when replaying, or create it.

        Tags what the communication publishes from now on with the trial to come.
        """
        with self._lock:
            replayed = (self.replaying is not None and self.decisions
                        and self.decisions[-1].step == step == self.replaying)
            self.replaying = None
            if replayed:
                decision = self.decisions[-1]
                decision.status = "open"
            else:
                decision = Decision(number=len(self.decisions) + 1,
                                    step=int(step),
                                    context_date=str(context_date),
                                    checkpoint=self.pre_step)
                self.decisions.append(decision)
            com.trial_tag = {"decision_step": decision.step,
                             "trial": len(decision.trials) + 1}
            return decision

    def start_trial(self, decision, recommendation, com, horizon):
        """The operator's recommendation is applied: a new trial begins."""
        with self._lock:
            # The previous decision cannot be gone back to any more: its trial is kept
            for previous in self.decisions[:-1]:
                if previous.status == "decided":
                    self._end_trial(previous, "next_decision", com)
                    previous.status = "final"
            published = com.published_log[decision.checkpoint.com["published"]:]
            if not decision.trigger:
                decision.trigger = list(dict.fromkeys(
                    entry["payload"]["title"] for entry in published))
            decision.trials.append(Trial(
                number=len(decision.trials) + 1,
                recommendation=recommendation,
                applied_at=datetime.now(timezone.utc).isoformat(),
                start_published=len(com.published_log),
                horizon=horizon.to_dict()))
            decision.status = "decided"

    def observe(self, obs, done):
        """After each step: measures the running trial, if any."""
        with self._lock:
            trial = self._running_trial()
            if trial is not None:
                trial.branch.observe(obs, done)

    def rewind_target(self):
        """The decision point a rewind would go back to, if any."""
        with self._lock:
            for decision in reversed(self.decisions):
                if decision.status == "decided":
                    # No checkpoint (snapshots were off): nothing to go back to
                    return decision if decision.checkpoint is not None else None
                if decision.status != "open":
                    return None
            return None

    def rewind(self, simu, com):
        """Goes back to the last decided decision point. Returns it, or None."""
        with self._lock:
            target = self.rewind_target()
            if target is None:
                return None
            # A later decision still waiting for the operator is dropped
            while self.decisions[-1] is not target:
                self.decisions.pop().status = "discarded"
            self._end_trial(target, "rewind", com)
            abandoned = com.published_log[target.checkpoint.com["published"]:]
            com.mark_abandoned(abandoned)
            state = target.checkpoint.restore(simu, com)
            target.status = "open"
            self.replaying = target.step
            return target, state

    # ----- HTTP side --------------------------------------------------------
    def status(self):
        with self._lock:
            target = self.rewind_target()
            return {
                "available": target is not None,
                "decision": None if target is None else {
                    "decision": target.number,
                    "step": target.step,
                    "context_date": target.context_date,
                    "trigger": target.trigger,
                    "trials": len(target.trials),
                },
            }

    def to_dict(self):
        with self._lock:
            return {"horizon_steps": HORIZON_STEPS,
                    "decisions": [decision.to_dict() for decision in self.decisions
                                  if decision.trials]}

    # ----- internals ----------------------------------------------------------
    def _running_trial(self):
        for decision in reversed(self.decisions):
            if decision.trials and decision.trials[-1].ended_by == "running":
                return decision.trials[-1]
        return None

    @staticmethod
    def _end_trial(decision, reason, com):
        trial = decision.trials[-1] if decision.trials else None
        if trial is None or trial.ended_by != "running":
            return
        trial.ended_by = reason
        trial.incidents = len({entry["id_event"] for entry in
                               com.published_log[trial.start_published:]})
