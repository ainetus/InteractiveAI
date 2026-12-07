from apiflask.fields import (
    Float,
    Integer,
    String,
    Dict
)
from apiflask.validators import OneOf
from api.schemas import MetadataSchema


class MetadataSchemaPowerGrid(MetadataSchema):
    event_type = String(
        required=True,
        validate=OneOf(["KPI", "anticipation", "agent", "consignation"]),
    )
    creation_date = String()
    zone = String(validate=OneOf(["Est", "Ouest", "Centre"]))
    line = String(required=True)
    flux = Float()
    kpis = Dict(required=True)
    event_context = String()
    # Set by the simulator when the operator can go back to a decision point and
    # try another recommendation: the decision point's step, the trial the event
    # belongs to, and "abandoned" once the operator went back from its branch
    decision_step = Integer()
    trial = Integer()
    branch_status = String(validate=OneOf(["abandoned"]))
