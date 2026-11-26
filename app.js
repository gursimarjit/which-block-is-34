const $ = (id) => document.getElementById(id);
let NODES = [], EDGES = [], NODE_MAP = {}, ADJ = {};

const TYPE_LABEL = {
  gate: "Gates", landmark: "Landmarks & facilities", block: "Academic blocks",
  hostel: "Hostels", food: "Food",
};
const DEFAULT_FACILITIES = {
  washroom: "washroom", water: "drinking water", atm: "ATM",
  food: "food / canteen", medical: "medical help", xerox: "photocopy / print",
  library: "library", help: "help desk / guard",
};
const WALK_M_PER_MIN = 75;
const TURN_ICON = { left: "↰", right: "↱", straight: "↑", start: "⚑" };
const ROOM_RE = /^\s*(?:block\s*|blk\s*|b)?(\d{1,2})\s*[-/: ]\s*([a-zA-Z]{0,2}\d{1,4}[a-zA-Z]?)\s*$/i;

let FACILITIES = {};
let STATIC_MODE = false;
let currentCard = null;
let recent = [];
try { recent = JSON.parse(localStorage.getItem("wf_recent") || "[]"); } catch (e) { recent = []; }

const norm = (t) => t.toLowerCase().replace(/[^a-z0-9]/g, "");
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function buildGraph() {
  NODE_MAP = Object.fromEntries(NODES.map((n) => [n.id, n]));
  ADJ = Object.fromEntries(NODES.map((n) => [n.id, []]));
  EDGES.forEach((e) => {
    ADJ[e.a].push({ to: e.b, edge: e, dir: "ab" });
    ADJ[e.b].push({ to: e.a, edge: e, dir: "ba" });
  });
}

function distancesFromClient(src) {
  if (!NODE_MAP[src]) return {};
  const dist = { [src]: 0 };
  const prev = {};
  const queue = [[0, src]];
  while (queue.length) {
    queue.sort((a, b) => a[0] - b[0]);
    const [d, u] = queue.shift();
    if (d > (dist[u] ?? Infinity)) continue;
    for (const step of ADJ[u] || []) {
      const nd = d + step.edge.m;
      if (nd < (dist[step.to] ?? Infinity)) {
        dist[step.to] = nd;
        prev[step.to] = { u, edge: step.edge, dir: step.dir };
        queue.push([nd, step.to]);
      }
    }
  }
  return { dist, prev };
}

function computeTurnClient(prevNode, curNode, nextNode) {
  const dx1 = curNode.x - prevNode.x;
  const dy1 = curNode.y - prevNode.y;
  const dx2 = nextNode.x - curNode.x;
  const dy2 = nextNode.y - curNode.y;
  if ((dx1 === 0 && dy1 === 0) || (dx2 === 0 && dy2 === 0)) {
    return ["Go straight", "straight"];
  }
  const cross = dx1 * dy2 - dy1 * dx2;
  const dot = dx1 * dx2 + dy1 * dy2;
  const deg = (Math.atan2(cross, dot) * 180) / Math.PI;
  if (Math.abs(deg) <= 14) return ["Go straight", "straight"];
  if (deg > -45 && deg < -14) return ["Bear left", "left"];
  if (deg >= -135 && deg <= -45) return ["Turn left", "left"];
  if (deg < -135) return ["Turn sharp left", "left"];
  if (deg > 14 && deg < 45) return ["Bear right", "right"];
  if (deg >= 45 && deg <= 135) return ["Turn right", "right"];
  return ["Turn sharp right", "right"];
}

function entranceNoteForClient(node, landmark) {
  if (node.entrance) return node.entrance;
  if (node.type === "block") {
    return `Follow the entrance walkway from ${landmark} straight up to the main courtyard doors of ${node.name} (check the block signboard above the lobby).`;
  }
  if (node.type === "gate") {
    return `Stay on the main lane past the security booth to reach the exit barrier of ${node.name}.`;
  }
  if (node.type === "hostel") {
    return `Walk up to the main hostel gate and security reception desk of ${node.name}.`;
  }
  if (node.type === "food") {
    return `Follow ${landmark} directly to the main counter entrance of ${node.name}.`;
  }
  return `Follow ${landmark} straight ahead to reach the main entrance of ${node.name}.`;
}

function buildCardClient(src, dst, roomInfo = null) {
  if (!NODE_MAP[src] || !NODE_MAP[dst] || src === dst) return null;
  const { prev } = distancesFromClient(src);
  if (!prev[dst]) return null;
  const path = [];
  let cur = dst;
  while (cur !== src) {
    const p = prev[cur];
    path.push({ u: p.u, v: cur, edge: p.edge, dir: p.dir });
    cur = p.u;
  }
  path.reverse();

  let total = 0;
  const steps = path.map(({ u, v, edge, dir }, idx) => {
    const n = idx + 1;
    const uName = NODE_MAP[u].name;
    const vName = NODE_MAP[v].name;
    const landmark = edge.landmark;
    const edgeText = edge["text_" + dir];
    let turn, turnDir, instruction;

    if (n === 1) {
      turn = "Start";
      turnDir = "start";
      if (edgeText) instruction = `at ${uName}: ${edgeText}`;
      else if (NODE_MAP[u].type === "gate") instruction = `at ${uName} and walk straight along ${landmark} toward ${vName}.`;
      else instruction = `from ${uName} and follow ${landmark} toward ${vName}.`;
    } else {
      const prevU = path[idx - 1].u;
      [turn, turnDir] = computeTurnClient(NODE_MAP[prevU], NODE_MAP[u], NODE_MAP[v]);
      if (edgeText && !/\b(left|right)\b/i.test(edgeText)) {
        instruction = `at ${uName}: ${edgeText}`;
      } else {
        instruction = `at ${uName} onto ${landmark} toward ${vName}.`;
      }
    }

    total += edge.m;
    const step = {
      n,
      from: uName,
      to: vName,
      from_id: u,
      to_id: v,
      metres: edge.m,
      landmark,
      turn,
      turn_dir: turnDir,
      turn_at: uName,
      instruction,
      text: `${turn} ${instruction}`,
    };
    if (n === path.length) step.entrance_note = entranceNoteForClient(NODE_MAP[v], landmark);
    return step;
  });

  const card = {
    from_id: src,
    to_id: dst,
    from: NODE_MAP[src].name,
    to: NODE_MAP[dst].name,
    to_type: NODE_MAP[dst].type,
    total_m: total,
    minutes: Math.max(1, Math.round(total / WALK_M_PER_MIN)),
    steps,
    path_ids: [src, ...steps.map((s) => s.to_id)],
  };
  if (roomInfo) card.room = roomInfo;
  return card;
}

function nearestClient(src, tag, limit = 4) {
  if (!NODE_MAP[src]) return null;
  const { dist } = distancesFromClient(src);
  const options = Object.entries(dist)
    .filter(([nid]) => nid !== src && (NODE_MAP[nid].has || []).includes(tag))
    .sort((a, b) => a[1] - b[1])
    .slice(0, limit)
    .map(([nid, m]) => ({ id: nid, name: NODE_MAP[nid].name, metres: m }));
  if (!options.length) return null;
  const card = buildCardClient(src, options[0].id);
  if (!card) return null;
  card.facility = FACILITIES[tag] || tag;
  card.src_has_facility = (NODE_MAP[src].has || []).includes(tag);
  card.alternatives = options.slice(1);
  return card;
}

function parseRoomQuery(raw) {
  if (!raw) return null;
  const m = ROOM_RE.exec(raw);
  if (!m) return null;
  const blockNum = parseInt(m[1], 10);
  const node = NODES.find((n) => n.id === `B${blockNum}`);
  if (!node) return null;
  const roomCode = m[2].toUpperCase();

  let floor = "";
  if (/^G[F]?/i.test(roomCode)) floor = "Ground Floor";
  else if (/^B[F]?/i.test(roomCode)) floor = "Basement";
  else {
    const dm = /^(\d+)/.exec(roomCode);
    if (dm) {
      const d = dm[1];
      if ((d.length === 3 || d.length === 4) && d[0] === "0") floor = "Ground Floor";
      else if (d.length === 3) floor = `Floor ${d[0]}`;
      else if (d.length === 4) floor = `Floor ${d.slice(0, 2)}`;
      else if (d.length <= 2 && d.startsWith("0")) floor = "Ground Floor";
    }
  }

  const parts = [node.name];
  if (floor) parts.push(floor);
  parts.push(`Room ${roomCode}`);

  let guidance;
  if (floor === "Ground Floor" || floor === "Basement") {
    guidance = `Inside ${node.name}, head to the ${floor} for Room ${roomCode}.`;
  } else if (floor) {
    guidance = `Inside ${node.name}, take the lobby stairs or lift to ${floor} for Room ${roomCode}.`;
  } else {
    guidance = `Inside ${node.name}, check the ground-floor directory board for Room ${roomCode}.`;
  }

  return {
    node,
    room: {
      raw: `${blockNum}-${roomCode}`,
      block: node.name,
      floor,
      room: roomCode,
      summary: parts.join(", "),
      guidance,
    },
  };
}

function findTarget(name) {
  const parsed = parseRoomQuery(name);
  if (parsed) return parsed;
  const q = norm(name);
  if (!q) return null;
  const keys = (n) => [n.name, ...(n.aliases || [])].map(norm);
  const node =
    NODES.find((n) => keys(n).includes(q)) ||
    NODES.find((n) => keys(n).some((k) => k.startsWith(q))) ||
    NODES.find((n) => keys(n).some((k) => q.length >= 3 && k.includes(q)));
  return node ? { node, room: null } : null;
}

function updateFacilityLabel() {
  const fromNode = NODES.find((n) => n.id === $("from").value);
  $("facilityLabel").textContent = fromNode
    ? `Need something nearby? (from ${fromNode.name})`
    : "Need something nearby? (finds the closest one)";
}

function updateRoomHint() {
  const parsed = parseRoomQuery($("to").value);
  if (parsed) {
    $("roomHint").textContent = `Matched: ${parsed.room.raw} → ${parsed.room.summary}`;
    $("roomHint").hidden = false;
  } else {
    $("roomHint").hidden = true;
  }
}

async function init() {
  let data = null;
  const host = (typeof window !== "undefined" && window.location && window.location.hostname) || "";
  const isStaticHost = host.endsWith(".github.io") || host.endsWith(".netlify.app");
  if (!isStaticHost) {
    try {
      const res = await fetch("/api/nodes");
      const ctype = res.headers && res.headers.get ? (res.headers.get("Content-Type") || "") : "application/json";
      if (res.ok && ctype.includes("json")) {
        data = await res.json();
        STATIC_MODE = false;
      }
    } catch (e) {
      data = null;
    }
  }

  if (!data) {
    const res = await fetch("campus.json");
    data = await res.json();
    STATIC_MODE = true;
  }

  NODES = data.nodes;
  EDGES = data.edges;
  FACILITIES = data.facilities || DEFAULT_FACILITIES;
  buildGraph();

  const opt = (n) => `<option value="${n.id}">${esc(n.name)}</option>`;
  $("from").innerHTML =
    `<optgroup label="Gate I came through">${NODES.filter((n) => n.type === "gate").map(opt).join("")}</optgroup>` +
    `<optgroup label="Already inside (pick where I am)">${NODES.filter((n) => n.type !== "gate").map(opt).join("")}</optgroup>`;

  $("destList").innerHTML = NODES.map((n) => `<option value="${esc(n.name)}"></option>`).join("");

  $("facilityChips").innerHTML = Object.entries(FACILITIES)
    .map(([tag, label]) => `<button type="button" class="chip" data-tag="${tag}">${esc(label)}</button>`).join("");

  let html = "";
  for (const [type, label] of Object.entries(TYPE_LABEL)) {
    const list = NODES.filter((n) => n.type === type);
    if (!list.length) continue;
    list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    html += `<h4>${label}</h4><div class="chips">` +
      list.map((n) => `<button type="button" class="chip small" data-id="${n.id}">${esc(type === "block" ? n.name.replace("Block ", "") : n.name)}</button>`).join("") + `</div>`;
  }
  $("browse").innerHTML = html;
  updateFacilityLabel();
  renderRecent();
}

function showError(msg) { $("error").textContent = msg; $("error").hidden = false; }

async function go(srcId, dest, room = null) {
  $("error").hidden = true;
  $("locationNotice").hidden = true;
  if (srcId === dest.id) { showError("You are already there. Pick a different start or destination."); return; }

  let card = null;
  if (STATIC_MODE) {
    card = buildCardClient(srcId, dest.id, room);
  } else {
    const qs = new URLSearchParams({ from: srcId, to: dest.id });
    if (room) qs.set("room", room.raw);
    const res = await fetch(`/api/route?${qs.toString()}`);
    if (res.ok) card = await res.json();
  }
  if (!card) { showError("No route found between those two places."); return; }
  remember(room ? room.raw : dest.name);
  render(card);
}

async function goNearest(tag) {
  $("error").hidden = true;
  $("locationNotice").hidden = true;
  $("to").value = "";
  updateRoomHint();

  let card = null;
  if (STATIC_MODE) {
    card = nearestClient($("from").value, tag);
  } else {
    const res = await fetch(`/api/nearest?from=${encodeURIComponent($("from").value)}&tag=${encodeURIComponent(tag)}`);
    if (res.ok) card = await res.json();
  }
  if (!card) { showError("Nothing like that found nearby."); return; }
  render(card);
}

function remember(name) {
  recent = [name, ...recent.filter((r) => r !== name)].slice(0, 5);
  try { localStorage.setItem("wf_recent", JSON.stringify(recent)); } catch (e) {}
  renderRecent();
}
function renderRecent() {
  $("recentWrap").hidden = !recent.length;
  $("recent").innerHTML = recent.map((r) => `<button type="button" class="chip small" data-name="${esc(r)}">${esc(r)}</button>`).join("");
}

$("from").addEventListener("change", () => {
  $("locationNotice").hidden = true;
  updateFacilityLabel();
});

$("to").addEventListener("input", () => {
  $("locationNotice").hidden = true;
  updateRoomHint();
});

$("routeForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const target = findTarget($("to").value);
  if (!target) {
    showError("I could not find that place. Try a block (e.g. 34), a room code (34-205), a gate, or Browse all places.");
    return;
  }
  go($("from").value, target.node, target.room);
});

$("routeForm").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.tag) goNearest(b.dataset.tag);
  else if (b.dataset.id) {
    const n = NODES.find((x) => x.id === b.dataset.id);
    $("to").value = n.name;
    updateRoomHint();
    go($("from").value, n);
  } else if (b.dataset.name) {
    $("to").value = b.dataset.name;
    updateRoomHint();
    const target = findTarget(b.dataset.name);
    if (target) go($("from").value, target.node, target.room);
  }
});

$("swapBtn").addEventListener("click", () => {
  $("error").hidden = true;
  $("locationNotice").hidden = true;
  const typed = findTarget($("to").value);
  const destNode = typed ? typed.node : (currentCard ? NODES.find((n) => n.id === currentCard.toId) : null);
  if (!destNode) { showError("Pick or enter a destination first to swap."); return; }
  const oldFrom = NODES.find((n) => n.id === $("from").value);
  if (!oldFrom || oldFrom.id === destNode.id) return;
  $("from").value = destNode.id;
  $("to").value = oldFrom.name;
  updateRoomHint();
  updateFacilityLabel();
  go(destNode.id, oldFrom, null);
});

$("hereBtn").addEventListener("click", () => {
  if (!currentCard) return;
  $("from").value = currentCard.toId;
  $("to").value = "";
  $("error").hidden = true;
  updateRoomHint();
  updateFacilityLabel();
  $("hereBtn").textContent = `✓ Current location set to ${currentCard.to}`;
  $("hereBtn").classList.add("is-set");
  $("locationNotice").textContent = `Current location updated to ${currentCard.to}. Tap a facility above or search your next destination.`;
  $("locationNotice").hidden = false;
  $("routeForm").scrollIntoView({ behavior: "smooth", block: "nearest" });
});

function render(card) {
  currentCard = { fromId: card.from_id, toId: card.to_id, to: card.to, room: card.room || null };
  $("result").hidden = false;

  if (card.facility) {
    $("title").textContent = `Nearest ${card.facility}: ${card.to}`;
  } else if (card.room) {
    $("title").textContent = `${card.from} → ${card.to} (Room ${card.room.room})`;
  } else {
    $("title").textContent = `${card.from} → ${card.to}`;
  }

  $("summary").textContent =
    `${card.facility ? "From " + card.from + " · " : ""}About ${card.total_m} m · around ${card.minutes} min on foot · ${card.steps.length} step${card.steps.length > 1 ? "s" : ""}`;

  if (card.room) {
    $("roomBanner").textContent = `Room ${card.room.raw} → ${card.room.summary}`;
    $("roomBanner").hidden = false;
  } else if (card.facility && card.src_has_facility) {
    $("roomBanner").textContent = `Good to know: ${card.from} itself also has ${card.facility} inside. Closest other option shown below:`;
    $("roomBanner").hidden = false;
  } else {
    $("roomBanner").hidden = true;
  }

  $("hereBtn").textContent = `I'm here now · Set ${card.to} as my location`;
  $("hereBtn").classList.remove("is-set");

  $("steps").innerHTML = card.steps.map((s) => {
    const icon = TURN_ICON[s.turn_dir] || "→";
    const metaLabel = s.n === 1 ? "Start at" : "Turn at";
    const entranceHtml = s.entrance_note
      ? `<div class="entrance-note"><strong>Last 50 m · Entrance:</strong> ${esc(s.entrance_note)}</div>`
      : "";
    const roomHtml = (s.entrance_note && card.room)
      ? `<div class="room-note"><strong>Inside ${esc(card.to)}:</strong> ${esc(card.room.guidance)}</div>`
      : "";
    return `
    <li>
      <div class="num">${s.n}</div>
      <div class="step-body">
        <div class="step-text"><strong class="turn-cue turn-${esc(s.turn_dir)}">${icon} ${esc(s.turn)}</strong> ${esc(s.instruction)}</div>
        <div class="step-meta">${metaLabel} ${esc(s.turn_at)} · ${s.metres} m · along ${esc(s.landmark)}</div>
        ${entranceHtml}${roomHtml}
      </div>
    </li>`;
  }).join("");

  const alts = card.alternatives || [];
  $("alts").hidden = !alts.length;
  $("alts").textContent = alts.length ? "Other options: " + alts.map((a) => `${a.name} (${a.metres} m)`).join(" · ") : "";
  drawMap(card.path_ids);
  $("result").scrollIntoView({ behavior: "smooth", block: "start" });
}

function mapLabel(n) {
  return n.name.replace(/ \(.*\)/, "");
}

function boxesOverlap(a, b, margin) {
  return !(
    a.x + a.w + margin <= b.x ||
    b.x + b.w + margin <= a.x ||
    a.y + a.h + margin <= b.y ||
    b.y + b.h + margin <= a.y
  );
}

function pinSvg(x, y, letter, fill, R, u) {
  const cy = y - 1.65 * R;
  const path =
    `M ${x} ${y} ` +
    `Q ${x - 0.5 * R} ${y - 0.55 * R}, ${x - 0.866 * R} ${y - 1.15 * R} ` +
    `A ${R} ${R} 0 1 1 ${x + 0.866 * R} ${y - 1.15 * R} ` +
    `Q ${x + 0.5 * R} ${y - 0.55 * R}, ${x} ${y} Z`;
  return (
    `<g>` +
    `<circle cx="${x}" cy="${y}" r="${2.8 * u}" fill="${fill}" stroke="#fff" stroke-width="${1.2 * u}"/>` +
    `<path d="${path}" fill="${fill}" stroke="#fff" stroke-width="${1.5 * u}" stroke-linejoin="round"/>` +
    `<text class="pin-label" x="${x}" y="${cy}" font-size="${11.5 * u}">${esc(letter)}</text>` +
    `</g>`
  );
}

function drawMap(pathIds) {
  const S = 6;
  const byId = Object.fromEntries(NODES.map((n) => [n.id, { ...n, sx: n.x * S, sy: n.y * S }]));
  const routeNodes = pathIds.map((id) => byId[id]);

  // Fit viewBox generously around active route so labels and pins stay big on mobile.
  const xs = routeNodes.map((n) => n.sx);
  const ys = routeNodes.map((n) => n.sy);
  const pad = 92;
  let w = Math.max(340, Math.max(...xs) - Math.min(...xs) + pad * 2);
  let h = Math.max(220, Math.max(...ys) - Math.min(...ys) + pad * 2);
  if (w / h > 1.85) h = w / 1.85;
  if (h / w > 1.2) w = h / 1.2;

  const rcx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const rcy = (Math.min(...ys) + Math.max(...ys)) / 2;
  let vx = rcx - w / 2;
  let vy = rcy - h / 2;
  if (vx < -20 && vx + w < 620) vx = Math.min(-20, 620 - w);
  if (vx + w > 620 && vx > -20) vx = Math.max(-20, 620 - w);
  if (vy < -25 && vy + h < 620) vy = Math.min(-25, 620 - h);
  if (vy + h > 620 && vy > -25) vy = Math.max(-25, 620 - h);

  const mapEl = $("map");
  mapEl.setAttribute("viewBox", `${vx.toFixed(1)} ${vy.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`);

  const u = w / 340;
  const R = 11.5 * u;
  const startId = pathIds[0];
  const endId = pathIds[pathIds.length - 1];
  const onRouteSet = new Set(pathIds);

  const edgesSvg = EDGES.map((e) =>
    `<line class="edge" stroke-width="${1.1 * u}" x1="${byId[e.a].sx}" y1="${byId[e.a].sy}" x2="${byId[e.b].sx}" y2="${byId[e.b].sy}"/>`
  ).join("");

  const pts = routeNodes.map((n) => `${n.sx},${n.sy}`).join(" ");
  const routeSvg = `<polyline class="route" stroke-width="${3.8 * u}" points="${pts}"/>`;

  const dotsSvg = NODES.map((raw) => {
    const n = byId[raw.id];
    const onRoute = onRouteSet.has(n.id);
    if (n.id === startId || n.id === endId) return "";
    const r = onRoute ? 5.8 * u : (n.type === "block" ? 3.2 * u : 3.8 * u);
    const sw = (onRoute ? 1.6 : 1.0) * u;
    return `<circle class="node ${n.type}${onRoute ? " hit" : " faded"}" stroke-width="${sw}" cx="${n.sx}" cy="${n.sy}" r="${r}"><title>${esc(n.name)}</title></circle>`;
  }).join("");

  // Reserve space around pins and active dots before placing labels.
  const occupied = routeNodes.map((n) => {
    if (n.id === startId || n.id === endId) {
      return { x: n.sx - R * 1.1, y: n.sy - R * 2.85, w: R * 2.2, h: R * 2.95 };
    }
    return { x: n.sx - 7 * u, y: n.sy - 7 * u, w: 14 * u, h: 14 * u };
  });

  // Place A & B labels first so endpoints never lose clean space.
  const labelOrder = [endId, startId, ...pathIds.slice(1, -1)];
  const labelsSvg = labelOrder.map((id) => {
    const n = byId[id];
    const isStart = id === startId;
    const isEnd = id === endId;
    const isEndpoint = isStart || isEnd;
    const text = isStart ? `A · ${mapLabel(n)}` : isEnd ? `B · ${mapLabel(n)}` : mapLabel(n);
    const fontSize = (isEndpoint ? 13.5 : 12.0) * u;
    const pw = text.length * fontSize * 0.56 + 12 * u;
    const ph = fontSize + 7 * u;

    const topClear = isEndpoint ? (2.75 * R + 5 * u) : (9 * u);
    const botClear = isEndpoint ? (6 * u) : (9 * u);
    const sideClear = isEndpoint ? (R + 5 * u) : (9 * u);
    const sideY = isEndpoint ? (n.sy - 1.5 * R - ph / 2) : (n.sy - ph / 2);

    const candidates = [
      { x: n.sx - pw / 2, y: n.sy + botClear },
      { x: n.sx - pw / 2, y: n.sy - topClear - ph },
      { x: n.sx + sideClear, y: sideY },
      { x: n.sx - sideClear - pw, y: sideY },
      { x: n.sx + sideClear, y: n.sy + botClear },
      { x: n.sx - sideClear - pw, y: n.sy + botClear },
      { x: n.sx + sideClear, y: n.sy - topClear - ph },
      { x: n.sx - sideClear - pw, y: n.sy - topClear - ph },
      { x: n.sx - pw / 2, y: n.sy + botClear + ph + 4 * u },
      { x: n.sx - pw / 2, y: n.sy - topClear - ph * 2 - 4 * u },
    ];

    const clampBox = (c) => ({
      x: Math.max(vx + 4 * u, Math.min(vx + w - pw - 4 * u, c.x)),
      y: Math.max(vy + 4 * u, Math.min(vy + h - ph - 4 * u, c.y)),
      w: pw,
      h: ph,
    });

    let chosen = null;
    for (const c of candidates) {
      const box = clampBox(c);
      if (Math.abs(box.x - c.x) > 12 * u || Math.abs(box.y - c.y) > 12 * u) continue;
      if (!occupied.some((o) => boxesOverlap(box, o, 3 * u))) {
        chosen = box;
        break;
      }
    }
    if (!chosen) {
      let bestScore = Infinity;
      for (const c of candidates) {
        const box = clampBox(c);
        const hits = occupied.filter((o) => boxesOverlap(box, o, 2 * u)).length;
        if (hits < bestScore) { bestScore = hits; chosen = box; }
      }
    }
    occupied.push(chosen);

    const pillCls = isStart ? "label-pill pill-a" : isEnd ? "label-pill pill-b" : "label-pill";
    const textCls = isStart ? "label-text text-a" : isEnd ? "label-text text-b" : "label-text";
    return (
      `<rect class="${pillCls}" x="${chosen.x.toFixed(1)}" y="${chosen.y.toFixed(1)}" width="${chosen.w.toFixed(1)}" height="${chosen.h.toFixed(1)}" rx="${4 * u}" stroke-width="${1.2 * u}"/>` +
      `<text class="${textCls}" x="${(chosen.x + chosen.w / 2).toFixed(1)}" y="${(chosen.y + chosen.h / 2 + fontSize * 0.34).toFixed(1)}" text-anchor="middle" font-size="${fontSize.toFixed(1)}">${esc(text)}</text>`
    );
  }).join("");

  const pinsSvg =
    pinSvg(byId[startId].sx, byId[startId].sy, "A", "#1f3a5f", R, u) +
    pinSvg(byId[endId].sx, byId[endId].sy, "B", "#e8742c", R, u);

  mapEl.innerHTML = edgesSvg + routeSvg + dotsSvg + labelsSvg + pinsSvg;
}

$("printBtn").addEventListener("click", () => window.print());

// ---- Observer panel: timer + Feedback Capture Matrix ----
let t0 = null, tick = null, elapsed = 0;

$("startBtn").addEventListener("click", () => {
  t0 = Date.now();
  elapsed = 0;
  clearInterval(tick);
  tick = setInterval(() => { $("timer").textContent = Math.round((Date.now() - t0) / 1000) + " s"; }, 500);
});

$("stopBtn").addEventListener("click", () => {
  if (t0 === null) return;
  elapsed = Math.round((Date.now() - t0) / 1000);
  clearInterval(tick);
  $("timer").textContent = elapsed + " s (stopped)";
  t0 = null;
});

$("saveFb").addEventListener("click", async () => {
  const body = {
    tester_code: $("tester").value,
    task: $("task").value,
    completed: $("completed").checked ? "yes" : "no",
    seconds: elapsed,
    liked: $("liked").value,
    criticised: $("criticised").value,
    asked: $("asked").value,
    new_ideas: $("ideas").value,
    severity: $("severity").value,
    issue: $("issue").value,
  };

  let savedOk = false;
  if (STATIC_MODE) {
    try {
      const rows = JSON.parse(localStorage.getItem("wf_feedback_rows") || "[]");
      rows.push({ timestamp: new Date().toISOString().slice(0, 19).replace("T", " "), ...body });
      localStorage.setItem("wf_feedback_rows", JSON.stringify(rows));
      savedOk = true;
    } catch (e) {}
  } else {
    const res = await fetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    savedOk = res.ok;
  }

  if (savedOk) {
    $("saved").hidden = false;
    setTimeout(() => { $("saved").hidden = true; }, 2500);
    ["tester", "task", "liked", "criticised", "asked", "ideas", "issue"].forEach((id) => { $(id).value = ""; });
    $("completed").checked = false;
    $("severity").value = "none";
    $("timer").textContent = "0 s";
    elapsed = 0;
  }
});

if ($("downloadFb")) {
  $("downloadFb").addEventListener("click", (e) => {
    if (!STATIC_MODE) return;
    e.preventDefault();
    let rows = [];
    try { rows = JSON.parse(localStorage.getItem("wf_feedback_rows") || "[]"); } catch (err) {}
    const cols = ["timestamp", "tester_code", "task", "completed", "seconds", "liked", "criticised", "asked", "new_ideas", "severity", "issue"];
    const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv = [cols.join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "feedback.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
}

init();
