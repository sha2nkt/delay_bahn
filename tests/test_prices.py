"""The price log: which connections of a bahn.de answer are kept, the hourly
de-duplication, and that a fresh search (not a cache hit) writes them."""

import asyncio
import sqlite3
from datetime import datetime, timezone

import pytest

from app import bahn_api, prices
from tests.conftest import FakeResponse

NOW = datetime(2026, 12, 6, 9, 0, tzinfo=timezone.utc)  # 10:00 in Berlin
SEARCH = {"travellers": (("adult", 1, "none"),), "dticket": "off", "fastest": True}


def leg(name, product, frm, to, dep, arr, typ="PUBLICTRANSPORT"):
    return {"verkehrsmittel": {"typ": typ, "mittelText": name, "produktGattung": product},
            "abfahrtsOrtExtId": frm, "ankunftsOrtExtId": to,
            "abfahrt": {"sollzeit": dep}, "ankunft": {"sollzeit": arr}}


def connection(price, legs, **extra):
    v = {"verbindungsAbschnitte": legs, "umstiegsAnzahl": len(legs) - 1, "verbindungsDauerInSeconds": 14400}
    if price is not None:
        v["angebotsPreis"] = {"betrag": price, "waehrung": "EUR"}
    return v | extra


BERLIN_ID, MUENCHEN_ID = "A=1@O=Berlin@L=8011160@", "A=1@O=Muenchen@L=8000261@"
ICE = leg("ICE 505", "ICE", "8011160", "8000261", "2026-12-20T12:00:00", "2026-12-20T16:00:00")
PAYLOAD = {"verbindungen": [
    connection(37.99, [ICE], auslastungsmeldungen=[{"klasse": "KLASSE_1", "stufe": 1},
                                                   {"klasse": "KLASSE_2", "stufe": 3}]),
    connection(29.99, [
        leg("Fußweg", None, "8011160", "8011160", "2026-12-20T13:50:00", "2026-12-20T14:00:00", typ="WALK"),
        leg("RE 1", "REGIONAL", "8011160", "8010205", "2026-12-20T14:00:00", "2026-12-20T15:00:00"),
        leg("ICE 9", "ICE", "8010205", "8000261", "2026-12-20T15:10:00", "2026-12-20T18:00:00")],
        hasTeilpreis=True),
    connection(None, [ICE]),
    connection(19.99, [leg("ICE 1", "ICE", "8011160", "8000261", "2026-12-06T09:00:00", "2026-12-06T13:00:00")]),
]}


@pytest.fixture
def db(tmp_path, monkeypatch):
    monkeypatch.setattr(prices, "DB_PATH", tmp_path / "prices" / "prices.db")
    return prices.DB_PATH


def stored(path):
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    return [dict(r) for r in conn.execute("SELECT * FROM price_obs ORDER BY id")]


def test_rows_keep_priced_connections_that_have_not_left():
    out = [dict(zip(prices._COLUMNS, r))
           for r in prices.rows(PAYLOAD, NOW, from_id=BERLIN_ID, to_id=MUENCHEN_ID, **SEARCH)]
    assert [r["price_eur"] for r in out] == [37.99, 29.99]  # unpriced and departed dropped
    direct, change = out
    assert direct["observed_at"] == "2026-12-06T09:00:00"
    assert (direct["from_ext"], direct["to_ext"], direct["dep"]) == ("8011160", "8000261", "2026-12-20T12:00:00")
    assert direct["lead_hours"] == 14 * 24 + 2
    assert (direct["search_from"], direct["search_to"]) == ("8011160", "8000261")
    assert (direct["occupancy"], change["occupancy"]) == (3, None)
    assert (direct["travellers"], direct["dticket"], direct["fastest"], direct["partial"]) == ("adult:1:none", "off", 1, 0)
    # the walk is not part of the train list, and the first train sets the departure
    assert (change["trains"], change["products"], change["dep"]) == ("RE 1|ICE 9", "REGIONAL|ICE", "2026-12-20T14:00:00")
    assert change["partial"] == 1


def test_store_keeps_a_connection_once_per_hour_and_fare_setting(db):
    first = prices.rows(PAYLOAD, NOW, **SEARCH)
    assert prices.store(first) == 2
    assert prices.store(prices.rows(PAYLOAD, NOW.replace(minute=40), **SEARCH)) == 0
    assert prices.store(prices.rows(PAYLOAD, NOW.replace(hour=10), **SEARCH)) == 2
    bahncard = SEARCH | {"travellers": (("adult", 1, "bc25-2"),)}
    assert prices.store(prices.rows(PAYLOAD, NOW, **bahncard)) == 2
    assert len(stored(db)) == 6


def test_store_never_raises(tmp_path, monkeypatch):
    blocker = tmp_path / "file"
    blocker.write_text("")
    monkeypatch.setattr(prices, "DB_PATH", blocker / "prices.db")
    assert prices.store(prices.rows(PAYLOAD, NOW, **SEARCH)) == 0


@pytest.mark.anyio
async def test_a_fresh_search_is_logged_and_a_cache_hit_is_not(bahn, db, monkeypatch):
    monkeypatch.setattr(prices, "ENABLED", True)
    far = {"verbindungen": [connection(37.99, [
        leg("ICE 505", "ICE", "8011160", "8000261", "2099-01-05T12:00:00", "2099-01-05T16:00:00")])]}
    sess = bahn.use(FakeResponse(payload=far))
    for _ in range(2):
        await bahn_api.journeys(BERLIN_ID, MUENCHEN_ID, "2099-01-05T10:00:00",
                                source="test")
    assert sess.calls == 1
    for _ in range(50):
        if db.exists() and stored(db):
            break
        await asyncio.sleep(0.02)
    got = stored(db)
    assert len(got) == 1 and got[0]["price_eur"] == 37.99 and got[0]["source"] == "test"
    assert got[0]["search_to"] == "8000261"
