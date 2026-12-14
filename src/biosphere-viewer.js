import { loadBiosphere, saveBiosphere } from "./biosphere-data.js";
import { hasClimatePreferences, potentialClimateHabitat } from "./biosphere-climate.js";
import { fingerprintEvolutionInputs } from "./evolution-solver.js";
import {
  createEvolutionNode, connectEvolutionLineage, disconnectEvolutionLineage,
  insertEvolutionNodeOnEdge, addEvolutionLocationPin, removeEvolutionNode,
  moveEvolutionNodeInTime, moveEvolutionSpeciesInTime, validateEvolutionGraph, EVOLUTION_GRAPH_ORIGIN,
  EVOLUTION_GRAPH_PRESENT, EVOLUTION_DOMESTICATION_RESOURCES, EVOLUTION_GRAPH_CANVAS_WIDTH,
  phenotypeFieldsForGroup, geneCatalogForGroup, normalizeSpeciesPhenotype, normalizeSpeciesGenes
} from "./evolution-graph.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const GRAPH_WIDTH = EVOLUTION_GRAPH_CANVAS_WIDTH;
const GRAPH_HEIGHT = 900;
const GRAPH_TOP = 92;
const GRAPH_BOTTOM = 790;
const ORIGIN_Y = 48;
const PRESENT_Y = 844;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function svgElement(tag, attributes = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  return node;
}
function button(label, className, title) {
  const node = element("button", className, label);
  node.type = "button";
  if (title) node.title = title;
  return node;
}
function normalizeLongitude(value) {
  return ((Number(value) + 180) % 360 + 360) % 360 - 180;
}
function formatAge(value) {
  const age = Math.max(0, Number(value) || 0);
  if (age < 0.001) return "Present";
  if (age >= 1000) return (age / 1000).toFixed(age >= 10000 ? 0 : 2) + " billion years ago";
  if (age >= 1) return Math.round(age).toLocaleString() + " million years ago";
  return Math.round(age * 1000).toLocaleString() + " thousand years ago";
}
function formatAxisAge(value) {
  const age = Math.max(0, Number(value) || 0);
  if (age < 0.001) return "PRESENT";
  if (age >= 1000) return (age / 1000).toFixed(age >= 10000 ? 0 : 1) + " BYA";
  return Math.round(age).toLocaleString() + " MA";
}
function speciesName(node) {
  return String(node?.name || "Unnamed species");
}
function nodeHalfHeight(node) {
  return node?.type === "species" ? 22 : 14;
}

export async function mountBiospherePanels({
  rightPanel, bottomPanel, mapPane, mapCanvas, world, planet, mapOptions,
  onSelection, onRequestAge, onIntellectualSpeciesChange
}) {
  if (!rightPanel || !bottomPanel || !mapPane || !mapCanvas) {
    throw new Error("The evolutionary editor or shared geological map is missing.");
  }
  const data = await loadBiosphere(world.id, planet.id);
  const graph = data.graph;
  let mapAge = 0;
  let maxAgeMyr = Math.max(1, Number(graph.maxAgeMyr) || 300);
  let mapView = Object.assign({ projection: "equal-earth", centralMeridian: 0, flipPoles: false }, mapOptions || {});
  let selectedNodeIds = [];
  let selectedInferredLineageId = null;
  let pinPlacementNodeId = null;
  let destroyed = false;
  let saveQueue = Promise.resolve();
  let lastSaveError = null;
  let dragState = null;
  let connectionDraft = null;
  let panState = null;
  let contextMenu = null;
  let tempConnectionPath = null;
  let graphTransform = { x: 0, y: 0, scale: 1 };
  let climateArchive = null;
  let climateMesh = null;
  let solverWorker = null;
  let suppressReconstructionStale = false;
  const potentialHabitatCache = new Map();
  let saveStatusText = "Changes save to this world.";

  const rightHeading = rightPanel.querySelector(".atlas-side-panel-heading");
  const rightTitle = rightHeading?.querySelector(".atlas-side-panel-title");
  const rightClose = rightHeading?.querySelector(".atlas-side-panel-close");
  const graphBody = rightPanel.querySelector(".atlas-side-panel-body");
  const bottomHeading = bottomPanel.querySelector(".atlas-side-panel-heading");
  const detailsTitle = bottomHeading?.querySelector(".atlas-side-panel-title");
  const detailsBody = bottomPanel.querySelector(".atlas-side-panel-body");
  if (!graphBody || !detailsBody) throw new Error("The evolutionary editor panels could not be initialized.");
  if (rightTitle) rightTitle.textContent = "LINEAGE CONSTRAINTS";
  if (detailsTitle) detailsTitle.textContent = "NODE INSPECTOR";
  graphBody.classList.add("atlas-evo-body");
  detailsBody.classList.add("atlas-evo-inspector-body");

  const toolbar = element("div", "atlas-evo-toolbar");
  const pinButton = button("Place location pin", "atlas-evo-button atlas-evo-button-primary", "Pin the selected species at the current map date");
  const addSpeciesButton = button("+ Species", "atlas-evo-button", "Add a species node immediately");
  const commonAncestorButton = button("Common ancestor", "atlas-evo-button", "Create a shared unnamed ancestor for selected species");
  const undoButton = button("↶", "atlas-evo-icon-button", "Undo graph edit");
  const redoButton = button("↷", "atlas-evo-icon-button", "Redo graph edit");
  const fitButton = button("Fit", "atlas-evo-icon-button", "Fit the entire lineage graph");
  const reconstructButton = button("Reconstruct", "atlas-evo-button atlas-evo-button-primary", "Run the spatial eco-evolutionary reconstruction against the saved geological history");
  toolbar.append(pinButton, addSpeciesButton, commonAncestorButton, reconstructButton, undoButton, redoButton, fitButton);
  graphBody.replaceChildren(toolbar);

  const countLine = element("div", "atlas-evo-countline");
  const saveStatus = element("span", "atlas-evo-save-status", saveStatusText);
  const graphStatus = element("span", "atlas-evo-graph-status", "No species yet");
  countLine.append(graphStatus, saveStatus);
  graphBody.append(countLine);

  const viewport = element("div", "atlas-evo-viewport");
  const svg = svgElement("svg", {
    class: "atlas-evo-svg", viewBox: "0 0 " + GRAPH_WIDTH + " " + GRAPH_HEIGHT,
    role: "application", tabindex: "0", "aria-label": "Evolutionary lineage constraint graph. Older history is at the top and the present is at the bottom."
  });
  const graphLayer = svgElement("g", { class: "atlas-evo-graph-layer" });
  svg.append(graphLayer);
  viewport.append(svg);
  graphBody.append(viewport);

  const menu = element("div", "atlas-evo-context-menu");
  menu.hidden = true;
  viewport.append(menu);

  const overlay = element("canvas", "atlas-evo-map-overlay");
  overlay.setAttribute("aria-hidden", "true");
  mapPane.insertBefore(overlay, mapCanvas.nextSibling);

  const undoStack = [];
  const redoStack = [];
  const MAX_HISTORY = 80;

  function selectedNodes() {
    return selectedNodeIds.map(id => graph.nodes.find(node => node.id === id)).filter(Boolean);
  }
  function selectedSpecies() {
    return selectedNodes().filter(node => node.type === "species");
  }
  function selectedSpeciesNode() {
    const items = selectedSpecies();
    return items.length === 1 ? items[0] : null;
  }
  function nodeById(id) {
    return graph.nodes.find(node => node.id === id) || null;
  }
  function activeReconstruction() {
    if (data.evolutionaryHistoryStale === true) return null;
    const simulations = data.evolutionarySimulations || [];
    const active = simulations.find(item => item.id === data.activeEvolutionSimulationId) || simulations.at(-1);
    return active || null;
  }
  function snapshotForReconstruction(simulation, age = mapAge) {
    const snapshots = simulation?.snapshots || [];
    if (!snapshots.length) return null;
    return snapshots.reduce((best, item) =>
      Math.abs(Number(item.ageMyr) - age) < Math.abs(Number(best.ageMyr) - age) ? item : best,
    snapshots[0]);
  }
  function graphPoint(event) {
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const matrix = svg.getScreenCTM();
    return matrix ? point.matrixTransform(matrix.inverse()) : { x: 0, y: 0 };
  }
  function localPoint(event) {
    const point = graphPoint(event);
    return {
      x: (point.x - graphTransform.x) / graphTransform.scale,
      y: (point.y - graphTransform.y) / graphTransform.scale
    };
  }
  function ageToY(age) {
    return GRAPH_TOP + (maxAgeMyr - clamp(Number(age) || 0, 0, maxAgeMyr)) / maxAgeMyr * (GRAPH_BOTTOM - GRAPH_TOP);
  }
  function yToAge(y) {
    return clamp(maxAgeMyr - (y - GRAPH_TOP) / (GRAPH_BOTTOM - GRAPH_TOP) * maxAgeMyr, 0, maxAgeMyr);
  }
  function endpointPoint(endpoint, side) {
    if (endpoint === EVOLUTION_GRAPH_ORIGIN) return { x: GRAPH_WIDTH / 2, y: ORIGIN_Y };
    if (endpoint === EVOLUTION_GRAPH_PRESENT) return { x: GRAPH_WIDTH / 2, y: PRESENT_Y };
    const node = nodeById(endpoint);
    if (!node) return { x: GRAPH_WIDTH / 2, y: GRAPH_HEIGHT / 2 };
    const y = ageToY(node.ageMyr);
    return { x: Number(node.x) || GRAPH_WIDTH / 2, y: y + (side === "out" ? nodeHalfHeight(node) : -nodeHalfHeight(node)) };
  }
  function edgePath(edge) {
    const from = endpointPoint(edge.from, "out");
    const to = endpointPoint(edge.to, "in");
    const bend = Math.max(24, Math.abs(to.y - from.y) * 0.42);
    return "M " + from.x + " " + from.y +
      " C " + from.x + " " + (from.y + bend) +
      ", " + to.x + " " + (to.y - bend) +
      ", " + to.x + " " + to.y;
  }
  function applyTransform() {
    graphLayer.setAttribute("transform",
      "translate(" + graphTransform.x + " " + graphTransform.y + ") scale(" + graphTransform.scale + ")");
  }
  function addText(parent, x, y, value, className, anchor = "middle") {
    const text = svgElement("text", { x, y, "text-anchor": anchor, class: className });
    text.textContent = value;
    parent.append(text);
    return text;
  }
  function addHandle(parent, x, y, type, nodeId = "") {
    const circle = svgElement("circle", {
      cx: x, cy: y, r: 5.5, class: "atlas-evo-handle",
      "data-handle": type, "data-node-id": nodeId
    });
    parent.append(circle);
    return circle;
  }

  function renderGraph() {
    if (destroyed) return;
    graphLayer.replaceChildren();

    const grid = svgElement("g", { class: "atlas-evo-time-grid" });
    for (let index = 0; index <= 4; index++) {
      const age = maxAgeMyr * (4 - index) / 4;
      const y = ageToY(age);
      grid.append(svgElement("line", { x1: 82, x2: GRAPH_WIDTH - 82, y1: y, y2: y }));
      addText(grid, 72, y + 3, formatAxisAge(age), "atlas-evo-axis-label", "end");
    }
    grid.append(svgElement("line", { x1: 80, x2: 80, y1: GRAPH_TOP, y2: GRAPH_BOTTOM }));
    graphLayer.append(grid);

    const currentY = ageToY(mapAge);
    graphLayer.append(svgElement("line", {
      x1: 82, x2: GRAPH_WIDTH - 82, y1: currentY, y2: currentY,
      class: "atlas-evo-current-time"
    }));

    const reconstruction = activeReconstruction();
    const inferred = reconstruction?.inferredGraph;
    const inferredNodes = new Map((inferred?.nodes || []).map(node => [node.id, node]));
    if (inferred?.nodes?.length) {
      const inferredEdges = svgElement("g", { class: "atlas-evo-inferred-edges" });
      for (const edge of inferred.edges || []) {
        const from = edge.from === "origin" ? { x: GRAPH_WIDTH / 2, y: ORIGIN_Y } :
          (nodeById(edge.from)
            ? endpointPoint(edge.from, "out")
            : inferredNodes.has(edge.from)
              ? { x: inferredNodes.get(edge.from).x, y: ageToY(inferredNodes.get(edge.from).ageMyr) + 7 }
              : null);
        const target = inferredNodes.get(edge.to);
        const constrainedTarget = nodeById(edge.to);
        if (!from || (!target && !constrainedTarget)) continue;
        const to = target
          ? { x: target.x, y: ageToY(target.ageMyr) - 7 }
          : endpointPoint(edge.to, "in");
        const bend = Math.max(24, Math.abs(to.y - from.y) * 0.42);
        const path = svgElement("path", {
          d: "M " + from.x + " " + from.y + " C " + from.x + " " + (from.y + bend) +
            ", " + to.x + " " + (to.y - bend) + ", " + to.x + " " + to.y,
          class: "atlas-evo-inferred-edge"
        });
        inferredEdges.append(path);
      }
      graphLayer.append(inferredEdges);
    }

    const edgeGroup = svgElement("g", { class: "atlas-evo-edges" });
    for (const edge of graph.edges) {
      const path = svgElement("path", {
        d: edgePath(edge), class: "atlas-evo-edge",
        "data-edge-id": edge.id, tabindex: "0",
        "aria-label": "Ancestry connection. Right-click for lineage actions."
      });
      edgeGroup.append(path);
    }
    graphLayer.append(edgeGroup);

    const origin = svgElement("g", { class: "atlas-evo-boundary atlas-evo-origin" });
    addText(origin, GRAPH_WIDTH / 2, 18, "ANCESTRAL ORIGIN", "atlas-evo-boundary-label");
    addHandle(origin, GRAPH_WIDTH / 2, ORIGIN_Y, "origin");
    graphLayer.append(origin);

    const present = svgElement("g", { class: "atlas-evo-boundary atlas-evo-present" });
    addHandle(present, GRAPH_WIDTH / 2, PRESENT_Y, "present");
    addText(present, GRAPH_WIDTH / 2, 876, "PRESENT DAY", "atlas-evo-boundary-label");
    graphLayer.append(present);

    const nodeGroup = svgElement("g", { class: "atlas-evo-nodes" });
    for (const node of graph.nodes) {
      const x = Number(node.x) || GRAPH_WIDTH / 2;
      const y = ageToY(node.ageMyr);
      const selected = selectedNodeIds.includes(node.id);
      const group = svgElement("g", {
        class: "atlas-evo-node atlas-evo-node-" + node.type + (selected ? " is-selected" : ""),
        "data-node-id": node.id, tabindex: "0",
        "aria-label": node.type === "species" ? speciesName(node) : node.label
      });
      if (node.type === "species") {
        const rect = svgElement("rect", {
          x: x - 68, y: y - 20, width: 136, height: 40, rx: 7,
          class: "atlas-evo-species-card", stroke: node.colour
        });
        group.append(rect);
        group.append(svgElement("rect", {
          x: x - 68, y: y - 20, width: 4, height: 40, rx: 2,
          fill: node.colour, class: "atlas-evo-species-accent"
        }));
        const label = speciesName(node);
        addText(group, x + 2, y - 1, label.length > 19 ? label.slice(0, 18) + "…" : label, "atlas-evo-species-name");
        addText(group, x + 2, y + 12, String(node.taxonomicGroup || "animal").toUpperCase(), "atlas-evo-species-meta");
        addHandle(group, x, y - 20, "in", node.id);
        addHandle(group, x, y + 20, "out", node.id);
      } else {
        const colour = node.type === "extinction" ? "#d98278" : "#b7c8d0";
        const points = node.type === "extinction"
          ? [x + "," + (y - 13), (x + 13) + "," + y, x + "," + (y + 13), (x - 13) + "," + y].join(" ")
          : [x + "," + (y - 12), (x + 12) + "," + y, x + "," + (y + 12), (x - 12) + "," + y].join(" ");
        group.append(svgElement("polygon", {
          points, class: "atlas-evo-event-node", stroke: colour,
          fill: node.type === "extinction" ? "#5a2929" : "#263943"
        }));
        addText(group, x + 19, y + 4, node.type === "extinction" ? "EXTINCTION" : "DIVERGENCE",
          "atlas-evo-event-label", "start");
        addHandle(group, x, y - 13, "in", node.id);
        if (node.type === "divergence") addHandle(group, x, y + 13, "out", node.id);
      }
      nodeGroup.append(group);
    }
    graphLayer.append(nodeGroup);

    if (inferred?.nodes?.length) {
      const inferredGroup = svgElement("g", { class: "atlas-evo-inferred-nodes" });
      for (const node of inferred.nodes) {
        const x = Number(node.x) || GRAPH_WIDTH / 2;
        const y = ageToY(node.ageMyr);
        const selected = selectedInferredLineageId === node.id;
        const group = svgElement("g", {
          class: "atlas-evo-inferred-node" + (selected ? " is-selected" : ""),
          "data-inferred-node-id": node.id,
          tabindex: "0",
          role: "button",
          "aria-label": "Inspect inferred lineage " + (node.name || node.label || node.id)
        });
        group.append(svgElement("circle", {
          cx: x, cy: y, r: 6, fill: node.colour || "#b5c4a0",
          stroke: "#101a20", "stroke-width": 2
        }));
        const label = String(node.label || node.name || "Inferred lineage");
        addText(group, x + 11, y + 3, label.length > 30 ? label.slice(0, 29) + "…" : label,
          "atlas-evo-inferred-label", "start");
        inferredGroup.append(group);
      }
      graphLayer.append(inferredGroup);
    }
    applyTransform();
    updateGraphStatus();
    updateToolbarState();
  }

  function updateGraphStatus() {
    const speciesCount = graph.nodes.filter(node => node.type === "species").length;
    const pinCount = graph.locationPins.length;
    const connectionCount = graph.edges.length;
    const validation = validateEvolutionGraph(graph);
    const reconstruction = activeReconstruction();
    const inferredCount = reconstruction?.summary?.generatedBranches || 0;
    graphStatus.textContent = speciesCount + " species · " + connectionCount +
      " lineage connections · " + pinCount + " dated pins" +
      (reconstruction ? " · " + inferredCount + " inferred branches" : "");
    graphStatus.classList.toggle("has-errors", !validation.valid);
    graphStatus.title = validation.valid ? "Graph constraints are internally consistent." : validation.errors.join(" ");
  }
  function updateToolbarState() {
    commonAncestorButton.disabled = selectedSpecies().length < 2;
    undoButton.disabled = undoStack.length === 0;
    redoButton.disabled = redoStack.length === 0;
    pinButton.textContent = pinPlacementNodeId ? "Cancel pin placement" : "Place location pin";
    pinButton.classList.toggle("is-armed", Boolean(pinPlacementNodeId));
    pinButton.disabled = !pinPlacementNodeId && !selectedSpeciesNode();
    reconstructButton.textContent = solverWorker ? "Cancel run" : "Reconstruct";
    reconstructButton.classList.toggle("is-armed", Boolean(solverWorker));
    reconstructButton.disabled = !solverWorker && !climateArchive?.frames?.length;
  }
  function closeContextMenu() {
    contextMenu = null;
    menu.hidden = true;
    menu.replaceChildren();
  }
  function showContextMenu(event, items) {
    closeContextMenu();
    if (!items.length) return;
    const bounds = viewport.getBoundingClientRect();
    const left = clamp(event.clientX - bounds.left, 6, Math.max(6, bounds.width - 210));
    const top = clamp(event.clientY - bounds.top, 6, Math.max(6, bounds.height - items.length * 34 - 12));
    menu.style.left = left + "px";
    menu.style.top = top + "px";
    for (const item of items) {
      const option = button(item.label, "atlas-evo-menu-item" + (item.danger ? " is-danger" : ""));
      option.disabled = item.disabled === true;
      option.addEventListener("click", () => {
        closeContextMenu();
        try { item.run(); } catch (error) { setStatus(error.message || "The graph edit could not be applied."); }
      });
      menu.append(option);
    }
    menu.hidden = false;
  }
  function setStatus(message, isError = false) {
    saveStatus.textContent = message;
    saveStatus.classList.toggle("is-error", isError);
  }
  function captureHistory(snapshot) {
    undoStack.push(snapshot || JSON.stringify(graph));
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack.length = 0;
    updateToolbarState();
  }
  function save() {
    data.graph = graph;
    if (!suppressReconstructionStale && (data.evolutionarySimulations || []).length) {
      data.evolutionaryHistoryStale = true;
      data.lastEvolutionDiagnostics = null;
    }
    saveQueue = saveQueue.catch(() => {}).then(() => saveBiosphere(world.id, data)).then(() => {
      lastSaveError = null;
      setStatus("Saved");
      onIntellectualSpeciesChange?.(false);
    }).catch(error => {
      lastSaveError = error;
      setStatus("Save failed · " + (error.message || "Storage error"), true);
      console.error("Could not save the evolutionary constraint graph.", error);
    });
    return saveQueue;
  }
  function restoreGraphState(snapshot) {
    const restored = JSON.parse(snapshot);
    graph.schemaVersion = restored.schemaVersion;
    graph.planetId = restored.planetId;
    graph.maxAgeMyr = restored.maxAgeMyr;
    graph.canvasWidth = restored.canvasWidth || GRAPH_WIDTH;
    graph.nodes = restored.nodes || [];
    graph.edges = restored.edges || [];
    graph.locationPins = restored.locationPins || [];
    graph.createdAt = restored.createdAt || graph.createdAt;
    graph.updatedAt = restored.updatedAt || graph.updatedAt;
  }
  function commitEdit(callback, successMessage) {
    const before = JSON.stringify(graph);
    try {
      callback();
      const after = JSON.stringify(graph);
      if (after === before) return;
      captureHistory(before);
      potentialHabitatCache.clear();
      if (successMessage) setStatus(successMessage);
      save();
      renderGraph();
      renderDetails();
      drawMapOverlay();
    } catch (error) {
      restoreGraphState(before);
      selectedNodeIds = selectedNodeIds.filter(id => nodeById(id));
      if (pinPlacementNodeId && !nodeById(pinPlacementNodeId)) pinPlacementNodeId = null;
      setStatus(error.message || "The graph edit could not be applied.", true);
      renderGraph();
      renderDetails();
      drawMapOverlay();
    }
  }
  function restoreSnapshot(stack, otherStack) {
    if (!stack.length) return;
    otherStack.push(JSON.stringify(graph));
    const snapshot = stack.pop();
    const restored = JSON.parse(snapshot);
    graph.nodes = restored.nodes || [];
    graph.edges = restored.edges || [];
    graph.locationPins = restored.locationPins || [];
    graph.canvasWidth = restored.canvasWidth || GRAPH_WIDTH;
    graph.maxAgeMyr = Number(restored.maxAgeMyr) || maxAgeMyr;
    graph.updatedAt = restored.updatedAt || graph.updatedAt;
    selectedNodeIds = selectedNodeIds.filter(id => nodeById(id));
    pinPlacementNodeId = null;
    save();
    renderGraph();
    renderDetails();
    drawMapOverlay();
  }

  function nextNodeX(ageMyr) {
    const candidates = [900, 450, 1350, 675, 1125, 225, 1575, 780, 1020, 90, 1710];
    const nearby = graph.nodes.filter(node => Math.abs(Number(node.ageMyr) - ageMyr) < Math.max(2, maxAgeMyr * 0.035));
    return candidates.find(x => nearby.every(node => Math.abs(node.x - x) > 168)) ??
      clamp(90 + (graph.nodes.length % 11) * 160, 90, GRAPH_WIDTH - 90);
  }
  function addSpecies(ageMyr = mapAge, x = nextNodeX(ageMyr), parentId = null) {
    let newId = null;
    commitEdit(() => {
      const node = createEvolutionNode(graph, "species", { ageMyr, x });
      newId = node.id;
      if (parentId) connectEvolutionLineage(graph, parentId, node.id);
    }, "Species node added.");
    if (newId && nodeById(newId)) selectNodes([newId]);
    return newId;
  }
  function addDivergence(ageMyr, x, connectToOrigin = false) {
    let id = null;
    commitEdit(() => {
      const node = createEvolutionNode(graph, "divergence", { ageMyr, x });
      id = node.id;
      if (connectToOrigin) connectEvolutionLineage(graph, EVOLUTION_GRAPH_ORIGIN, id);
    }, "Divergence node added. Connect its branches to descendant species.");
    if (id && nodeById(id)) selectNodes([id]);
    return id;
  }
  function createCommonAncestor() {
    const descendants = selectedSpecies();
    if (descendants.length < 2) return;
    const blocked = descendants.filter(node =>
      graph.edges.some(edge => edge.to === node.id && edge.from !== EVOLUTION_GRAPH_ORIGIN)
    );
    if (blocked.length) {
      setStatus("Some selected species already have explicit ancestral nodes. Connect a new divergence above those ancestors instead of replacing them.", true);
      return;
    }
    const age = Math.min(maxAgeMyr, Math.max(...descendants.map(node => Number(node.ageMyr) || 0)) +
      Math.max(1, maxAgeMyr * 0.025));
    const x = descendants.reduce((sum, node) => sum + node.x, 0) / descendants.length;
    let ancestorId = null;
    commitEdit(() => {
      const descendantIds = new Set(descendants.map(node => node.id));
      graph.edges = graph.edges.filter(edge =>
        !(edge.to && descendantIds.has(edge.to) && edge.from === EVOLUTION_GRAPH_ORIGIN)
      );
      const ancestor = createEvolutionNode(graph, "divergence", { ageMyr: age, x, label: "Common ancestry" });
      ancestorId = ancestor.id;
      for (const descendant of descendants) connectEvolutionLineage(graph, ancestor.id, descendant.id);
    }, "Common ancestor created. Connect it to an older species or to the ancestral origin.");
    if (ancestorId && nodeById(ancestorId)) selectNodes([ancestorId]);
  }

  function selectNodes(ids, additive = false) {
    selectedInferredLineageId = null;
    const valid = ids.filter(id => nodeById(id));
    selectedNodeIds = additive
      ? [...new Set([...selectedNodeIds, ...valid])]
      : valid;
    onSelection?.();
    renderGraph();
    renderDetails();
    drawMapOverlay();
  }
  function removeSelectedSpecies() {
    const selected = selectedNodes();
    const species = selected.filter(node => node.type === "species");
    if (!species.length) return;
    commitEdit(() => {
      for (const node of species) removeEvolutionNode(graph, node.id);
      selectedNodeIds = selectedNodeIds.filter(id => !species.some(node => node.id === id));
      if (pinPlacementNodeId && !nodeById(pinPlacementNodeId)) pinPlacementNodeId = null;
    }, species.length === 1 ? "Species node removed." : species.length + " species nodes removed.");
  }
  function insertOnEdge(edgeId, type, point) {
    commitEdit(() => {
      const node = insertEvolutionNodeOnEdge(graph, edgeId, type, {
        ageMyr: yToAge(point.y), x: clamp(point.x, 90, GRAPH_WIDTH - 90),
        label: type === "extinction" ? "Extinction" : "Divergence"
      });
      selectedNodeIds = [node.id];
    }, type === "species" ? "Species inserted into the lineage." :
      type === "extinction" ? "Extinction endpoint added." : "Divergence added to the lineage.");
    renderDetails();
  }
  function addExtinctionFromNode(nodeId) {
    const source = nodeById(nodeId);
    if (!source || source.type === "extinction") return;
    const age = Math.max(0, source.ageMyr - Math.max(1, maxAgeMyr * 0.025));
    commitEdit(() => {
      const terminal = createEvolutionNode(graph, "extinction", {
        ageMyr: age, x: source.x, label: "Extinction"
      });
      connectEvolutionLineage(graph, source.id, terminal.id);
      selectedNodeIds = [terminal.id];
    }, "Extinction endpoint added. Any descendant branch ending here is extinct.");
  }
  function addExtinctionAlongEdge(edgeId, point) {
    const edge = graph.edges.find(item => item.id === edgeId);
    if (!edge) throw new Error("The selected lineage no longer exists.");
    const minimumAge = edge.to === EVOLUTION_GRAPH_PRESENT ? 0 : Number(nodeById(edge.to)?.ageMyr);
    const maximumAge = edge.from === EVOLUTION_GRAPH_ORIGIN ? maxAgeMyr : Number(nodeById(edge.from)?.ageMyr);
    const age = clamp(yToAge(point.y), minimumAge, maximumAge);
    if (age >= maximumAge - 1e-6) throw new Error("Place the extinction point younger than the branch's ancestor.");
    commitEdit(() => {
      const terminal = createEvolutionNode(graph, "extinction", {
        ageMyr: age, x: clamp(point.x, 90, GRAPH_WIDTH - 90), label: "Extinction"
      });
      connectEvolutionLineage(graph, edge.from, terminal.id);
      selectedNodeIds = [terminal.id];
    }, "Extinction endpoint added as a separate terminal branch.");
  }
  function handleContextMenu(event) {
    const edgeElement = event.target.closest("[data-edge-id]");
    const nodeElement = event.target.closest("[data-node-id]");
    const point = localPoint(event);
    event.preventDefault();
    if (edgeElement) {
      const edgeId = edgeElement.getAttribute("data-edge-id");
      showContextMenu(event, [
        { label: "Insert species on this lineage", run: () => insertOnEdge(edgeId, "species", point) },
        { label: "Add divergence here", run: () => insertOnEdge(edgeId, "divergence", point) },
        { label: "Add terminal extinction branch here", run: () => addExtinctionAlongEdge(edgeId, point) },
        { label: "Remove lineage connection", danger: true, run: () => commitEdit(() => disconnectEvolutionLineage(graph, edgeId), "Lineage connection removed.") }
      ]);
      return;
    }
    if (nodeElement) {
      const id = nodeElement.getAttribute("data-node-id");
      const node = nodeById(id);
      selectNodes([id]);
      const items = [];
      if (node.type === "species" || node.type === "divergence") {
        items.push({ label: "Add descendant species", run: () => {
          const age = Math.max(0, node.ageMyr - Math.max(1, maxAgeMyr * 0.04));
          addSpecies(age, clamp(node.x + 180, 90, GRAPH_WIDTH - 90), node.id);
        }});
        items.push({ label: "Add extinction endpoint", run: () => addExtinctionFromNode(id) });
      }
      items.push({ label: "Delete node", danger: true, run: () => {
        commitEdit(() => { removeEvolutionNode(graph, id); selectedNodeIds = []; }, "Node and its attached connections removed.");
      }});
      showContextMenu(event, items);
      return;
    }
    showContextMenu(event, [
      { label: "Add species here", run: () => addSpecies(yToAge(point.y), clamp(point.x, 90, GRAPH_WIDTH - 90)) },
      { label: "Add divergence here", run: () => addDivergence(yToAge(point.y), clamp(point.x, 90, GRAPH_WIDTH - 90)) },
      { label: "Start a lineage from the top", run: () => addDivergence(yToAge(point.y), clamp(point.x, 90, GRAPH_WIDTH - 90), true) },
      { label: "Fit graph", run: fitGraph }
    ]);
  }

  function appendReconstructionSummary() {
    const simulation = activeReconstruction();
    const panel = element("details", "atlas-evo-reconstruction-summary");
    const summary = element("summary", "", simulation
      ? "EVOLUTIONARY RECONSTRUCTION · " + simulation.summary.totalLineages + " lineages"
      : data.evolutionaryHistoryStale ? "RECONSTRUCTION OUT OF DATE" : "EVOLUTIONARY RECONSTRUCTION");
    panel.append(summary);
    if (simulation) {
      const metrics = element("div", "atlas-evo-inspector-counts");
      const values = [
        [simulation.summary.totalLineages, "lineages"],
        [simulation.summary.generatedBranches, "new branches"],
        [simulation.summary.timelineSteps, "time steps"],
        [simulation.summary.speciationEvents, "speciation events"],
        [simulation.summary.mutationAndAdaptationEvents, "trait changes"],
        [simulation.summary.extinctionEvents, "extinctions"],
        [simulation.summary.hardOccurrences, "hard pins"]
      ];
      for (const [value, label] of values) metrics.append(element("span", "", Number(value || 0).toLocaleString() + " " + label));
      panel.append(metrics);
      panel.append(element("p", "atlas-evo-help",
        "The map shows reconstructed population ranges at the selected geological date. Dashed branches and small nodes are inferred; solid nodes and connections are your constraints."));
      const interactionCount = element("p", "atlas-evo-help",
        "Potential trophic links at present: " + Number(simulation.summary.trophicInteractionsAtPresent || 0) +
        "; other ecological links: " + Math.max(0, Number(simulation.summary.ecologicalInteractionsAtPresent || 0) - Number(simulation.summary.trophicInteractionsAtPresent || 0)) +
        ". Temporal overlap pairs: " + Number(simulation.summary.temporalOverlapPairs || 0) +
        ". Population fields, regional population components, trait/genetic variation, food-web links, and dated events are stored at every saved step.");
      panel.append(interactionCount);
      const latestEvents = (simulation.events || []).slice(-18).reverse();
      if (latestEvents.length) {
        const eventList = element("div", "atlas-evo-reconstruction-events");
        for (const event of latestEvents) {
          const row = element("div", "atlas-evo-reconstruction-event");
          const title = String(event.type || "event").replaceAll("-", " ").toUpperCase();
          row.append(
            element("span", "atlas-evo-reconstruction-event-age", formatAge(event.ageMyr)),
            element("span", "atlas-evo-reconstruction-event-title", title),
            element("span", "atlas-evo-reconstruction-event-description",
              event.name || event.geneSymbol || event.trait || event.mechanism || event.lineageId || "")
          );
          eventList.append(row);
        }
        panel.append(eventList);
      }
      for (const warning of simulation.diagnostics?.warnings || []) {
        panel.append(element("p", "atlas-evo-validation", warning.message));
      }
      for (const note of simulation.diagnostics?.notes || []) {
        panel.append(element("p", "atlas-evo-help", note.message));
      }
    } else if (data.lastEvolutionDiagnostics) {
      const diagnostics = data.lastEvolutionDiagnostics;
      for (const warning of diagnostics.warnings || []) {
        panel.append(element("p", "atlas-evo-help", warning.message));
      }
      for (const error of diagnostics.errors || []) {
        panel.append(element("p", "atlas-evo-validation", error.message));
      }
      for (const warning of diagnostics.warnings || []) {
        panel.append(element("p", "atlas-evo-help", warning.message));
      }
      if (!diagnostics.errors?.length && !diagnostics.warnings?.length) {
        panel.append(element("p", "atlas-evo-help", "No completed reconstruction is available."));
      }
    } else {
      panel.append(element("p", "atlas-evo-help",
        "Reconstruction creates evolving populations, mutating phenotypes and candidate genes, new isolated branches, inferred ancestors, geographic ranges, and potential trophic relationships from the current graph and saved geological history."));
    }
    detailsBody.append(panel);
  }

  function renderDetails() {
    detailsBody.replaceChildren();
    appendReconstructionSummary();
    const nodes = selectedNodes();
    if (nodes.length > 1) {
      if (detailsTitle) detailsTitle.textContent = "MULTIPLE NODES";
      const species = nodes.filter(node => node.type === "species");
      detailsBody.append(element("div", "atlas-evo-inspector-heading", nodes.length + " selected nodes"));
      detailsBody.append(element("p", "atlas-evo-help",
        "Connect selected species through a newly created unnamed divergence point. The selected species remain distinct manifestations; the ancestor is a separate constraint node."));
      const common = button("Create common ancestor", "atlas-evo-button atlas-evo-button-primary");
      common.disabled = species.length < 2 || species.length !== nodes.length;
      common.addEventListener("click", createCommonAncestor);
      detailsBody.append(common);
      return;
    }
    const node = nodes[0];
    if (!node && selectedInferredLineageId) {
      const simulation = activeReconstruction();
      const lineage = simulation?.species?.find(item => item.id === selectedInferredLineageId);
      if (lineage) {
        if (detailsTitle) detailsTitle.textContent = "INFERRED LINEAGE";
        detailsBody.append(element("div", "atlas-evo-inspector-heading", lineage.name || lineage.id));
        detailsBody.append(element("p", "atlas-evo-help",
          String(lineage.taxonomicGroup || "other").toUpperCase() + " · " +
          (lineage.kind || (lineage.constrained ? "constrained species" : "generated lineage"))));
        const metadata = [
          ["Emergence", formatAge(lineage.birthAgeMyr)],
          ["Last observed", formatAge(lineage.lastRecordedAgeMyr)],
          ["Extinction", lineage.extinctionAgeMyr == null ? "Not extinct in reconstruction" : formatAge(lineage.extinctionAgeMyr)],
          ["Parent lineage", lineage.parentLineageId || "Inferred root"],
          ["Maximum population", Number(lineage.maximumPopulation || 0).toLocaleString()],
          ["Recorded variations", Number(lineage.totalVariations || 0).toLocaleString()]
        ];
        const metadataGrid = element("div", "atlas-evo-inferred-metadata");
        for (const [label, value] of metadata) {
          metadataGrid.append(
            element("span", "atlas-evo-field-label", label.toUpperCase()),
            element("span", "atlas-evo-inferred-metadata-value", value)
          );
        }
        detailsBody.append(metadataGrid);
        const go = button("Go to emergence", "atlas-evo-button");
        go.addEventListener("click", () => onRequestAge?.(lineage.birthAgeMyr));
        detailsBody.append(go);

        const profileHeading = element("div", "atlas-evo-inspector-heading", "INFERRED PHENOTYPE");
        detailsBody.append(profileHeading);
        const fields = phenotypeFieldsForGroup(lineage.taxonomicGroup);
        for (const field of fields) {
          const value = lineage.phenotype?.[field.id];
          if (!value) continue;
          const match = field.options.find(([id]) => id === value);
          if (!match) continue;
          const row = element("div", "atlas-evo-inferred-trait");
          row.append(element("span", "atlas-evo-field-label", field.label.toUpperCase()),
            element("span", "atlas-evo-inferred-metadata-value", match[1]));
          detailsBody.append(row);
        }
        if (lineage.phenotypeDescription) detailsBody.append(element("p", "atlas-evo-help", lineage.phenotypeDescription));

        const quantitative = element("div", "atlas-evo-inferred-quantitative");
        quantitative.append(element("div", "atlas-evo-inspector-heading", "QUANTITATIVE TRAITS"));
        const unitByTrait = {
          bodyMassKg: "kg", thermalOptimumC: "°C", thermalToleranceC: "°C",
          moistureOptimumMmYr: "mm/year", moistureToleranceMmYr: "mm/year",
          dispersalKmPerMyr: "km/Myr", generationTimeYears: "years",
          reproductiveOutput: "relative"
        };
        for (const [key, value] of Object.entries(lineage.quantitativeTraits || {})) {
          const row = element("div", "atlas-evo-inferred-trait");
          row.append(element("span", "atlas-evo-field-label", key.replaceAll(/([A-Z])/g, " $1").toUpperCase()),
            element("span", "atlas-evo-inferred-metadata-value",
              Number(value).toPrecision(4) + " " + (unitByTrait[key] || "")));
          quantitative.append(row);
        }
        detailsBody.append(quantitative);

        const geneCatalog = geneCatalogForGroup(lineage.taxonomicGroup);
        const geneHeading = element("div", "atlas-evo-inspector-heading", "CANDIDATE GENE MARKERS");
        detailsBody.append(geneHeading);
        if (lineage.genes?.length) {
          for (const marker of lineage.genes) {
            const gene = geneCatalog.find(item => item.id === marker.geneId);
            const variant = gene?.variants.find(item => item.id === marker.variantId);
            if (!gene || !variant) continue;
            detailsBody.append(element("p", "atlas-evo-help",
              gene.symbol + " · " + gene.name + " — " + variant.label + ". " + variant.description));
          }
        } else {
          detailsBody.append(element("p", "atlas-evo-help", "No explicit candidate-locus markers were inferred for this lineage."));
        }

        const snapshot = snapshotForReconstruction(simulation, mapAge);
        const population = snapshot?.lineages?.find(item => item.speciesId === lineage.id);
        detailsBody.append(element("div", "atlas-evo-inspector-heading", "POPULATIONS AT " + formatAge(snapshot?.ageMyr ?? mapAge).toUpperCase()));
        if (population?.populations?.length) {
          for (const region of population.populations.slice(0, 20)) {
            detailsBody.append(element("p", "atlas-evo-help",
              region.name + " · " + Number(region.population).toLocaleString() + " relative abundance · " +
              region.cellCount + " cells · " + region.centroid.lat.toFixed(1) + "° lat, " +
              region.centroid.lon.toFixed(1) + "° lon"));
          }
        } else {
          detailsBody.append(element("p", "atlas-evo-help", "No extant regional populations at the selected date."));
        }
        return;
      }
      selectedInferredLineageId = null;
    }
    if (!node) {
      if (detailsTitle) detailsTitle.textContent = "NODE INSPECTOR";
      detailsBody.append(element("div", "atlas-evo-empty-title", "No node selected"));
      detailsBody.append(element("p", "atlas-evo-help",
        "Add a species, right-click a lineage to insert a species or divergence, or drag a connection from an output handle to a descendant."));
      const counts = element("div", "atlas-evo-inspector-counts");
      counts.append(
        element("span", "", graph.nodes.filter(item => item.type === "species").length + " species"),
        element("span", "", graph.nodes.filter(item => item.type === "divergence").length + " divergence points"),
        element("span", "", graph.locationPins.length + " dated pins")
      );
      detailsBody.append(counts);
      const validation = validateEvolutionGraph(graph);
      if (!validation.valid) detailsBody.append(element("p", "atlas-evo-validation", validation.errors.join(" ")));
      return;
    }
    if (detailsTitle) detailsTitle.textContent = node.type === "species" ? "SPECIES INSPECTOR" :
      node.type === "divergence" ? "DIVERGENCE CONSTRAINT" : "EXTINCTION CONSTRAINT";

    const heading = element("div", "atlas-evo-inspector-heading",
      node.type === "species" ? speciesName(node) : node.label || (node.type === "divergence" ? "Divergence" : "Extinction"));
    detailsBody.append(heading);
    const ageField = element("label", "atlas-evo-field");
    ageField.append(element("span", "atlas-evo-field-label", "GEOLOGICAL AGE (MILLION YEARS AGO)"));
    const ageInput = element("input", "atlas-evo-input");
    ageInput.type = "number";
    ageInput.min = "0";
    ageInput.max = String(maxAgeMyr);
    ageInput.step = "0.1";
    ageInput.value = String(Number(node.ageMyr).toFixed(3));
    ageField.append(ageInput);
    const go = button("Go to this date", "atlas-evo-button");
    go.addEventListener("click", () => onRequestAge?.(node.ageMyr));
    const timeRow = element("div", "atlas-evo-inspector-actions");
    timeRow.append(ageField, go);
    detailsBody.append(timeRow);
    ageInput.addEventListener("change", () => commitEdit(() => {
      if (node.type === "species") moveEvolutionSpeciesInTime(graph, node.id, Number(ageInput.value));
      else moveEvolutionNodeInTime(graph, node.id, Number(ageInput.value));
    }, "Node time updated."));

    if (node.type === "species") {
      const nameField = element("label", "atlas-evo-field");
      nameField.append(element("span", "atlas-evo-field-label", "SPECIES NAME"));
      const nameInput = element("input", "atlas-evo-input");
      nameInput.type = "text";
      nameInput.maxLength = 100;
      nameInput.value = String(node.name || "");
      nameInput.addEventListener("change", () => commitEdit(() => {
        node.name = nameInput.value.trim().slice(0, 100) || "Unnamed species";
      }, "Species name updated."));
      nameField.append(nameInput);
      detailsBody.append(nameField);

      const groupField = element("label", "atlas-evo-field");
      groupField.append(element("span", "atlas-evo-field-label", "TAXONOMIC GROUP"));
      const groupSelect = element("select", "atlas-evo-input");
      for (const [value, label] of [
        ["animal", "Animal"], ["plant", "Plant"], ["fungus", "Fungus"],
        ["microbe", "Microbe"], ["other", "Other"]
      ]) {
        const option = element("option", "", label);
        option.value = value;
        groupSelect.append(option);
      }
      groupSelect.value = node.taxonomicGroup || "animal";
      groupSelect.addEventListener("change", () => commitEdit(() => {
        node.taxonomicGroup = groupSelect.value;
        node.phenotype = normalizeSpeciesPhenotype(node.phenotype, node.taxonomicGroup);
        node.genes = normalizeSpeciesGenes(node.genes, node.taxonomicGroup);
      }, "Taxonomic group updated; incompatible phenotype and gene selections were cleared."));
      groupField.append(groupSelect);
      detailsBody.append(groupField);

      detailsBody.append(element("div", "atlas-evo-inspector-heading", "PHENOTYPE TRAITS"));
      detailsBody.append(element("p", "atlas-evo-help",
        "Choose structured traits for this taxonomic group. Leave a trait unspecified when it is unknown or not applicable."));
      const phenotypeFields = phenotypeFieldsForGroup(node.taxonomicGroup);
      node.phenotype = normalizeSpeciesPhenotype(node.phenotype, node.taxonomicGroup);
      for (const field of phenotypeFields) {
        const wrapper = element("label", "atlas-evo-field");
        wrapper.append(element("span", "atlas-evo-field-label", field.label.toUpperCase()));
        const control = element("select", "atlas-evo-input");
        const unspecified = element("option", "", "Not specified");
        unspecified.value = "";
        control.append(unspecified);
        for (const [value, label] of field.options) {
          const option = element("option", "", label);
          option.value = value;
          control.append(option);
        }
        control.value = node.phenotype[field.id] || "";
        control.addEventListener("change", () => commitEdit(() => {
          node.phenotype = normalizeSpeciesPhenotype(
            Object.assign({}, node.phenotype || {}, { [field.id]: control.value }),
            node.taxonomicGroup
          );
        }, field.label + " phenotype updated."));
        wrapper.append(control);
        detailsBody.append(wrapper);
      }

      const descriptionField = element("label", "atlas-evo-field");
      descriptionField.append(element("span", "atlas-evo-field-label", "PHENOTYPE DESCRIPTION"));
      const descriptionInput = element("textarea", "atlas-evo-input");
      descriptionInput.rows = 4;
      descriptionInput.maxLength = 3000;
      descriptionInput.placeholder = "A concise free-form description of the species' overall appearance or unusual traits.";
      descriptionInput.value = node.phenotypeDescription || "";
      descriptionInput.addEventListener("change", () => commitEdit(() => {
        node.phenotypeDescription = descriptionInput.value.slice(0, 3000);
      }, "Phenotype description updated."));
      descriptionField.append(descriptionInput);
      detailsBody.append(descriptionField);

      const geneSection = element("section", "atlas-evo-gene-section");
      geneSection.append(element("div", "atlas-evo-inspector-heading", "GENETIC MARKERS"));
      geneSection.append(element("p", "atlas-evo-help",
        "Add candidate loci and choose a modeled variant state. These markers describe a simplified genetic profile, not a complete genome; effects depend on lineage and genetic background."));
      const geneCatalog = geneCatalogForGroup(node.taxonomicGroup);
      node.genes = normalizeSpeciesGenes(node.genes, node.taxonomicGroup);
      const geneAddRow = element("div", "atlas-evo-gene-add-row");
      const geneSelect = element("select", "atlas-evo-input");
      geneSelect.setAttribute("aria-label", "Gene marker");
      const genePlaceholder = element("option", "", "Choose a gene / locus");
      genePlaceholder.value = "";
      geneSelect.append(genePlaceholder);
      const existingGeneIds = new Set(node.genes.map(item => item.geneId));
      for (const gene of geneCatalog.filter(item => !existingGeneIds.has(item.id))) {
        const option = element("option", "", gene.symbol + " — " + gene.name);
        option.value = gene.id;
        option.title = gene.function;
        geneSelect.append(option);
      }
      const variantSelect = element("select", "atlas-evo-input");
      variantSelect.setAttribute("aria-label", "Gene variant state");
      const geneHelp = element("p", "atlas-evo-help", "Select a locus to see what it models.");
      const addGeneButton = button("+ Add gene", "atlas-evo-button");
      const updateGeneHelp = () => {
        const selectedGene = geneCatalog.find(item => item.id === geneSelect.value);
        const selectedVariant = selectedGene?.variants.find(item => item.id === variantSelect.value);
        geneHelp.textContent = selectedGene
          ? selectedGene.function + (selectedVariant ? " " + selectedVariant.description : "")
          : "Select a locus to see what it models.";
      };
      const updateGeneVariants = () => {
        variantSelect.replaceChildren();
        const selectedGene = geneCatalog.find(item => item.id === geneSelect.value);
        for (const variant of selectedGene?.variants || []) {
          const option = element("option", "", variant.label);
          option.value = variant.id;
          option.title = variant.description;
          variantSelect.append(option);
        }
        if (!selectedGene) variantSelect.append(element("option", "", "Choose a gene first"));
        addGeneButton.disabled = !selectedGene;
        updateGeneHelp();
      };
      addGeneButton.disabled = true;
      geneSelect.addEventListener("change", updateGeneVariants);
      variantSelect.addEventListener("change", updateGeneHelp);
      addGeneButton.addEventListener("click", () => {
        if (!geneSelect.value || !variantSelect.value) return;
        const marker = { geneId: geneSelect.value, variantId: variantSelect.value };
        commitEdit(() => {
          node.genes = normalizeSpeciesGenes([...(node.genes || []), marker], node.taxonomicGroup);
        }, "Gene marker added.");
      });
      geneAddRow.append(geneSelect, variantSelect, addGeneButton);
      geneSection.append(geneAddRow, geneHelp);

      const geneList = element("div", "atlas-evo-gene-list");
      for (const marker of node.genes) {
        const gene = geneCatalog.find(item => item.id === marker.geneId);
        const variant = gene?.variants.find(item => item.id === marker.variantId);
        if (!gene || !variant) continue;
        const row = element("div", "atlas-evo-gene-marker");
        const details = element("div", "atlas-evo-gene-marker-details");
        details.append(
          element("div", "atlas-evo-gene-marker-title", gene.symbol + " · " + gene.name + " — " + variant.label),
          element("p", "atlas-evo-help", variant.description)
        );
        const removeButton = button("Remove", "atlas-evo-icon-button", "Remove this gene marker");
        removeButton.addEventListener("click", () => commitEdit(() => {
          node.genes = (node.genes || []).filter(item => item.geneId !== gene.id);
        }, "Gene marker removed."));
        row.append(details, removeButton);
        geneList.append(row);
      }
      if (!geneList.childElementCount) geneList.append(element("p", "atlas-evo-help", "No gene markers selected."));
      geneSection.append(geneList);
      detailsBody.append(geneSection);

      const domestication = node.domestication || { enabled: false, resources: [], description: "" };
      const domesticationToggle = element("label", "atlas-evo-domestication-toggle");
      const domesticationCheckbox = element("input", "atlas-evo-domestication-checkbox");
      domesticationCheckbox.type = "checkbox";
      domesticationCheckbox.checked = domestication.enabled === true;
      domesticationToggle.append(domesticationCheckbox, element("span", "", "Domesticated / cultivated"));
      detailsBody.append(domesticationToggle);
      domesticationCheckbox.addEventListener("change", () => commitEdit(() => {
        node.domestication = Object.assign({}, node.domestication || {}, {
          enabled: domesticationCheckbox.checked
        });
      }, domesticationCheckbox.checked ? "Domestication enabled." : "Domestication disabled."));

      if (domestication.enabled) {
        const domesticationPanel = element("section", "atlas-evo-domestication-panel");
        domesticationPanel.append(element("div", "atlas-evo-inspector-heading", "RESOURCES / USES"));
        domesticationPanel.append(element("p", "atlas-evo-help",
          "Select everything people obtain from or use this species for."));
        const resourceGrid = element("div", "atlas-evo-domestication-resources");
        for (const [resourceId, resourceLabel] of EVOLUTION_DOMESTICATION_RESOURCES) {
          const label = element("label", "atlas-evo-domestication-resource");
          const checkbox = element("input", "");
          checkbox.type = "checkbox";
          checkbox.value = resourceId;
          checkbox.checked = (domestication.resources || []).includes(resourceId);
          label.append(checkbox, element("span", "", resourceLabel));
          resourceGrid.append(label);
        }
        const descriptionField = element("label", "atlas-evo-field");
        descriptionField.append(element("span", "atlas-evo-field-label", "DESCRIPTION"));
        const descriptionInput = element("textarea", "atlas-evo-input");
        descriptionInput.rows = 3;
        descriptionInput.maxLength = 500;
        descriptionInput.placeholder = "Briefly describe how people use, manage, or cultivate this species.";
        descriptionInput.value = domestication.description || "";
        descriptionField.append(descriptionInput);
        const saveDomesticationDetails = (message) => {
          const before = JSON.stringify(graph);
          node.domestication = {
            enabled: true,
            resources: Array.from(resourceGrid.querySelectorAll("input:checked")).map(input => input.value),
            description: descriptionInput.value.slice(0, 500)
          };
          if (JSON.stringify(graph) === before) return;
          captureHistory(before);
          save();
          setStatus(message);
        };
        resourceGrid.addEventListener("change", () => saveDomesticationDetails("Domestication resources updated."));
        descriptionInput.addEventListener("change", () => saveDomesticationDetails("Domestication description updated."));
        domesticationPanel.append(resourceGrid, descriptionField);
        detailsBody.append(domesticationPanel);
      }

      const preferences = node.environmentalPreferences || {
        temperatureC: { min: null, max: null },
        precipitationMmYr: { min: null, max: null },
        surface: "any"
      };
      const climateHeading = element("div", "atlas-evo-inspector-heading", "CLIMATE PREFERENCES");
      detailsBody.append(climateHeading);
      const climateFields = [
        ["Minimum temperature (°C)", "temperatureC", "min", "0.1"],
        ["Maximum temperature (°C)", "temperatureC", "max", "0.1"],
        ["Minimum precipitation (mm/year)", "precipitationMmYr", "min", "1"],
        ["Maximum precipitation (mm/year)", "precipitationMmYr", "max", "1"]
      ];
      for (const [label, group, bound, step] of climateFields) {
        const wrapper = element("label", "atlas-evo-field");
        wrapper.append(element("span", "atlas-evo-field-label", label.toUpperCase()));
        const control = element("input", "atlas-evo-input");
        control.type = "number";
        control.step = step;
        const current = preferences[group]?.[bound];
        control.value = current == null ? "" : String(current);
        control.placeholder = "No limit";
        control.addEventListener("change", () => {
          const value = control.value.trim() === "" ? null : Number(control.value);
          if (value !== null && !Number.isFinite(value)) return;
          const next = structuredClone(node.environmentalPreferences || {
            temperatureC: { min: null, max: null },
            precipitationMmYr: { min: null, max: null },
            surface: "any"
          });
          next[group][bound] = value;
          const limits = next[group];
          if (limits.min !== null && limits.max !== null && limits.min > limits.max) {
            setStatus("The minimum " + group + " value cannot exceed its maximum.", true);
            renderDetails();
            return;
          }
          commitEdit(() => { node.environmentalPreferences = next; }, "Climate preferences updated.");
        });
        wrapper.append(control);
        detailsBody.append(wrapper);
      }
      const surfaceField = element("label", "atlas-evo-field");
      surfaceField.append(element("span", "atlas-evo-field-label", "SURFACE"));
      const surfaceSelect = element("select", "atlas-evo-input");
      for (const [value, label] of [["any", "Land or ocean"], ["land", "Land only"], ["ocean", "Ocean only"]]) {
        const option = element("option", "", label);
        option.value = value;
        surfaceSelect.append(option);
      }
      surfaceSelect.value = preferences.surface || "any";
      surfaceSelect.addEventListener("change", () => commitEdit(() => {
        node.environmentalPreferences = Object.assign({}, node.environmentalPreferences || {}, { surface: surfaceSelect.value });
      }, "Climate surface preference updated."));
      surfaceField.append(surfaceSelect);
      detailsBody.append(surfaceField);
      const pinCount = graph.locationPins.filter(pin => pin.speciesNodeId === node.id).length;
      const pinNote = element("p", "atlas-evo-help",
        pinCount + " dated location pins. Placing a pin highlights and enforces these climate preferences at that geological date. The simulator will infer ranges between pins. Moving this species to a different geological date clears all of its pins; place them again for the new time.");
      detailsBody.append(pinNote);
      const deleteButton = button("Delete species node", "atlas-evo-button atlas-evo-button-danger");
      deleteButton.addEventListener("click", removeSelectedSpecies);
      detailsBody.append(deleteButton);
    } else {
      detailsBody.append(element("p", "atlas-evo-help",
        node.type === "divergence"
          ? "This is an unnamed ancestral lineage or divergence event. Connect it to an older species or the ancestral origin, then connect its descendants below."
          : "This is a terminal extinction constraint. Descendant branches cannot continue beyond this point."));
      const deleteButton = button("Delete node", "atlas-evo-button atlas-evo-button-danger");
      deleteButton.addEventListener("click", () => commitEdit(() => {
        removeEvolutionNode(graph, node.id);
        selectedNodeIds = [];
      }, "Node and its attached connections removed."));
      detailsBody.append(deleteButton);
    }
  }

  function fitGraph() {
    graphTransform = { x: 0, y: 0, scale: 1 };
    applyTransform();
  }
  function undo() { restoreSnapshot(undoStack, redoStack); }
  function redo() { restoreSnapshot(redoStack, undoStack); }

  function drawLocationPin(context, x, y, colour, selected) {
    context.save();
    context.translate(x, y);
    context.beginPath();
    context.arc(0, 0, selected ? 7 : 5, 0, Math.PI * 2);
    context.fillStyle = colour;
    context.fill();
    context.lineWidth = selected ? 2.5 : 1.5;
    context.strokeStyle = "#081117";
    context.stroke();
    if (selected) {
      context.beginPath();
      context.arc(0, 0, 11, 0, Math.PI * 2);
      context.strokeStyle = "#f1d58e";
      context.lineWidth = 1;
      context.stroke();
    }
    context.restore();
  }
  function projectedPoint(longitude, latitude, width, height) {
    let lon = (longitude - mapView.centralMeridian) * Math.PI / 180;
    while (lon > Math.PI) lon -= Math.PI * 2;
    while (lon < -Math.PI) lon += Math.PI * 2;
    const lat = (mapView.flipPoles ? -latitude : latitude) * Math.PI / 180;
    const aspect = width / height;
    const mapAspect = mapView.projection === "equal-earth" ? 2.055 : 2;
    let px, py;
    if (mapView.projection === "equal-earth") {
      const theta = Math.asin(Math.sqrt(3) / 2 * Math.sin(lat));
      const t2 = theta * theta, t6 = t2 * t2 * t2, t8 = t6 * t2;
      const a1 = 1.340264, a2 = -.081106, a3 = .000893, a4 = .003796;
      const denominator = 3 * (a1 + 3 * a2 * t2 + 7 * a3 * t6 + 9 * a4 * t8);
      px = (2 * Math.sqrt(3) * Math.cos(theta) * lon / denominator) / 2.70663;
      py = theta * (a1 + a2 * t2 + a3 * t6 + a4 * t8) / 1.31736;
    } else {
      px = lon / Math.PI;
      py = lat / (Math.PI / 2);
    }
    const qx = aspect > mapAspect ? px * mapAspect / aspect : px;
    const qy = aspect > mapAspect ? py : py * aspect / mapAspect;
    return { x: (qx + 1) * width / 2, y: (1 - qy) * height / 2, inside: Math.abs(px) <= 1.001 && Math.abs(py) <= 1.001 };
  }
  function habitatFor(species) {
    if (!species || !climateArchive?.frames?.length || !climateMesh?.xyz) return null;
    const key = species.id + ":" + mapAge.toFixed(3);
    if (!potentialHabitatCache.has(key)) {
      potentialHabitatCache.set(key, potentialClimateHabitat(species, mapAge, climateArchive, climateMesh, maxAgeMyr));
    }
    return potentialHabitatCache.get(key);
  }
  function nearestClimateCell(point) {
    const count = Number(climateMesh?.numCells) || 0;
    const xyz = climateMesh?.xyz;
    if (!count || !xyz || xyz.length < count * 3) return -1;
    const lon = point.lon * Math.PI / 180, lat = point.lat * Math.PI / 180;
    const x = Math.cos(lat) * Math.cos(lon), y = Math.cos(lat) * Math.sin(lon), z = Math.sin(lat);
    let best = -1, bestDot = -Infinity;
    for (let index = 0; index < count; index++) {
      const dot = xyz[index * 3] * x + xyz[index * 3 + 1] * y + xyz[index * 3 + 2] * z;
      if (dot > bestDot) { bestDot = dot; best = index; }
    }
    return best;
  }
  function drawPotentialHabitat(context, species, width, height) {
    const habitat = habitatFor(species);
    if (habitat?.status !== "measured" || !habitat.points?.length) return;

    // Climate values live at mesh-cell centres. Overlap their projected footprints
    // into one filled path so the preview reads as a habitable region, not scattered dots.
    const cellCount = Number(climateMesh?.numCells) || Number(habitat.totalCells) || habitat.points.length;
    const cellRadius = Math.sqrt(4 * Math.PI / Math.max(1, cellCount)) *
      width / (2 * Math.PI) * 1.5;
    const radius = clamp(cellRadius * 1.65, 2.5, 18);

    context.save();
    context.beginPath();
    for (const cell of habitat.points) {
      const point = projectedPoint(cell.lon, cell.lat, width, height);
      if (!point.inside) continue;
      context.moveTo(point.x + radius, point.y);
      context.arc(point.x, point.y, radius, 0, Math.PI * 2);
    }
    context.fillStyle = "rgba(74, 196, 139, 0.40)";
    context.shadowColor = "rgba(56, 190, 129, 0.24)";
    context.shadowBlur = Math.min(5, radius * 0.35);
    context.fill();
    context.restore();
  }
  function screenToGeographic(event) {
    const bounds = mapCanvas.getBoundingClientRect(), aspect = bounds.width / bounds.height;
    let px = (event.clientX - bounds.left) / bounds.width * 2 - 1;
    let py = 1 - (event.clientY - bounds.top) / bounds.height * 2;
    const mapAspect = mapView.projection === "equal-earth" ? 2.055 : 2;
    if (aspect > mapAspect) px *= aspect / mapAspect;
    else py *= mapAspect / aspect;
    if (Math.abs(px) > 1 || Math.abs(py) > 1) return null;
    let longitude, latitude;
    if (mapView.projection === "equal-earth") {
      const x = px * 2.70663, y = py * 1.31736;
      let theta = y;
      const a1 = 1.340264, a2 = -.081106, a3 = .000893, a4 = .003796;
      for (let i = 0; i < 6; i++) {
        const t2 = theta * theta, t6 = t2 * t2 * t2, t8 = t6 * t2;
        const value = theta * (a1 + a2 * t2 + a3 * t6 + a4 * t8) - y;
        const derivative = a1 + 3 * a2 * t2 + 7 * a3 * t6 + 9 * a4 * t8;
        theta -= value / derivative;
      }
      const t2 = theta * theta, t6 = t2 * t2 * t2, t8 = t6 * t2;
      const denominator = 3 * (a1 + 3 * a2 * t2 + 7 * a3 * t6 + 9 * a4 * t8);
      latitude = Math.asin(clamp(2 / Math.sqrt(3) * Math.sin(theta), -1, 1));
      longitude = x * denominator / (2 * Math.sqrt(3) * Math.cos(theta));
    } else {
      longitude = px * Math.PI;
      latitude = py * Math.PI / 2;
    }
    if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return null;
    let lon = normalizeLongitude(longitude * 180 / Math.PI + mapView.centralMeridian);
    let lat = latitude * 180 / Math.PI;
    if (mapView.flipPoles) lat = -lat;
    return { lon: Number(lon.toFixed(4)), lat: Number(lat.toFixed(4)) };
  }
  function drawReconstructedPopulations(context, width, height) {
    const simulation = activeReconstruction();
    const snapshot = snapshotForReconstruction(simulation, mapAge);
    if (!snapshot || !climateMesh?.xyz) return;
    const cellCount = Number(climateMesh.numCells) || 0;
    if (!cellCount) return;
    const radius = clamp(Math.sqrt(4 * Math.PI / cellCount) * width / (2 * Math.PI) * 1.55, 2, 11);
    for (const lineage of snapshot.lineages || []) {
      const field = lineage.cellPopulation;
      if (!field?.values) continue;
      const match = String(lineage.colour || "#9bb8c1").match(/^#([0-9a-f]{6})$/i);
      const isSelected = selectedInferredLineageId === lineage.id;
      const hex = match ? match[1] : "9bb8c1";
      const red = parseInt(hex.slice(0, 2), 16), green = parseInt(hex.slice(2, 4), 16), blue = parseInt(hex.slice(4, 6), 16);
      context.save();
      context.beginPath();
      const drawCell = (cellId, amount) => {
        if (amount < 1) return;
        const offset = cellId * 3;
        const lon = Math.atan2(climateMesh.xyz[offset + 1], climateMesh.xyz[offset]) * 180 / Math.PI;
        const lat = Math.asin(clamp(climateMesh.xyz[offset + 2], -1, 1)) * 180 / Math.PI;
        const point = projectedPoint(lon, lat, width, height);
        if (!point.inside) return;
        context.moveTo(point.x + radius, point.y);
        context.arc(point.x, point.y, radius, 0, Math.PI * 2);
      };
      if (field.encoding === "u16-sparse" && field.indices?.length === field.values.length) {
        const scale = Number(field.scale) || 1;
        for (let i = 0; i < field.values.length; i++) drawCell(Number(field.indices[i]), Number(field.values[i]) * scale);
      } else if (field.values.length === cellCount) {
        const scale = Number(field.scale) || 1;
        for (let cellId = 0; cellId < cellCount; cellId++) drawCell(cellId, Number(field.values[cellId]) * scale);
      }
      context.fillStyle = "rgba(" + red + ", " + green + ", " + blue + ", " + (isSelected ? "0.48" : "0.16") + ")";
      context.fill();
      context.restore();
    }
  }

  function drawMapOverlay() {
    if (destroyed) return;
    const bounds = mapCanvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.max(1, Math.round(bounds.width * ratio));
    const height = Math.max(1, Math.round(bounds.height * ratio));
    if (overlay.width !== width || overlay.height !== height) {
      overlay.width = width;
      overlay.height = height;
    }
    const context = overlay.getContext("2d");
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, bounds.width, bounds.height);
    const selected = new Set(selectedSpecies().map(node => node.id));
    drawReconstructedPopulations(context, bounds.width, bounds.height);
    const activePinSpecies = nodeById(pinPlacementNodeId);
    if (activePinSpecies?.type === "species" && hasClimatePreferences(activePinSpecies)) {
      drawPotentialHabitat(context, activePinSpecies, bounds.width, bounds.height);
    }
    const tolerance = Math.max(.002, maxAgeMyr / Math.max(2, climateArchive?.frames?.length || 2) * .18);
    for (const pin of graph.locationPins) {
      if (Math.abs(Number(pin.ageMyr) - mapAge) > tolerance) continue;
      if (selected.size && !selected.has(pin.speciesNodeId)) continue;
      const species = nodeById(pin.speciesNodeId);
      if (!species) continue;
      const point = projectedPoint(pin.lon, pin.lat, bounds.width, bounds.height);
      if (point.inside) drawLocationPin(context, point.x, point.y, species.colour || "#8fc6d8", selected.has(species.id));
    }
  }
  function handleMapClick(event) {
    if (destroyed || !pinPlacementNodeId) return;
    const species = nodeById(pinPlacementNodeId);
    if (!species || species.type !== "species") {
      pinPlacementNodeId = null;
      updateToolbarState();
      setStatus("Select a species node before placing a location pin.", true);
      return;
    }
    const bounds = mapCanvas.getBoundingClientRect();
    const clickX = event.clientX - bounds.left, clickY = event.clientY - bounds.top;
    const tolerance = Math.max(.002, maxAgeMyr / Math.max(2, climateArchive?.frames?.length || 2) * .18);
    const existing = graph.locationPins
      .filter(pin => pin.speciesNodeId === species.id && Math.abs(pin.ageMyr - mapAge) <= tolerance)
      .map(pin => ({ pin, point: projectedPoint(pin.lon, pin.lat, bounds.width, bounds.height) }))
      .filter(item => item.point.inside)
      .map(item => ({ ...item, distance: Math.hypot(item.point.x - clickX, item.point.y - clickY) }))
      .filter(item => item.distance <= 13)
      .sort((a, b) => a.distance - b.distance)[0];
    if (existing) {
      commitEdit(() => {
        graph.locationPins = graph.locationPins.filter(pin => pin.id !== existing.pin.id);
      }, "Dated location pin removed.");
      return;
    }
    const point = screenToGeographic(event);
    if (!point) return;
    if (hasClimatePreferences(species)) {
      const habitat = habitatFor(species);
      if (habitat?.status === "measured") {
        const cellId = nearestClimateCell(point);
        if (!habitat.suitableCellIds?.includes(cellId)) {
          setStatus("That location is outside this species' climate preferences at " + formatAge(mapAge) + ". Choose a highlighted area.", true);
          return;
        }
      } else {
        setStatus("Climate suitability could not be measured for this date. The dated pin can still be recorded.", true);
      }
    }
    commitEdit(() => {
      addEvolutionLocationPin(graph, {
        speciesNodeId: species.id, ageMyr: mapAge, lon: point.lon, lat: point.lat
      });
    }, speciesName(species) + " pinned at " + formatAge(mapAge) + ".");
  }

  function startConnection(event, handle) {
    const handleType = handle.getAttribute("data-handle");
    if (!["out", "origin"].includes(handleType)) return;
    event.preventDefault();
    event.stopPropagation();
    connectionDraft = {
      from: handleType === "origin" ? EVOLUTION_GRAPH_ORIGIN : handle.getAttribute("data-node-id"),
      pointerId: event.pointerId
    };
    tempConnectionPath = svgElement("path", { class: "atlas-evo-edge atlas-evo-edge-draft" });
    graphLayer.append(tempConnectionPath);
    svg.setPointerCapture(event.pointerId);
  }
  function finishConnection(event) {
    if (!connectionDraft || event.pointerId !== connectionDraft.pointerId) return;
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest?.("[data-handle]");
    const targetType = target?.getAttribute("data-handle");
    const to = targetType === "present" ? EVOLUTION_GRAPH_PRESENT :
      targetType === "in" ? target.getAttribute("data-node-id") : null;
    const from = connectionDraft.from;
    connectionDraft = null;
    tempConnectionPath?.remove();
    tempConnectionPath = null;
    try {
      if (to) commitEdit(() => connectEvolutionLineage(graph, from, to), "Ancestry connection added.");
      else renderGraph();
    } catch (error) {
      setStatus(error.message || "The ancestry connection could not be added.", true);
      renderGraph();
    }
  }

  svg.addEventListener("click", event => {
    if (event.target.closest("[data-handle]")) return;
    const inferredElement = event.target.closest("[data-inferred-node-id]");
    if (inferredElement) {
      selectedNodeIds = [];
      selectedInferredLineageId = inferredElement.getAttribute("data-inferred-node-id");
      onSelection?.();
      renderGraph();
      renderDetails();
      drawMapOverlay();
      return;
    }
    const nodeElement = event.target.closest("[data-node-id]");
    if (!nodeElement) {
      if (contextMenu && !event.target.closest(".atlas-evo-context-menu")) closeContextMenu();
      if (!event.target.closest("[data-inferred-node-id]")) selectedInferredLineageId = null;
      return;
    }
    const id = nodeElement.getAttribute("data-node-id");
    selectNodes([id], event.ctrlKey || event.metaKey);
  });
  svg.addEventListener("dblclick", event => {
    const inferredElement = event.target.closest("[data-inferred-node-id]");
    if (inferredElement) {
      const lineage = activeReconstruction()?.species?.find(item =>
        item.id === inferredElement.getAttribute("data-inferred-node-id")
      );
      if (lineage) onRequestAge?.(lineage.birthAgeMyr);
      return;
    }
    const nodeElement = event.target.closest("[data-node-id]");
    if (nodeElement) {
      const node = nodeById(nodeElement.getAttribute("data-node-id"));
      if (node) onRequestAge?.(node.ageMyr);
    }
  });
  svg.addEventListener("contextmenu", handleContextMenu);
  svg.addEventListener("pointerdown", event => {
    const handle = event.target.closest("[data-handle]");
    if (handle) {
      startConnection(event, handle);
      return;
    }
    const inferredElement = event.target.closest("[data-inferred-node-id]");
    if (inferredElement && event.button === 0) return;
    const nodeElement = event.target.closest("[data-node-id]");
    if (nodeElement && event.button === 0) {
      const id = nodeElement.getAttribute("data-node-id");
      const node = nodeById(id);
      if (!node) return;
      if (event.ctrlKey || event.metaKey) {
        selectNodes([id], true);
        return;
      }
      selectedNodeIds = [id];
      onSelection?.();
      const point = localPoint(event);
      dragState = {
        kind: "node", id, pointerId: event.pointerId,
        offsetX: point.x - node.x,
        startAgeMyr: Number(node.ageMyr),
        before: JSON.stringify(graph)
      };
      svg.setPointerCapture(event.pointerId);
      renderGraph();
      renderDetails();
      return;
    }
    if (event.button === 0 && !event.target.closest("[data-edge-id]")) {
      closeContextMenu();
      const point = graphPoint(event);
      panState = {
        pointerId: event.pointerId, startX: point.x, startY: point.y,
        x: graphTransform.x, y: graphTransform.y
      };
      svg.setPointerCapture(event.pointerId);
    }
  });
  svg.addEventListener("pointermove", event => {
    if (connectionDraft && event.pointerId === connectionDraft.pointerId && tempConnectionPath) {
      const point = localPoint(event);
      const start = endpointPoint(connectionDraft.from, "out");
      const bend = Math.max(24, Math.abs(point.y - start.y) * .42);
      tempConnectionPath.setAttribute("d", "M " + start.x + " " + start.y +
        " C " + start.x + " " + (start.y + bend) + ", " + point.x + " " + (point.y - bend) +
        ", " + point.x + " " + point.y);
      return;
    }
    if (dragState?.kind === "node" && event.pointerId === dragState.pointerId) {
      const node = nodeById(dragState.id);
      if (!node) return;
      const point = localPoint(event);
      node.x = clamp(point.x - dragState.offsetX, 75, GRAPH_WIDTH - 75);
      try {
        moveEvolutionNodeInTime(graph, node.id, yToAge(point.y));
      } catch (error) {
        setStatus(error.message || "This node cannot move to that date.", true);
      }
      renderGraph();
      return;
    }
    if (panState && event.pointerId === panState.pointerId) {
      const point = graphPoint(event);
      graphTransform.x = panState.x + point.x - panState.startX;
      graphTransform.y = panState.y + point.y - panState.startY;
      applyTransform();
    }
  });
  function finishPointer(event) {
    if (connectionDraft) {
      finishConnection(event);
      return;
    }
    if (dragState?.kind === "node" && event.pointerId === dragState.pointerId) {
      const before = dragState.before;
      const movedNode = nodeById(dragState.id);
      const speciesAgeChanged = movedNode?.type === "species" &&
        Math.abs(Number(movedNode.ageMyr) - Number(dragState.startAgeMyr)) > 1e-6;
      if (speciesAgeChanged) {
        moveEvolutionSpeciesInTime(graph, movedNode.id, movedNode.ageMyr, dragState.startAgeMyr);
      }
      dragState = null;
      if (before !== JSON.stringify(graph)) {
        undoStack.push(before);
        if (undoStack.length > MAX_HISTORY) undoStack.shift();
        redoStack.length = 0;
        save();
      }
      if (speciesAgeChanged) {
        // A changed species date invalidates all of its old geographic observations.
        // The map follows the new date and the user must place fresh pins.
        mapAge = clamp(Number(movedNode.ageMyr) || 0, 0, maxAgeMyr);
        potentialHabitatCache.clear();
        onRequestAge?.(mapAge);
      }
      renderGraph();
      renderDetails();
      drawMapOverlay();
      return;
    }
    if (panState && event.pointerId === panState.pointerId) panState = null;
  }
  svg.addEventListener("pointerup", finishPointer);
  svg.addEventListener("pointercancel", finishPointer);
  svg.addEventListener("wheel", event => {
    event.preventDefault();
    const point = graphPoint(event);
    const factor = event.deltaY < 0 ? 1.1 : 1 / 1.1;
    const nextScale = clamp(graphTransform.scale * factor, .55, 2.5);
    const ratio = nextScale / graphTransform.scale;
    graphTransform.x = point.x - (point.x - graphTransform.x) * ratio;
    graphTransform.y = point.y - (point.y - graphTransform.y) * ratio;
    graphTransform.scale = nextScale;
    applyTransform();
  }, { passive: false });

  function handleKeyboard(event) {
    const target = event.target;
    if (target && (target.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(target.tagName))) return;
    if (event.key === "Backspace" || event.key === "Delete") {
      if (selectedNodes().some(node => node.type === "species")) {
        event.preventDefault();
        removeSelectedSpecies();
      }
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) redo(); else undo();
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "y") {
      event.preventDefault();
      redo();
    } else if (event.key === "Escape") {
      pinPlacementNodeId = null;
      closeContextMenu();
      renderGraph();
      updateToolbarState();
    }
  }
  rightPanel.addEventListener("keydown", handleKeyboard);
  viewport.addEventListener("click", event => {
    if (!event.target.closest(".atlas-evo-context-menu")) closeContextMenu();
  });

  pinButton.addEventListener("click", () => {
    if (pinPlacementNodeId) {
      pinPlacementNodeId = null;
      setStatus("Location pin placement cancelled.");
    } else {
      const species = selectedSpeciesNode();
      if (!species) {
        setStatus("Select one species node before placing a location pin.", true);
        return;
      }
      pinPlacementNodeId = species.id;
      if (hasClimatePreferences(species)) {
        const habitat = habitatFor(species);
        setStatus(habitat?.status === "measured"
          ? "Suitable climate is highlighted for " + speciesName(species) + " at " + formatAge(mapAge) + ". Click a highlighted area to add a dated pin."
          : "Climate history is unavailable for this date. You can still place a dated pin.");
      } else {
        setStatus("No climate limits are set for " + speciesName(species) + ". Add climate preferences in the inspector to highlight and enforce suitable habitat.");
      }
      drawMapOverlay();
    }
    updateToolbarState();
  });
  async function runOrCancelReconstruction() {
    if (solverWorker) {
      solverWorker.terminate();
      solverWorker = null;
      setStatus("Evolutionary reconstruction cancelled.");
      updateToolbarState();
      renderGraph();
      renderDetails();
      drawMapOverlay();
      return;
    }
    if (!climateArchive?.frames?.length || !climateMesh?.xyz) {
      setStatus("Saved geological and paleoclimate history is not ready yet.", true);
      return;
    }
    let worker;
    try {
      worker = new Worker(new URL("./evolution-solver-worker.js", import.meta.url), { type: "module" });
    } catch (error) {
      setStatus("Could not start the evolution worker: " + (error.message || error), true);
      return;
    }
    solverWorker = worker;
    const reconstructionInputFingerprint = fingerprintEvolutionInputs(
      graph, climateArchive, climateMesh, maxAgeMyr
    );
    data.lastEvolutionDiagnostics = null;
    setStatus("Preparing spatial evolutionary reconstruction…");
    updateToolbarState();
    worker.onmessage = async event => {
      const message = event.data || {};
      if (message.type === "progress") {
        const progress = message.progress || {};
        const percent = Math.round((Number(progress.progress) || 0) * 100);
        setStatus("Reconstructing · " + percent + "% · " +
          Number(progress.livingLineages || 0) + " living lineages · " +
          Number(progress.generatedBranches || 0) + " new branches");
        return;
      }
      if (solverWorker !== worker) return;
      solverWorker = null;
      worker.terminate();
      if (message.type === "failure") {
        data.lastEvolutionDiagnostics = {
          errors: [{ code: "solver-failure", message: message.error?.message || "The reconstruction worker failed." }],
          warnings: [], notes: []
        };
        if ((data.evolutionarySimulations || []).length) data.evolutionaryHistoryStale = true;
        suppressReconstructionStale = true;
        await save();
        suppressReconstructionStale = false;
        setStatus(message.error?.message || "The reconstruction worker failed.", true);
      } else if (message.type === "complete") {
        const result = message.result || {};
        data.lastEvolutionDiagnostics = result.diagnostics || { errors: [], warnings: [], notes: [] };
        if (!result.simulation) {
          if ((data.evolutionarySimulations || []).length) data.evolutionaryHistoryStale = true;
          suppressReconstructionStale = true;
          await save();
          suppressReconstructionStale = false;
          const errors = data.lastEvolutionDiagnostics.errors || [];
          setStatus("Reconstruction blocked by " + errors.length + " contradictory or unavailable constraints.", true);
        } else if (result.simulation.inputFingerprint !== fingerprintEvolutionInputs(
          graph, climateArchive, climateMesh, maxAgeMyr
        ) || result.simulation.inputFingerprint !== reconstructionInputFingerprint) {
          data.evolutionaryHistoryStale = true;
          data.lastEvolutionDiagnostics = {
            errors: [],
            warnings: [{
              code: "inputs-changed-during-reconstruction",
              message: "The graph or geological data changed while reconstruction was running. This result was discarded; run it again against the current constraints."
            }],
            notes: []
          };
          suppressReconstructionStale = true;
          await save();
          suppressReconstructionStale = false;
          setStatus("Reconstruction discarded because its inputs changed during the run.", true);
        } else {
          const simulations = data.evolutionarySimulations || [];
          data.evolutionarySimulations = [...simulations, result.simulation].slice(-3);
          data.activeEvolutionSimulationId = result.simulation.id;
          data.evolutionaryHistoryStale = false;
          suppressReconstructionStale = true;
          await save();
          suppressReconstructionStale = false;
          setStatus("Reconstruction complete · " + result.simulation.summary.totalLineages +
            " lineages · " + result.simulation.summary.generatedBranches + " generated branches · " +
            result.simulation.summary.timelineSteps + " time steps.");
        }
      }
      updateToolbarState();
      renderGraph();
      renderDetails();
      drawMapOverlay();
    };
    worker.onerror = async event => {
      if (solverWorker !== worker) return;
      solverWorker = null;
      worker.terminate();
      data.lastEvolutionDiagnostics = {
        errors: [{ code: "worker-error", message: event.message || "The evolutionary worker stopped unexpectedly." }],
        warnings: [], notes: []
      };
      if ((data.evolutionarySimulations || []).length) data.evolutionaryHistoryStale = true;
      suppressReconstructionStale = true;
      await save();
      suppressReconstructionStale = false;
      setStatus(event.message || "The evolutionary worker stopped unexpectedly.", true);
      updateToolbarState();
      renderDetails();
    };
    worker.postMessage({
      type: "run",
      graph: JSON.parse(JSON.stringify(graph)),
      climate: climateArchive,
      mesh: climateMesh,
      options: { seed: world.seed + "|" + planet.id }
    });
  }

  reconstructButton.addEventListener("click", runOrCancelReconstruction);
  addSpeciesButton.addEventListener("click", () => addSpecies(mapAge));
  commonAncestorButton.addEventListener("click", createCommonAncestor);
  undoButton.addEventListener("click", undo);
  redoButton.addEventListener("click", redo);
  fitButton.addEventListener("click", fitGraph);
  if (rightClose) rightClose.setAttribute("aria-label", "Close lineage editor");

  mapCanvas.addEventListener("click", handleMapClick);
  const overlayObserver = new ResizeObserver(drawMapOverlay);
  overlayObserver.observe(mapCanvas);

  function setMapOptions(next) {
    mapView = Object.assign({}, mapView, next || {});
    drawMapOverlay();
  }
  function setMapTime(age) {
    mapAge = clamp(Number(age) || 0, 0, maxAgeMyr);
    potentialHabitatCache.clear();
    renderGraph();
    drawMapOverlay();
  }
  function setClimateHistory(climate, mesh, maximumAge) {
    climateArchive = climate || null;
    climateMesh = mesh || null;
    potentialHabitatCache.clear();
    maxAgeMyr = Math.max(1, Number(maximumAge) || 300);
    graph.maxAgeMyr = maxAgeMyr;
    if ((data.evolutionarySimulations || []).length && climateArchive?.frames?.length && climateMesh?.xyz) {
      try {
        const active = data.evolutionarySimulations.find(item => item.id === data.activeEvolutionSimulationId) ||
          data.evolutionarySimulations.at(-1);
        data.evolutionaryHistoryStale = !active ||
          active.inputFingerprint !== fingerprintEvolutionInputs(graph, climateArchive, climateMesh, maxAgeMyr);
      } catch {
        data.evolutionaryHistoryStale = true;
      }
    }
    updateToolbarState();
    renderGraph();
    renderDetails();
    drawMapOverlay();
  }

  renderGraph();
  renderDetails();
  drawMapOverlay();
  updateToolbarState();
  onIntellectualSpeciesChange?.(false);

  return {
    setMapOptions,
    setMapTime,
    setClimateHistory,
    async flush() {
      await saveQueue;
      if (lastSaveError) throw lastSaveError;
    },
    async cleanup() {
      if (destroyed) return;
      destroyed = true;
      if (solverWorker) {
        solverWorker.terminate();
        solverWorker = null;
      }
      mapCanvas.removeEventListener("click", handleMapClick);
      overlayObserver.disconnect();
      overlay.remove();
      closeContextMenu();
      await saveQueue;
      if (lastSaveError) throw lastSaveError;
    }
  };
}
