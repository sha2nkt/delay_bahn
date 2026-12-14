"""A train cut back to start or end mid-run still calls at the stop where it
now starts or ends. ICE 729 on 2026-12-13 (Essen - München) began at Düsseldorf:
IRIS cancelled its arrival there and kept the departure, at 18:52 from platform
19, and the stop was read as cancelled. The records are IRIS's own, trimmed."""
import asyncio
import xml.etree.ElementTree as ET
from datetime import datetime

import pytest

from app import live_delays

TRIP = "5324821628306728469-2612131751"
ESSEN, DUESSELDORF = "08000098", "08000085"

PLAN = {
    ESSEN: f'<timetable><s id="{TRIP}-1"><tl c="ICE" n="729"/><dp pt="2612131751" pp="2"/></s></timetable>',
    DUESSELDORF: f'<timetable><s id="{TRIP}-3"><tl c="ICE" n="729"/>'
                 '<ar pt="2612131819" pp="15"/><dp pt="2612131822" pp="15"/></s></timetable>',
}
FCHG = {
    ESSEN: f'<timetable><s id="{TRIP}-1" eva="8000098"><dp cs="c" clt="2612131557"/></s></timetable>',
    DUESSELDORF: f'<timetable><s id="{TRIP}-3" eva="8000085">'
                 '<ar pp="15" pt="2612131819" cs="c" clt="2612131557"/>'
                 '<dp cp="19" pp="15" ct="2612131852" pt="2612131822"/></s></timetable>',
}
# the reverse: the train ends here, the arrival runs and the departure is off
ENDS_HERE = (f'<timetable><s id="{TRIP}-3" eva="8000085">'
             '<ar ct="2612131849" pt="2612131819"/><dp cs="c" clt="2612131557"/></s></timetable>')

ARRIVAL = datetime(2026, 12, 13, 18, 19)
DEPARTURE = datetime(2026, 12, 13, 18, 22)


@pytest.fixture
def iris(monkeypatch):
    """The plan hours and change feeds above, as the cache would hold them."""
    fchg = dict(FCHG)

    async def get_xml(path):
        kind, eva = path.strip("/").split("/")[:2]
        return ET.fromstring((PLAN if kind == "plan" else fchg)[eva])

    monkeypatch.setattr(live_delays, "_get_xml", get_xml)
    monkeypatch.setattr(live_delays, "configured", lambda: True)

    def ready(key):
        if key[0] == "fchg":
            return asyncio.run(live_delays._fetch_fchg(key[1])) if key[1] in fchg else None
        return asyncio.run(live_delays._fetch_plan(key[1], key[2], key[3])) if key[1] in PLAN else None

    monkeypatch.setattr(live_delays, "_ready", ready)
    monkeypatch.setattr(live_delays, "fetched_at", lambda key: 0.0)
    return fchg


def test_a_stop_the_train_starts_from_is_not_cancelled(iris):
    live = live_delays.stop_live("729", DUESSELDORF, ARRIVAL, DEPARTURE)
    assert live["cancelled"] is False
    assert live["arrivalCancelled"] is True and live["departureCancelled"] is False
    assert live["departure"] == datetime(2026, 12, 13, 18, 52)
    assert live["platform"] == "19"


def test_a_stop_with_every_event_cancelled_is_cancelled(iris):
    # Essen is the planned origin: it has a departure only, and that is off
    live = live_delays.stop_live("729", ESSEN, None, datetime(2026, 12, 13, 17, 51))
    assert live["cancelled"] is True


def test_a_stop_the_train_ends_at_is_not_cancelled(iris):
    iris[DUESSELDORF] = ENDS_HERE
    live = live_delays.stop_live("729", DUESSELDORF, ARRIVAL, DEPARTURE)
    assert live["cancelled"] is False
    assert live["arrivalCancelled"] is False and live["departureCancelled"] is True


def test_by_id_the_run_says_which_events_the_stop_has(iris):
    stop = f"{TRIP}-3"
    assert live_delays.change_by_id(DUESSELDORF, stop)["cancelled"] is False
    # first stop of the run: no arrival to wait for, the cancelled departure is all of it
    assert live_delays.change_by_id(ESSEN, f"{TRIP}-1", has_arrival=False)["cancelled"] is True


def test_boarding_where_the_train_starts_is_a_delay_not_a_cancellation(iris):
    assert live_delays.leg_departure_on_date("729", DUESSELDORF, DEPARTURE) == {
        "delayMin": 30, "canceled": False, "reason": None}
    assert live_delays.leg_delay_on_date("729", DUESSELDORF, ARRIVAL)["canceled"] is True


def test_a_cancellation_taken_back_is_not_a_cancellation(iris):
    # the status goes back to planned, the time of the cancellation stays behind
    iris[DUESSELDORF] = (f'<timetable><s id="{TRIP}-3" eva="8000085">'
                         '<ar cs="p" clt="2612131557"/><dp cs="p" clt="2612131557"/></s></timetable>')
    live = live_delays.stop_live("729", DUESSELDORF, ARRIVAL, DEPARTURE)
    assert live["cancelled"] is False and live["arrivalCancelled"] is False
