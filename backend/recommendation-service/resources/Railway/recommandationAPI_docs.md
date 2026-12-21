# Railway recommendation API

Dec 21, 2026 · @Maroua

Documentation of `RailwayManager` (`backend/recommendation-service/resources/Railway/manager.py`, branch `feat/Railway_human_exp` of the InteractiveAI repository), written from the code: `manager.py`, `sncf_recommender.py`, `mockRecommendations.py`, `api/views.py` and `api/schemas.py`.

## Overview

`RailwayManager` is the manager of the **Railway** use case in the recommendation-service. For a given railway event, it returns a ranked list of recommendations with their KPIs.

Recommendations come from a **static catalog** (mock): 10 events with 4 recommendations each, in English and French. No model is called: the chosen mode only decides how the 4 recommendations are **filtered** and **ordered**.

## Endpoints

The manager is called by the service’s generic routes (prefix `/api/v1`):

| Method | Route | Response | Use |
| --- | --- | --- | --- |
| POST | `/api/v1/recommendation` | 201, list of recommendations | Synchronous call |

## Request

JSON body (schema `RecommendationAsk`):

| Field | Type | Use by Railway |
| --- | --- | --- |
| `event` | object | Request parameters (see below) |
| `context` | object | Passed to the SNCF functions but **not used** |
| `cognitive_snapshot` | object | Ignored |
| `agents` | list of strings | Ignored (Railway has a single built-in agent) |

Fields of `event`:

| Field | Type | Default | Role |
| --- | --- | --- | --- |
| `id_event` | integer or string | `"1"` | Event, converted to a string: catalog key `"1"` to `"10"` |
| `mode` | string | `"deontic"` | `basic`, `deontic`, `risk`, `risk_tie_break`; any other value → `basic` |
| `lang` | `"en"` / `"fr"` | `"en"` | Language of titles and descriptions; any other value → `en` |
| `sort_type` | string | `"cost"` | KPI to sort on: `passengers`, `delay`, `cost`, `total_cost` |
| `threshold_value` | number or string | absent | `deontic` mode: highest acceptable KPI value |
| `sort_types` | list of strings | absent | `risk` mode: KPIs in order of importance |
| `tie_breaker` | string | absent | `risk_tie_break` mode: KPI used to break ties |

KPI mapping:

| `sort_type` | KPI field read | Unit |
| --- | --- | --- |
| `passengers` | `nb_impacted_passengers` | impacted passengers |
| `delay` | `delay` | minutes (parsed from `"1h30"`, `"0h50"`…) |
| `cost` | `cost` | cost per impacted passenger |
| `total_cost` | `total_cost` | `cost × nb_impacted_passengers` (events 4 to 10) |

## Ranking modes

All sorts are **ascending**: the lowest KPI value comes first.

The mock-up only exposes three ranking functions: **expert** (`basic`), **threshold** (`deontic`) and **multi-KPI** (`risk`). `risk_tie_break` is available in the API but not in the mock-up.

| Mode | Approach |
| --- | --- |
| `basic` | **Expert**: the expert’s preferred recommendation first |
| `deontic` | **One KPI with a threshold**: keep what stays under the limit, then sort |
| `risk` | **Multiple KPIs**: sort on several KPIs in order of importance |
| `risk_tie_break` | **Two KPIs**: a primary KPI and a tie-breaker |

**`basic`** (function `SNCF_RECO3`): the recommendation flagged `best = "True"` first, the others in catalog order. No parameters.

**`deontic`** (default, function `SNCF_deontic`): keeps the recommendations whose `sort_type` KPI is **less than or equal** to `threshold_value`, then sorts them on that KPI.

- Without `threshold_value`: no filtering, all recommendations are sorted.
- For `delay`: a number of minutes (`90`, `"90"`) or a duration (`"1h30"`, `"00h53"`, `"45min"`).
- For the other KPIs: a number or a numeric string (`200`, `"200"`). Anything else is an error.

**`risk`** (function `SNCF_risk`): sorts all recommendations, without filtering, on a list of KPIs in order of importance: sorted on the first, ties broken by the next, and so on. No weights, only the order. If `sort_types` is absent or empty, uses `[sort_type]` (default `["cost"]`).

**`risk_tie_break`** (function `SNCF_risk_tie_break`): sorts on `sort_type`, ties broken by `tie_breaker`. Without `tie_breaker`, sorts on `sort_type` alone. It is a special case of `risk` with two KPIs.

## Response

List of objects (schema `RecommendationOut`), in ranking order:

| Field | Value returned by Railway |
| --- | --- |
| `title` | Title, in the `lang` language |
| `description` | Description, in the `lang` language |
| `use_case` | `"Railway"` |
| `agent_type` | `"AI"` |
| `actions` | Always `[{}]` (fixed value) |
| `kpis` | `{cost, nb_impacted_passengers, total_cost, delay, best}` |

All values in `kpis` are **strings**: `"78"`, `"1h30"`, `"True"`. The schema fields `agent_id`, `agent_name` and `recommendation_id` are not filled in by `RailwayManager`.

## Examples

Typical request:

```bash
curl -X POST "$HOST/api/v1/recommendation?use_case=Railway" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"event": {"id_event": 4, "mode": "deontic", "sort_type": "delay", "threshold_value": "1h30", "lang": "en"}}'
```

Response (2 of the 4 recommendations have a delay ≤ 1h30):

```json
[
  {
    "title": "Run on sight through the section",
    "description": "Drive through the failed section at reduced speed under the signaller's written authorisation.",
    "use_case": "Railway",
    "agent_type": "AI",
    "actions": [{}],
    "kpis": {"cost": "64", "nb_impacted_passengers": "455", "total_cost": "29120", "delay": "0h50", "best": "True"}
  },
  {
    "title": "Divert via the classic line",
    "description": "Leave the high-speed line at the next junction and run on the classic Tours - Poitiers line.",
    "use_case": "Railway",
    "agent_type": "AI",
    "actions": [{}],
    "kpis": {"cost": "88", "nb_impacted_passengers": "455", "total_cost": "40040", "delay": "1h10", "best": "False"}
  }
]
```

Other request bodies (only `event` changes):

| `event` | Resulting order |
| --- | --- |
| `{"id_event": 5, "mode": "risk", "sort_types": ["delay", "cost"]}` | Single-line working (0h25) → Transfer passengers (0h40) → Clear the track (0h45) → Reverse to Chatellerault (0h55) |
| `{"id_event": 6, "mode": "basic"}` | Run at 160 km/h (best) → then catalog order |
