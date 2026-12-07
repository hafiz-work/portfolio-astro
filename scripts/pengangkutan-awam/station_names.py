"""Station-name cleaning shared by shapes.py and shapes3d.py.

These rules used to live inside shapes.py, which is a script: it downloads every feed and writes
public/data as a side effect of being imported. shapes3d.py needs only the name cleaner, so it is a
module instead - importing it does nothing but define functions.

Prasarana's stops.txt quirks, in one place:

  - Kajang Line stops carry route "MRT"; routes.txt calls the line "KGL".
  - Some stops sell their name ("KL SENTRAL - REDONE"); the sponsor suffix is dropped so the
    interchange matches its other platforms.
  - One interchange is spelt two ways in the feed (USJ7 / USJ 7).
  - Names arrive SHOUTING and must come out Title Case, except for acronyms.
  - Line names lost their mode prefix ("Ampang Line", was "LRT Ampang Line"); the route's
    category puts it back. The Shah Alam line came back magenta (#FF00FF, a placeholder).

Keep in step with shapes.py: it imports from here, so there is one definition.
"""

import re

# stops.txt route value → routes.txt route_id
STOP_ROUTE = {"MRT": "KGL"}

# Suffixes that name a sponsor, not the station.
SPONSOR = (
    " - UOB",
    " - REDONE",
    " - CBP COOPBANK PERTAMA",
    " - PETWORLD",
)

# Stops the feed spells two ways.
SPELLING = {"USJ7": "USJ 7", "KINRARA BK5": "KINRARA"}

# Modes the line name is prefixed with (routes.txt "category"); the Monorail (MRL) never had one.
LINE_PREFIX = ("LRT", "MRT", "BRT")

# Line colours the feed gets wrong: route_id -> hex.
LINE_COLOR = {"SA": "#00A9E0"}


def line_name(route: dict) -> str:
    """'Ampang Line' (category LRT) -> 'LRT Ampang Line'; already prefixed or MRL -> as is."""
    name, mode = route["route_long_name"].strip(), route.get("category", "").strip().upper()
    return f"{mode} {name}" if mode in LINE_PREFIX and not name.upper().startswith(mode + " ") else name


def line_color(route: dict) -> str:
    return LINE_COLOR.get(route["route_id"], "#" + route["route_color"].lstrip("#"))

# Words that stay upper case in a Title Case name.
ACRONYMS = {
    "KL",
    "KLCC",
    "PWTC",
    "USJ",
    "UOB",
    "TRX",
    "IOI",
    "MRT",
    "LRT",
    "BRT",
    "KTM",
    "SA",
    "UITM",
    "PJ",
    "LRT3",
    "KPJ",
    "UPM",
}


def station_name(raw: str) -> str:
    """'KL SENTRAL - REDONE' -> 'KL Sentral';  'USJ7' -> 'USJ 7'."""
    n = raw.strip().upper()
    for suffix in SPONSOR:
        n = n.removesuffix(suffix)
    n = SPELLING.get(n, n)
    return re.sub(
        r"[A-Z0-9']+",
        lambda m: m[0] if m[0] in ACRONYMS else m[0].title(),
        " ".join(n.split()),
    )
