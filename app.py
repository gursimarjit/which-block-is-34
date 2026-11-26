"""P10 - Which Block Is 34?  Wayfinding prototype (INT335 Design Thinking).

Run:  python app.py      then open http://localhost:8000
Uses only the Python standard library (no installs needed).
"""
import csv
import heapq
import json
import math
import os
import re
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

BASE = os.path.dirname(os.path.abspath(__file__))
PORT = 8000
WALK_M_PER_MIN = 75  # average walking speed used for time estimates
LOCK = threading.Lock()
ROOM_RE = re.compile(
    r"^\s*(?:block\s*|blk\s*|b)?(\d{1,2})\s*[-/: ]\s*([a-zA-Z]{0,2}\d{1,4}[a-zA-Z]?)\s*$",
    re.IGNORECASE,
)

with open(os.path.join(BASE, "campus.json"), encoding="utf-8") as f:
    DATA = json.load(f)

NODES = {n["id"]: n for n in DATA["nodes"]}
ADJ = {n: [] for n in NODES}
for e in DATA["edges"]:
    ADJ[e["a"]].append((e["b"], e, "ab"))
    ADJ[e["b"]].append((e["a"], e, "ba"))


def shortest_route(src, dst):
    """Dijkstra on walking distance. Returns list of (from, to, edge, direction)."""
    if src not in NODES or dst not in NODES:
        return None
    dist = {src: 0}
    prev = {}
    heap = [(0, src)]
    while heap:
        d, u = heapq.heappop(heap)
        if u == dst:
            break
        if d > dist.get(u, float("inf")):
            continue
        for v, edge, direction in ADJ[u]:
            nd = d + edge["m"]
            if nd < dist.get(v, float("inf")):
                dist[v] = nd
                prev[v] = (u, edge, direction)
                heapq.heappush(heap, (nd, v))
    if dst not in prev and src != dst:
        return None
    path, cur = [], dst
    while cur != src:
        u, edge, direction = prev[cur]
        path.append((u, cur, edge, direction))
        cur = u
    path.reverse()
    return path


def distances_from(src):
    """Dijkstra from src to every node: {node_id: metres}."""
    dist = {src: 0}
    heap = [(0, src)]
    while heap:
        d, u = heapq.heappop(heap)
        if d > dist.get(u, float("inf")):
            continue
        for v, edge, _ in ADJ[u]:
            nd = d + edge["m"]
            if nd < dist.get(v, float("inf")):
                dist[v] = nd
                heapq.heappush(heap, (nd, v))
    return dist


FACILITY_LABELS = {
    "washroom": "washroom", "water": "drinking water", "atm": "ATM",
    "food": "food / canteen", "medical": "medical help", "xerox": "photocopy / print",
    "library": "library", "help": "help desk / guard",
}


def nearest(src, tag, limit=4):
    """Nearest places that have a facility tag, closest first."""
    if src not in NODES:
        return None
    dist = distances_from(src)
    found = [(m, nid) for nid, m in dist.items()
             if nid != src and tag in NODES[nid].get("has", [])]
    found.sort()
    return [{"id": nid, "name": NODES[nid]["name"], "metres": m} for m, nid in found[:limit]]


def parse_room_code(raw):
    """Parse timetable room codes like '34-205' into block node + floor + room metadata."""
    if not raw:
        return None, None
    m = ROOM_RE.match(raw)
    if not m:
        return None, None
    block_num = int(m.group(1))
    block_id = f"B{block_num}"
    if block_id not in NODES:
        return None, None
    room_code = m.group(2).upper()
    block_name = NODES[block_id]["name"]

    floor = ""
    if room_code.startswith(("GF", "G")):
        floor = "Ground Floor"
    elif room_code.startswith(("BF", "B")):
        floor = "Basement"
    else:
        digits = re.match(r"^(\d+)", room_code)
        if digits:
            d = digits.group(1)
            if len(d) in (3, 4) and d[0] == "0":
                floor = "Ground Floor"
            elif len(d) == 3:
                floor = f"Floor {d[0]}"
            elif len(d) == 4:
                floor = f"Floor {d[:2]}"
            elif len(d) in (1, 2) and d.startswith("0"):
                floor = "Ground Floor"

    summary_parts = [block_name]
    if floor:
        summary_parts.append(floor)
    summary_parts.append(f"Room {room_code}")

    if floor in ("Ground Floor", "Basement"):
        guidance = f"Inside {block_name}, head to the {floor} for Room {room_code}."
    elif floor:
        guidance = f"Inside {block_name}, take the lobby stairs or lift to {floor} for Room {room_code}."
    else:
        guidance = f"Inside {block_name}, check the ground-floor directory board for Room {room_code}."

    return block_id, {
        "raw": f"{block_num}-{room_code}",
        "block": block_name,
        "floor": floor,
        "room": room_code,
        "summary": ", ".join(summary_parts),
        "guidance": guidance,
    }


def compute_turn(prev_node, cur_node, next_node):
    """Compute human-friendly left/right turn cue from SVG node coordinates."""
    dx1 = cur_node["x"] - prev_node["x"]
    dy1 = cur_node["y"] - prev_node["y"]
    dx2 = next_node["x"] - cur_node["x"]
    dy2 = next_node["y"] - cur_node["y"]
    if (dx1 == 0 and dy1 == 0) or (dx2 == 0 and dy2 == 0):
        return "Go straight", "straight"
    cross = dx1 * dy2 - dy1 * dx2
    dot = dx1 * dx2 + dy1 * dy2
    deg = math.degrees(math.atan2(cross, dot))
    if abs(deg) <= 14:
        return "Go straight", "straight"
    if -45 < deg < -14:
        return "Bear left", "left"
    if -135 <= deg <= -45:
        return "Turn left", "left"
    if deg < -135:
        return "Turn sharp left", "left"
    if 14 < deg < 45:
        return "Bear right", "right"
    if 45 <= deg <= 135:
        return "Turn right", "right"
    return "Turn sharp right", "right"


def entrance_note_for(node, landmark):
    """Return a clear last-50m entrance-side instruction for the destination."""
    custom = node.get("entrance")
    if custom:
        return custom
    name, ntype = node["name"], node.get("type")
    if ntype == "block":
        return (
            f"Follow the entrance walkway from {landmark} straight up to the main courtyard doors "
            f"of {name} (check the block signboard above the lobby)."
        )
    if ntype == "gate":
        return f"Stay on the main lane past the security booth to reach the exit barrier of {name}."
    if ntype == "hostel":
        return f"Walk up to the main hostel gate and security reception desk of {name}."
    if ntype == "food":
        return f"Follow {landmark} directly to the main counter entrance of {name}."
    return f"Follow {landmark} straight ahead to reach the main entrance of {name}."


def build_card(src, dst, room_info=None):
    if src == dst:
        return None
    path = shortest_route(src, dst)
    if path is None:
        return None
    steps, total = [], 0
    for i, (u, v, edge, direction) in enumerate(path, 1):
        u_name, v_name = NODES[u]["name"], NODES[v]["name"]
        landmark = edge["landmark"]
        edge_text = edge.get("text_" + direction)

        if i == 1:
            turn, turn_dir = "Start", "start"
            if edge_text:
                instruction = f"at {u_name}: {edge_text}"
            elif NODES[u]["type"] == "gate":
                instruction = f"at {u_name} and walk straight along {landmark} toward {v_name}."
            else:
                instruction = f"from {u_name} and follow {landmark} toward {v_name}."
        else:
            prev_u = path[i - 2][0]
            turn, turn_dir = compute_turn(NODES[prev_u], NODES[u], NODES[v])
            if edge_text and not re.search(r"\b(left|right)\b", edge_text, re.IGNORECASE):
                instruction = f"at {u_name}: {edge_text}"
            else:
                instruction = f"at {u_name} onto {landmark} toward {v_name}."

        total += edge["m"]
        step = {
            "n": i,
            "from": u_name,
            "to": v_name,
            "from_id": u,
            "to_id": v,
            "metres": edge["m"],
            "landmark": landmark,
            "turn": turn,
            "turn_dir": turn_dir,
            "turn_at": u_name,
            "instruction": instruction,
            "text": f"{turn} {instruction}",
        }
        if i == len(path):
            step["entrance_note"] = entrance_note_for(NODES[v], landmark)
        steps.append(step)

    card = {
        "from_id": src,
        "to_id": dst,
        "from": NODES[src]["name"],
        "to": NODES[dst]["name"],
        "to_type": NODES[dst]["type"],
        "total_m": total,
        "minutes": max(1, round(total / WALK_M_PER_MIN)),
        "steps": steps,
        "path_ids": [src] + [s["to_id"] for s in steps],
    }
    if room_info:
        card["room"] = room_info
    return card


def append_csv(name, header, row):
    path = os.path.join(BASE, name)
    with LOCK:
        new = not os.path.exists(path)
        with open(path, "a", newline="", encoding="utf-8") as f:
            w = csv.writer(f)
            if new:
                w.writerow(header)
            w.writerow(row)


class Handler(BaseHTTPRequestHandler):
    def _send(self, code, body, ctype="application/json"):
        if isinstance(body, (dict, list)):
            body = json.dumps(body).encode("utf-8")
        elif isinstance(body, str):
            body = body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        url = urlparse(self.path)
        if url.path == "/api/nodes":
            return self._send(200, {"nodes": DATA["nodes"], "edges": DATA["edges"],
                                    "facilities": FACILITY_LABELS})
        if url.path == "/api/nearest":
            q = parse_qs(url.query)
            src, tag = q.get("from", [""])[0], q.get("tag", [""])[0]
            options = nearest(src, tag)
            if not options:
                return self._send(404, {"error": "Nothing found"})
            card = build_card(src, options[0]["id"])
            card["facility"] = FACILITY_LABELS.get(tag, tag)
            card["src_has_facility"] = tag in NODES[src].get("has", [])
            card["alternatives"] = options[1:]
            append_csv("lookups.csv", ["timestamp", "from", "to"],
                       [time.strftime("%Y-%m-%d %H:%M:%S"), src, "nearest:" + tag])
            return self._send(200, card)
        if url.path == "/api/route":
            q = parse_qs(url.query)
            src = q.get("from", [""])[0]
            raw_to = q.get("to", [""])[0]
            raw_room = q.get("room", [""])[0]
            room_info = None
            dst = raw_to
            if dst not in NODES:
                parsed_id, room_info = parse_room_code(raw_to)
                if parsed_id:
                    dst = parsed_id
            elif raw_room:
                parsed_id, parsed_room = parse_room_code(raw_room)
                if parsed_id == dst:
                    room_info = parsed_room
            card = build_card(src, dst, room_info=room_info)
            if card is None:
                return self._send(404, {"error": "No route found"})
            # log the lookup: useful evidence for "what do newcomers ask for?"
            log_target = f"{dst} ({room_info['raw']})" if room_info else dst
            append_csv("lookups.csv", ["timestamp", "from", "to"],
                       [time.strftime("%Y-%m-%d %H:%M:%S"), src, log_target])
            return self._send(200, card)
        if url.path == "/api/feedback.csv":
            path = os.path.join(BASE, "feedback.csv")
            if not os.path.exists(path):
                return self._send(200, "no feedback yet\n", "text/plain")
            with open(path, encoding="utf-8") as f:
                return self._send(200, f.read(), "text/csv")
        files = {"/": "index.html", "/index.html": "index.html",
                 "/style.css": "style.css", "/app.js": "app.js", "/campus.json": "campus.json"}
        types = {".html": "text/html", ".css": "text/css", ".js": "application/javascript",
                 ".json": "application/json"}
        name = files.get(url.path)
        if not name:
            return self._send(404, {"error": "Not found"})
        with open(os.path.join(BASE, name), "rb") as f:
            return self._send(200, f.read(), types[os.path.splitext(name)[1]])

    def do_POST(self):
        if urlparse(self.path).path != "/api/feedback":
            return self._send(404, {"error": "Not found"})
        length = int(self.headers.get("Content-Length", 0))
        try:
            d = json.loads(self.rfile.read(length) or b"{}")
        except ValueError:
            return self._send(400, {"error": "Bad JSON"})
        header = ["timestamp", "tester_code", "task", "completed", "seconds",
                  "liked", "criticised", "asked", "new_ideas", "severity", "issue"]
        row = [time.strftime("%Y-%m-%d %H:%M:%S")] + [str(d.get(k, "")) for k in header[1:]]
        append_csv("feedback.csv", header, row)
        return self._send(200, {"ok": True})

    def log_message(self, fmt, *args):
        pass


if __name__ == "__main__":
    print("P10 Wayfinding prototype running at http://localhost:%d  (Ctrl+C to stop)" % PORT)
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
