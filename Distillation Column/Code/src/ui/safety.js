// Safety layer: hazards around the column, where they are in the 3D lab, and the safeguards that control them.
// Positions follow the scene layout (plant.js buildFrame/buildReboiler/buildTop, lab.js).
import * as THREE from 'three';

export const CATS = {
  falls: ['Falls & trips', '#f2c200'],
  burns: ['Hot surfaces & steam', '#ff6b4a'],
  fire: ['Flammable vapour', '#ff3b5c'],
  process: ['Process upsets', '#c99bff'],
  emergency: ['Emergency equipment', '#3fb950'],
};

// `at(plant)` returns the world position of the marker; `drill` is an optional fault to rehearse in the twin
const ALL = [
  { id: 'stairs', cat: 'falls', name: 'Staircase to the mezzanine',
    at: (p) => new THREE.Vector3(-2.45, p.decks[0] * 0.5, 0.35 + p.decks[0] * 0.55),
    risk: 'Slips, trips and falls on stairs and walking surfaces are among the most common workplace injuries in industry, often while carrying samples or tools.',
    safeguards: ['Handrails on both sides; keep one hand on the rail (three points of contact going up the ship ladder)', 'Anti-slip treads, good lighting, no spills or hoses on the steps', 'Never carry sample bottles in both hands: use a tote or a bottle carrier'] },
  { id: 'edge', cat: 'falls', name: 'Mezzanine edges and openings',
    at: (p) => new THREE.Vector3(2.2, p.decks[0] + 0.55, 0.45),
    risk: 'A fall from the 2 m deck, or a dropped tool or bottle falling onto people below.',
    safeguards: ['Guardrails at 42 in (1.07 m) with a mid-rail, as OSHA requires', 'Toe boards stop tools and bottles rolling off the deck', 'Keep the opening around the column closed off; no work underneath during sampling above'] },
  { id: 'ladder', cat: 'falls', name: 'Ship ladder to the column-top platform',
    at: (p) => new THREE.Vector3(-0.15, (p.decks[0] + p.decks[1]) / 2, -0.7),
    risk: 'A steep ladder up to the condenser and reflux splitter: falls while climbing, and dropped objects.',
    safeguards: ['Three points of contact; nothing carried in the hands', 'Platform guardrails on the open sides', 'Climb only with the column at a safe state, and with a second person in the lab'] },
  { id: 'reboiler', cat: 'burns', name: 'Reboiler and bottoms (≈ 100 °C)',
    at: (p) => new THREE.Vector3(0, p.reb.yb + p.reb.H * 0.6, 0.25),
    risk: 'Burns from bare metal and glass near 100 °C, and from hot bottoms liquid when sampling or draining.',
    safeguards: ['Insulation or guards on hot surfaces; hot-surface signs', 'Heat-resistant gloves and face shield when sampling hot liquid', 'Let bottoms cool before draining'] },
  { id: 'steam', cat: 'burns', name: 'Steam supply to the reboiler',
    at: (p) => new THREE.Vector3(0.45, p.reb.yb + 0.15, -0.35),
    risk: 'Steam at about 2 bar (≈ 120 °C) in the reboiler supply and condensate lines: scalds from leaks or opening the wrong valve.',
    safeguards: ['Insulated, labelled steam lines', 'Open steam valves slowly; drain condensate first to avoid water hammer', 'Isolation valve within reach of the operator'] },
  { id: 'vent', cat: 'fire', name: 'Ethanol vapour at the condenser vent',
    at: (p) => new THREE.Vector3(p.cond.cx, p.cond.cy1 + 0.12, 0),
    risk: 'If cooling water fails, ethanol vapour leaves through the vent. Ethanol vapour is flammable: the distillate is above its flash point at room temperature.',
    safeguards: ['Cooling-water low-flow alarm, with a reboiler trip interlock', 'Good ventilation; no ignition sources near the vent or the product receivers', 'Know the shutdown sequence: heat off first, cooling water on last'],
    drill: 'f_cw', drillText: 'Rehearse it: cooling-water failure' },
  { id: 'flood', cat: 'process', name: 'Flooding and high pressure drop',
    at: (p) => new THREE.Vector3(0, p.trayY(1) - 0.05, 0),
    risk: 'Too much boil-up floods the trays: pressure drop and reboiler pressure rise, liquid is carried overhead, and the column becomes unstable.',
    safeguards: ['ΔP and flood alarms (the twin flags “near flood”)', 'Raise duty in small steps and watch ΔP', 'Vented condenser keeps the top at atmospheric pressure'] },
  { id: 'heater', cat: 'process', name: 'Reboiler running low (dry boiling)',
    at: (p) => new THREE.Vector3(-0.3, p.reb.yb + 0.05, 0),
    risk: 'Heating with too little liquid in the reboiler overheats the vessel; the level loop and a low-level alarm protect against it.',
    safeguards: ['Low-level alarm and heater trip', 'Level controller LIC-101 in Auto during operation', 'Check the level before turning on the steam'],
    drill: 'f_heater', drillText: 'Rehearse it: heater trip' },
  { id: 'floor', cat: 'falls', name: 'Floor drain, hoses and cables',
    at: () => new THREE.Vector3(1.4, 0.05, 0.75),
    risk: 'Trip hazards on the floor around the skid: the drain trench, sample hoses and cables, and wet floors after cleaning.',
    safeguards: ['Covered drain grating flush with the floor', 'Route hoses and cables overhead or in covers', 'Clean up spills at once; wet-floor signs'] },
  { id: 'shower', cat: 'emergency', name: 'Safety shower and eyewash',
    at: () => new THREE.Vector3(-1.45, 1.6, 1.45),
    risk: 'Emergency equipment only helps if it is reachable within seconds: chemical splash to the eyes or skin.',
    safeguards: ['Keep the path clear; reachable in about 10 seconds', 'Flush for 15 minutes; test weekly', 'Know where it is before you start'] },
  { id: 'estop', cat: 'emergency', name: 'Control cabinet and emergency stop',
    at: () => new THREE.Vector3(2.35, 0.95, -1.55),
    risk: 'In an emergency the heat must come off first: the e-stop and the control panel must be reachable and known.',
    safeguards: ['E-stop cuts heater/steam; cooling water stays on', 'Lockout/tagout before maintenance on the heater or pumps', 'Never block the cabinet with carts or samples'] },
];

// the research twin shows the column only: keep the hazards that belong to it
export const HAZARDS = ALL.filter((h) => !['stairs', 'edge', 'ladder', 'floor', 'shower', 'estop'].includes(h.id));
