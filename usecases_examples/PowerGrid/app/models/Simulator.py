import os
import time
from datetime import datetime, timedelta, timezone
import grid2op
from grid2op.Chronics.handlers import PerfectForecastHandler, CSVHandler
from grid2op.Agent import recoPowerlineAgent
from grid2op.Chronics import FromHandlers
from lightsim2grid import LightSimBackend
import numpy as np
import toml
import json
import matplotlib
matplotlib.use('agg')
from app.models.Listener import Listener
from config.config import (logging, set_pause, get_pause_status,
                           rewind_requested, clear_rewind)
from app.models.branching import BranchBook, LoopState, evaluate_horizon
from app.models.recommendation_store import store as recommendation_store
from app.models.utils import (create_observation_image, get_alert_lines, search_chronic_num_from_name,
                   get_curent_lines_in_bad_kpi, get_curent_lines_lost,
                   get_zone_where_alarm_occured, expand_act_from_cab,
                   load_assistant, local_xd_silly, targeted_scenario_act_fixed, generate_graph_html,
                   summarize_action, verify_action_applied, format_verdict_description)

BkClass = LightSimBackend


class Simulator:
    """Class to manage the PowerGrid simulation environment and interactions."""

    def __init__(self, socketio):
        """
        Initialize the Simulator instance.

        Args:
            socketio: The SocketIO instance for real-time communication.
        """
        self.config = {}
        self.env = None
        self.obs = None
        self.act = None
        self.listen = None
        self.local_assistant = None
        self.com = None
        self.agent_reco = None
        self.socketio = socketio
        # Decision points and trials, to go back and try another recommendation
        self.branches = BranchBook()

    def list_scenarios(self):
        """
        List the scenarios (chronics folders) available in the environment.

        Returns:
            list[str]: Sorted scenario names, always including the configured one.
        """
        chronics_dir = os.path.join(self.config.get('env_name', ''), 'chronics')
        try:
            names = [d for d in os.listdir(chronics_dir)
                     if os.path.isdir(os.path.join(chronics_dir, d))]
        except OSError:
            names = []
        current = self.config.get('scenario_name')
        if current and current not in names:
            names.append(current)
        return sorted(names)

    def load_and_edit_config(self, params=None):
        """
        Load and optionally edit the configuration from a TOML file.

        Args:
            params (dict, optional): New parameters to update the configuration.
        """
        config_path = "config/CONFIG.toml"
        self.config = toml.load(config_path)
        if params:
            # Update the configuration file with new parameters
            self.config.update(params)
            with open(config_path, 'w', encoding='utf-8') as config_file:
                toml.dump(self.config, config_file)

    def initialize_simulation(self, com, session):
        """
        Initialize the simulation with configuration parameters.

        Args:
            com: Communication object for interacting with the environment.
            session: Flask session object for storing messages.

        Returns:
            grid2op.Action.BaseAction: Initial action for the simulation.
        """
        if 'message' not in session or not isinstance(session['message'], list):
            session['message'] = []

        forecasts_horizons = [5, 10, 15, 20, 25, 30]
        self.env = grid2op.make(self.config['env_name'],
                                backend=BkClass(),
                                data_feeding_kwargs={
                                    "gridvalueClass": FromHandlers,
                                    "gen_p_handler": CSVHandler("prod_p"),
                                    "load_p_handler": CSVHandler("load_p"),
                                    "gen_v_handler": CSVHandler("prod_v"),
                                    "load_q_handler": CSVHandler("load_q"),
                                    "h_forecast": forecasts_horizons,
                                    "gen_p_for_handler": PerfectForecastHandler(
                                        "prod_p_forecasted"),
                                    "load_p_for_handler": PerfectForecastHandler(
                                        "load_p_forecasted"),
                                    "load_q_for_handler": PerfectForecastHandler(
                                        "load_q_forecasted")})
        self.env.seed(int(self.config['env_seed']))
        id_scenario = search_chronic_num_from_name(
            self.config['scenario_name'], self.env)
        self.env.set_id(id_scenario)  # Scenario choice
        self.obs = self.env.reset()
        logging.info("Loaded scenario: %s \n",
                    self.env.chronics_handler.get_name())
        session['message'].append(f"Loaded scenario: {self.env.chronics_handler.get_name()}")

        assistant_path = self.config['assistant_path']
        assistant_seed = int(self.config['assistant_seed'])
        self.local_assistant = load_assistant(
            assistant_path, assistant_seed, self.env)

        self.agent_reco = recoPowerlineAgent.RecoPowerlineAgent(
            self.env.action_space)
        act = self.agent_reco.act(self.obs, 0)

        # Update simulation parameters
        try:
            scenario_first_step = self.config['scenario_first_step']
            com.push_step = scenario_first_step
        except Exception as e:
            logging.error(e)

        logging.info("Scenario loaded.\n")
        session['message'].append("Scenario loaded.")
        self.listen = Listener(self.obs)
        # A new simulation: no decision point to go back to
        self.branches = BranchBook()
        com.published_log = []
        com.trial_tag = None
        return act

    def run_simulator(self, com):
        """
        Run the PowerGrid simulator.

        This function manages the main simulation loop, handling events, 
        updating observations, and interacting with the InteractiveAI system.

        Args:
            com: Communication object for interacting with the environment.

        Yields:
            str: Status updates and messages for the simulation interface.
        """
        set_pause(False)
        clear_rewind()
        paris_timezone = timezone(timedelta(hours=2))
        date = datetime.now(paris_timezone)
        # date = datetime.now(timezone.utc)
        send_tempo = com.outputs_config['Outputs']['Context']['tempo']
        first_step = self.config['scenario_first_step']
        # The loop's variables, in one object so that a rewind can restore them
        # (see app/models/branching.py). s.pending_cab_act holds a recommendation
        # received from InteractiveAI that is awaiting confirmation that it was
        # actually applied on the next env.step.
        s = LoopState(step_start_security_analysis=self.config['step_start_security_analysis'])

        # Human-readable titles for each possible application verdict.
        verdict_titles = {
            "APPLIED": "Recommendation applied to the grid ✓",
            "NO_OP": "Recommendation was a do-nothing action",
            "NO_EFFECT": "Recommendation applied but grid unchanged",
            "REJECTED": "Recommendation rejected by the grid ✗",
            "OVERRIDDEN": "Recommendation overridden by scenario script ✗",
        }

        while True:
            # Back to the last decision point, asked from InteractiveAI
            if rewind_requested():
                rewound = self.branches.rewind(self, com)
                clear_rewind()
                recommendation_store.pop()
                set_pause(False)
                if rewound is not None:
                    decision, s = rewound
                    logging.info("Rewind: back to the decision point of step %s, trial %s",
                                 decision.step, len(decision.trials) + 1)
                    message = {
                        "div": "message-container",
                        "content": (f"Back to the decision point of step {decision.step}: "
                                    f"trial {len(decision.trials) + 1}")
                    }
                    yield f"data: {json.dumps(message)}\n\n"
                elif s.done:
                    break

            # What a rewind to this step would restore, should it be a decision point
            if com.cab_api_on and self.obs.current_step >= first_step - 1:
                self.branches.take_pre_step_snapshot(self, com, s)

            context_date = date + timedelta(minutes=float(5))*s.step_counter
            img_b64_current = None
            img_b64_forecast = None

            # Correct act value at specific steps
            # to reach the target scenario
            act_fixed, _ = targeted_scenario_act_fixed(self.env, self.obs)
            cab_act_overwritten = False
            if act_fixed is not None:
                # A scripted scenario action takes precedence: if a recommendation
                # was pending, it is being discarded before reaching the grid.
                cab_act_overwritten = s.pending_cab_act is not None
                s.act = act_fixed

            # Snapshot the grid state so we can confirm whether the action that
            # is about to be applied actually takes effect.
            topo_before = self.obs.topo_vect.copy()
            line_status_before = self.obs.line_status.copy()

            # Beginning of step: observation update
            self.obs, _, s.done, info = self.env.step(s.act)
            self.branches.observe(self.obs, s.done)

            # Confirm whether a recommendation received from InteractiveAI was
            # actually applied to the simulation on this step.
            if s.pending_cab_act is not None:
                verdict = verify_action_applied(s.pending_cab_act,
                                                topo_before,
                                                line_status_before,
                                                self.obs,
                                                info,
                                                overwritten=cab_act_overwritten)
                logging.info("InteractiveAI action application check: %s",
                             json.dumps(verdict, default=str))
                verdict_msg = {
                    "title": verdict_titles.get(verdict["status"],
                                                "Recommendation status"),
                    "description": format_verdict_description(verdict),
                }
                yield (f"data: {{\"div\": \"events-div\", \"content\": "
                       f"{json.dumps(verdict_msg)}}}\n\n")
                s.pending_cab_act = None

            # Clear the actions panel
            if self.obs.current_step >= self.config['scenario_first_step'] and s.clear_parade_flag:
                empty_message = {
                    "title": "",
                    "description": ""
                }
                yield f"data: {{\"div\": \"actions-div\", \"content\": {json.dumps(empty_message)}}}\n\n"
                s.clear_parade_flag = False

            if self.obs.current_step >= self.config['scenario_first_step']:
                # Update the interactive graph
                graph_html = generate_graph_html(self.env,
                                    self.obs)
                # print("Contenu du graphique:", graph_html[:200]) 
                self.socketio.emit('update_graph',
                                    {'data': graph_html})
                

            # To handle between "silent mode" and "stream simulation" (with or without InteractiveAI)
            # (The stream simulation starts at step scenario_first_step)
            if self.obs.current_step >= self.config['scenario_first_step']:
                logging.info("Simulation step: %s",
                             self.obs.current_step)
                yield (
                    f"data: {{\"div\": \"status-div\", \"content\": "
                    f"\"Simulation step: {self.obs.current_step}\"}}\n\n"
                )
            elif self.obs.current_step == self.config['scenario_first_step'] - 1:
                print("\n")
                logging.info("The simulator is now connected to InteractiveAI.\n")
                message = {
                    "div": "message-container",
                    "content": "The simulator is now connected to InteractiveAI."
                }
                yield f"data: {json.dumps(message)}\n\n"
                s.silent_mode_msg_trigger = False
            else:
                if s.silent_mode_msg_trigger:
                    logging.info('Status: Scenario running in background.\n'
                                 'The simulator will connect to InteractiveAI from step: %s',
                                 self.config['scenario_first_step'])
                    message = (
                        f"Status: Scenario running in background.\n"
                        f"The simulator will connect to InteractiveAI from step: "
                        f"{self.config['scenario_first_step']} (See configuration parameters)"
                    )
                    yield f"data: {{ \"div\": \"status-div\", \"content\": {json.dumps(message)} }}\n\n"
                    s.silent_mode_msg_trigger = False
                if self.obs.current_step % 50 == 0:
                    print("step",
                          self.obs.current_step, end="",
                          flush=True)
                elif self.obs.current_step % 10 == 0:
                    print(' ... ',
                          end="",
                          flush=True)
                    # time.sleep(config['stepDuration_s']/10)

            # To handle end of event card and event followup
            com.send_issues_ending_online(self.config['stepDuration_s'],
                                          context_date)

            # Forecast events checking
            obs_forecast = None
            f_env = None
            if self.obs.current_step == s.step_start_security_analysis:
                s.step_start_security_analysis = (
                    self.obs.current_step +
                    self.config['refresh_frequency_step']
                )
                # pour dans 15 min (time_step_forecast=3)
                obs_forecast, *_ = self.obs.simulate(self.env.action_space(),
                                                     self.config['time_step_forecast'])
                f_env = obs_forecast._obs_env

            # Added to send context online sequentialy
            if self.obs.current_step >= self.config['scenario_first_step']:
                context_just_sent = False
                if (self.obs.current_step == com.push_step or s.event_resolved_trigger) \
                        and com.cab_api_on:
                    com.push_step = self.obs.current_step + send_tempo
                    img_b64_current = create_observation_image(
                        self.env,
                        self.obs)
                    if img_b64_current:
                        com.send_context_online(self.obs,
                                                self.config['scenario_first_step'],
                                                context_date,
                                                img_b64_current)
                        s.event_resolved_trigger = False
                        context_just_sent = True

            if self.listen.stop_for_issue_state(self.obs,
                                                obs_forecast,
                                                f_env,
                                                self.env._opponent._lines_ids):
                # logging.info("An alarm is raised")

                # The operator will be asked for a recommendation: a decision point
                decision = None
                if ("Overload" in self.listen.current_issues and com.cab_api_on
                        and self.obs.current_step >= first_step):
                    decision = self.branches.open_decision(self.obs.current_step,
                                                           context_date, com)

                # -------------------------------------------------------------------
                if "Overload" in self.listen.current_issues:
                    if self.obs.current_step >= self.config['scenario_first_step']:

                        com.push_step = self.obs.current_step + send_tempo
                        if com.cab_api_on is True and context_just_sent is False:
                            if not img_b64_current:
                                img_b64_current = create_observation_image(self.env,
                                                                           self.obs)
                            if img_b64_current:
                                com.send_context_online(self.obs,
                                                        self.config['scenario_first_step'],
                                                        context_date,
                                                        img_b64_current)
                                context_just_sent = True

                        logging.info("Status: Overload detected on the network")
                        message = {
                            "div": "message-container",
                            "content": "Status: Overload detected on the network"
                        }
                        yield f"data: {json.dumps(message)}\n\n"
                        yield (
                            f"data: {{\"div\": \"events-div\", \"content\": {{ \"title\": "
                            f"\"Status: Overload on line "
                            f"{get_curent_lines_in_bad_kpi(self.obs)}\" , "
                            f"\"description\": \"Overload at "
                            f"{np.round(np.float64(self.obs.rho.max()*100),decimals=1,out=None)}%\""
                            f" }}}}\n\n"
                        )

                        if not img_b64_current:
                            img_b64_current = create_observation_image(self.env,
                                                                       self.obs)
                        com.send_event_online(context_date,
                                              self.config['scenario_first_step'],
                                              self.listen.trigger_kpis(
                                                  self.obs, s.act),
                                              self.obs, self.listen.current_issues,
                                              img_b64_current,
                                              line_name=get_curent_lines_in_bad_kpi(
                                                  self.obs),
                                              case_overload=True)
                        
                    if (self.obs.current_step < self.config['scenario_first_step']) or (com.cab_api_on is False):
                        # Use cached XD_Silly (local)
                        s.act = local_xd_silly(self.obs, self.local_assistant)
                        if com.cab_api_on is False:
                            logging.info("Action: %s", s.act)
                            parade_message = {
                                "title": "Action",
                                "description": f"{str(s.act)}"
                            }
                            yield f"data: {{\"div\": \"actions-div\", \"content\": {json.dumps(parade_message)}}}\n\n"
                            s.clear_parade_flag = True

                    else:
                        # Retrieve actions from InteractiveAI
                        yield from com.get_act_from_api()
                        if rewind_requested():
                            # Handled at the top of the loop
                            continue
                        s.act = expand_act_from_cab(self.env, com.act_dict)
                        act_summary = summarize_action(s.act)
                        logging.info("Action received from InteractiveAI: %s",
                                     json.dumps(act_summary, default=str))
                        # Flag this action so the next env.step can confirm it
                        # was actually applied to the grid.
                        s.pending_cab_act = {
                            "step_issued": int(self.obs.current_step),
                            "summary": act_summary,
                        }
                        # A new trial of this decision point, measured from now on and
                        # over a fixed horizon (on a copy of the grid)
                        self.branches.start_trial(
                            decision,
                            {"act": com.act_dict,
                             "summary": act_summary["text"],
                             "is_do_nothing": bool(act_summary["is_do_nothing"])},
                            com,
                            evaluate_horizon(self.env, s.act, self.agent_reco,
                                             targeted_scenario_act_fixed))
                        parade_message = {
                                "title": "Action",
                                "description": f"{str(s.act)}"
                            }
                        yield f"data: {{\"div\": \"actions-div\", \"content\": {json.dumps(parade_message)}}}\n\n"
                        s.clear_parade_flag = True

                    s.event_resolved_trigger = True

                if "Assistant raised an alarm" in self.listen.current_issues:
                    if self.obs.current_step >= self.config['scenario_first_step']:

                        com.push_step = self.obs.current_step + send_tempo
                        if com.cab_api_on is True and context_just_sent is False:
                            if not img_b64_current:
                                img_b64_current = create_observation_image(self.env,
                                                                           self.obs)
                            if img_b64_current:
                                com.send_context_online(self.obs,
                                                        self.config['scenario_first_step'],
                                                        context_date,
                                                        img_b64_current)
                                context_just_sent = True

                        logging.info("Status: AI agent raised an alarm")
                        yield (
                            "data: {\"div\": \"events-div\", \"content\": "
                            "{ \"title\": \"Status: AI agent raised an alert\", "
                            "\"description\": \"\" } }\n\n"
                        )

                        if not img_b64_current:
                            img_b64_current = create_observation_image(self.env,
                                                                       self.obs)
                        com.send_event_online(context_date,
                                              self.config['scenario_first_step'],
                                              self.listen.trigger_kpis(self.obs, s.act),
                                              self.obs,
                                              self.listen.current_issues,
                                              img_b64_current,
                                              zone=get_zone_where_alarm_occured(
                                                  self.obs),
                                              case_assist_alarm=True)
                        s.event_resolved_trigger = True

                if "Assistant raised an alert" in self.listen.current_issues:
                    if self.obs.current_step >= self.config['scenario_first_step']:

                        com.push_step = self.obs.current_step + send_tempo
                        if com.cab_api_on is True and context_just_sent is False:
                            if not img_b64_current:
                                img_b64_current = create_observation_image(self.env,
                                                                           self.obs)
                            if img_b64_current:
                                com.send_context_online(self.obs,
                                                        self.config['scenario_first_step'],
                                                        context_date,
                                                        img_b64_current)
                                context_just_sent = True

                        logging.info("Status: AI agent raised an alert")
                        yield (
                            "data: {\"div\": \"events-div\", \"content\": "
                            "{ \"title\": \"Status: AI agent raised an alert\", "
                            "\"description\": \"\" } }\n\n"
                        )

                        if not img_b64_current:
                            img_b64_current = create_observation_image(self.env,
                                                                       self.obs)
                        com.send_event_online(context_date,
                                              self.config['scenario_first_step'],
                                              self.listen.trigger_kpis(self.obs, s.act),
                                              self.obs,
                                              self.listen.current_issues,
                                              img_b64_current,
                                              line=get_alert_lines(self.obs),
                                              case_assist_alert=True)
                        s.event_resolved_trigger = True

                if "Anticipation N-1" in self.listen.current_issues:
                    if self.obs.current_step >= self.config['scenario_first_step']:
                        com.push_step = self.obs.current_step + send_tempo
                        if com.cab_api_on is True and context_just_sent is False:
                            if not img_b64_current:
                                img_b64_current = create_observation_image(self.env,
                                                                           self.obs)
                            if img_b64_current:
                                com.send_context_online(self.obs,
                                                        self.config['scenario_first_step'],
                                                        context_date,
                                                        img_b64_current)
                                context_just_sent = True

                        logging.info(
                            "Status: N-1 anticipation event detected")
                        message = {
                            "div": "message-container",
                            "content": "Status: N-1 anticipation event detected"
                        }
                        yield f"data: {json.dumps(message)}\n\n"

                        for x in self.listen.anticipation:
                            logging.info(
                                "N-1 anticipation event for line loss: %s", x)
                            yield (
                                f"data: {{\"div\": \"events-div\", \"content\": "
                                f"{{ \"title\": \"N-1 anticipation event: risk of line loss\", "
                                f"\"description\": \"{x}\"}} }}\n\n"
                            )

                            n_1_line_name = x[0].split(":")[-1]
                            n_1_line_id = self.obs.name_line.tolist().index(n_1_line_name)
                            obs_forecast_n_1, *_ = self.obs.simulate(self.env.action_space({"set_line_status":[(n_1_line_id,-1)]}), self.config['time_step_forecast'])
                            img_b64_forecast = create_observation_image(obs_forecast_n_1._obs_env,
                                                                        obs_forecast_n_1)
                            com.send_event_online(context_date,
                                                  self.config['scenario_first_step'],
                                                  self.listen.trigger_kpis(
                                                      self.obs,
                                                      self.env.action_space()),
                                                  obs_forecast,
                                                  self.listen.current_issues,
                                                  img_b64_forecast,
                                                  line=x,
                                                  duration=self.config['duration_step_forecast'],
                                                  case_anticip=True)
                        s.event_resolved_trigger = True
                        obs_forecast = None

                if "Line lost" in self.listen.current_issues:
                    if self.obs.current_step >= self.config['scenario_first_step']:

                        com.push_step = self.obs.current_step + send_tempo
                        if com.cab_api_on is True and context_just_sent is False:
                            if not img_b64_current:
                                img_b64_current = create_observation_image(self.env,
                                                                           self.obs)
                            if img_b64_current:
                                com.send_context_online(self.obs,
                                                        self.config['scenario_first_step'],
                                                        context_date,
                                                        img_b64_current)
                                context_just_sent = True

                        logging.info("Status: Line loss detected: %s",
                                     get_curent_lines_lost(self.obs))

                        logging.info(
                            "Status: Line lost event detected")
                        message = {
                            "div": "message-container",
                            "content": "Status: Line loss detected"
                        }
                        yield f"data: {json.dumps(message)}\n\n"
                        yield (
                            f"data: {{\"div\": \"events-div\", \"content\": "
                            f"{{ \"title\": \"Status: Line loss detected\" , "
                            f"\"description\": \"{get_curent_lines_lost(self.obs)}\" }}}}\n\n"
                        )

                        if not img_b64_current:
                            img_b64_current = create_observation_image(self.env,
                                                                       self.obs)
                        com.send_event_online(context_date,
                                              self.config['scenario_first_step'],
                                              self.listen.trigger_kpis(
                                                  self.obs, s.act),
                                              self.obs,
                                              self.listen.current_issues,
                                              img_b64_current,
                                              line_name=get_curent_lines_lost(
                                                  self.obs),
                                              case_line_lost=True)
                        s.event_resolved_trigger = True
                # --------------------------------------------------------------------

            # To reconnect lines in the grid any time this agent detect a line disconnection.
            # (This act is ovewriten in case of Oveload and XD_Silly intervene)
            # Not after a game over: the observation has no forecast to simulate on
            if not s.done and s.act == self.env.action_space({}):
                s.act = self.agent_reco.act(self.obs, 0)
                # print("Recopowerline acted. \n")

            # To handle simulator speed
            if self.obs.current_step >= self.config['scenario_first_step']:
                s.step_counter = s.step_counter + 1
                time.sleep(self.config['stepDuration_s'])
                while get_pause_status() and not rewind_requested():
                    yield ": keepalive\n\n"
                    time.sleep(1)

            # Game over or end of the scenario
            if s.done:
                if self.branches.rewind_target() is None:
                    break
                # The operator may still go back and try another recommendation
                logging.info("Simulation over at step %s: waiting for a rewind",
                             self.obs.current_step)
                message = {
                    "div": "message-container",
                    "content": (f"Simulation over at step {self.obs.current_step}. "
                                "Go back to the last decision point from InteractiveAI "
                                "to try another recommendation.")
                }
                yield f"data: {json.dumps(message)}\n\n"
                while not rewind_requested():
                    yield ": keepalive\n\n"
                    time.sleep(1)
