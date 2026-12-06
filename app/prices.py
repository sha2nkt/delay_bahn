"""Price log: every priced connection a fresh bahn.de search returns, kept so
a fare estimator can be fitted on observed prices. One row per connection per
observation hour. Nothing about the searching visitor is stored."""

import asyncio
import logging
import os
import re
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

log = logging.getLogger("uvicorn.error")

DB_PATH = Path(__file__).resolve().parent.parent / "data" / "prices" / "prices.db"
ENABLED = os.environ.get("DELAYBAHN_PRICE_LOG", "on").lower() not in ("0", "off", "false")
BERLIN = ZoneInfo("Europe/Berlin")

_SCHEMA = """
CREATE TABLE IF NOT EXISTS price_obs (
  id INTEGER PRIMARY KEY,
  observed_at TEXT NOT NULL,
  from_ext TEXT NOT NULL, to_ext TEXT NOT NULL,
  search_from TEXT, search_to TEXT,
  dep TEXT NOT NULL, arr TEXT,
  lead_hours REAL NOT NULL,
  price_eur REAL NOT NULL, currency TEXT, partial INTEGER NOT NULL,
  travellers TEXT NOT NULL, dticket TEXT NOT NULL,
  fastest INTEGER NOT NULL, vias INTEGER NOT NULL, product_filter TEXT NOT NULL,
  trains TEXT NOT NULL, products TEXT,
  transfers INTEGER, duration_sec INTEGER,
  occupancy INTEGER,
  source TEXT);
-- the same connection under the same fare settings is kept once per hour
CREATE UNIQUE INDEX IF NOT EXISTS price_obs_hourly ON price_obs
  (from_ext, to_ext, dep, trains, travellers, dticket, partial, substr(observed_at, 1, 13));
CREATE INDEX IF NOT EXISTS price_obs_route ON price_obs (from_ext, to_ext, dep);
"""
_COLUMNS = ("observed_at", "from_ext", "to_ext", "search_from", "search_to", "dep", "arr", "lead_hours", "price_eur", "currency",
            "partial", "travellers", "dticket", "fastest", "vias", "product_filter", "trains", "products",
            "transfers", "duration_sec", "occupancy", "source")
_INSERT = (f"INSERT OR IGNORE INTO price_obs ({', '.join(_COLUMNS)}) "
           f"VALUES ({', '.join('?' * len(_COLUMNS))})")

_EVA = re.compile(r"@L=(\d+)@")
_ready: Path | None = None


def _eva(location_id: str | None) -> str | None:
    m = _EVA.search(location_id or "")
    return m.group(1) if m else None


def rows(data: dict, now: datetime, *, travellers: tuple, dticket: str, fastest: bool,
         vias: tuple = (), products: tuple | None = None, source: str = "search",
         from_id: str | None = None, to_id: str | None = None) -> list[tuple]:
    """The priced, not yet departed connections of one /angebote/fahrplan answer.
    from_ext/to_ext are where the trains start and end, which can be another
    station of the city than the searched one (search_from/search_to)."""
    searched = (_eva(from_id), _eva(to_id))
    observed = now.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")
    who = ",".join(f"{age}:{count}:{discount}" for age, count, discount in travellers)
    out = []
    for v in data.get("verbindungen") or []:
        offer = v.get("angebotsPreis") or {}
        price = offer.get("betrag")
        legs = [a for a in v.get("verbindungsAbschnitte") or []
                if (a.get("verkehrsmittel") or {}).get("typ") == "PUBLICTRANSPORT"]
        if price is None or not legs:
            continue
        dep = (legs[0].get("abfahrt") or {}).get("sollzeit") or legs[0].get("abfahrtsZeitpunkt")
        arr = (legs[-1].get("ankunft") or {}).get("sollzeit") or legs[-1].get("ankunftsZeitpunkt")
        from_ext, to_ext = legs[0].get("abfahrtsOrtExtId"), legs[-1].get("ankunftsOrtExtId")
        if not (dep and from_ext and to_ext):
            continue
        dep_at = datetime.fromisoformat(dep)
        if dep_at.tzinfo is None:
            dep_at = dep_at.replace(tzinfo=BERLIN)
        lead = (dep_at - now).total_seconds() / 3600
        if lead < 0:
            continue
        vms = [a["verkehrsmittel"] for a in legs]
        # bahn.de's expected demand in 2nd class, 1 (low) to 4; 0 is "no information"
        occupancy = next((m.get("stufe") for m in v.get("auslastungsmeldungen") or []
                          if m.get("klasse") == "KLASSE_2"), None)
        out.append((
            observed, from_ext, to_ext, *searched, dep, arr, round(lead, 2), float(price), offer.get("waehrung"),
            1 if v.get("hasTeilpreis") else 0, who, dticket, 1 if fastest else 0, len(vias),
            ",".join(products) if products else "",
            "|".join(vm.get("mittelText") or vm.get("name") or "?" for vm in vms),
            "|".join(vm.get("produktGattung") or "?" for vm in vms),
            v.get("umstiegsAnzahl"), v.get("verbindungsDauerInSeconds"), occupancy, source,
        ))
    return out


def _db() -> sqlite3.Connection:
    global _ready
    conn = sqlite3.connect(DB_PATH, timeout=5)
    if _ready != DB_PATH:
        conn.executescript(_SCHEMA)
        _ready = DB_PATH
    return conn


def store(batch: list[tuple]) -> int:
    """Rows actually added (an hourly repeat is skipped). Never raises: the
    log is a side effect of a search and must not be able to fail one."""
    try:
        DB_PATH.parent.mkdir(parents=True, exist_ok=True)
        with closing(_db()) as conn, conn:
            return conn.executemany(_INSERT, batch).rowcount
    except Exception:
        log.warning("price log: could not store %d rows", len(batch), exc_info=True)
        return 0


def record(data: dict, **search) -> None:
    """Called once per fresh upstream answer, on the event loop; the write
    itself runs on a worker thread."""
    if not ENABLED:
        return
    try:
        batch = rows(data, datetime.now(timezone.utc), **search)
        if batch:
            asyncio.get_running_loop().run_in_executor(None, store, batch)
    except Exception:
        log.warning("price log: could not read a search answer", exc_info=True)
