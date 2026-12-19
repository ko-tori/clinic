import React, { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Compass,
  Eye,
  GitBranch,
  HelpCircle,
  Lock,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Target,
  Trophy,
  XCircle,
} from 'lucide-react';
import { formatSessionDate } from '../../lib/clinicAlgorithms';

const ROLES = [
  { id: 'S', label: 'Setter', short: 'S', color: '#22d3ee', bg: 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200' },
  { id: 'OH1', label: 'Outside 1', short: 'OH1', color: '#34d399', bg: 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200' },
  { id: 'OH2', label: 'Outside 2', short: 'OH2', color: '#10b981', bg: 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200' },
  { id: 'MB1', label: 'Middle 1', short: 'MB1', color: '#a78bfa', bg: 'bg-violet-500/20 border-violet-400/50 text-violet-200' },
  { id: 'MB2', label: 'Middle 2', short: 'MB2', color: '#c084fc', bg: 'bg-purple-500/20 border-purple-400/50 text-purple-200' },
  { id: 'OPP', label: 'Opposite', short: 'OPP', color: '#fbbf24', bg: 'bg-amber-500/20 border-amber-400/50 text-amber-200' },
];

const LIBERO_ROLE = {
  id: 'L',
  label: 'Libero',
  short: 'L',
  color: '#f472b6',
  bg: 'bg-pink-500/20 border-pink-400/50 text-pink-200',
};

const SELECTABLE_ROLES = [...ROLES, LIBERO_ROLE];

const ROLE_BY_ID = Object.fromEntries(SELECTABLE_ROLES.map((r) => [r.id, r]));

// Zone assignments for each 5-1 rotation (zone 1=RB, 2=RF, 3=MF, 4=LF, 5=LB, 6=MB)
const ROTATIONS = {
  1: {
    name: 'Rotation 1',
    short: 'R1',
    setterZone: 1,
    summary: 'Setter serves / starts in Zone 1 (Right Back). OH1 pulls back to pass right; OPP hits from Left Pin. In this rotation, OH1 (2) will often communicate "stay" or "switch" to OPP (4) to determine whether they will stay or switch after the ball is first returned to the opposing side.',
    zones: { 1: 'S', 2: 'OH1', 3: 'MB1', 4: 'OPP', 5: 'OH2', 6: 'MB2' },
    preServe: {
      1: { x: 83, y: 108, tip: 'Serve from behind the endline on the right side, then step straight up into Right Back base.' },
      2: { x: 58, y: 28, tip: 'Stagger slightly behind OPP (4) on the outside track; if switching, go behind OPP past MB1 then curve to Left Front base. Note: sometimes OH takes the inside switch to punish teams that often overpass or setter dump.' },
      3: { x: 50, y: 7, tip: 'Stand at the net in the middle — already in Middle Front base.' },
      4: { x: 40, y: 17, tip: 'Take the inside track closer to MB1 (3) so you and OH1 (2) do not collide; if switching, cut past MB1 to Right Front base. Note: sometimes OH takes the inside switch to punish teams that often overpass or setter dump.' },
      5: { x: 31, y: 90, tip: 'Start deep at base depth near the vertical line between Left Back and Middle Back, then shift right to Middle Back base.' },
      6: { x: 38, y: 50, tip: 'Start up at base depth near the vertical line between Left Back and Middle Back, then shift left to Left Back base.' },
    },
    serveReceive: {
      1: { x: 94, y: 68, tip: 'Tuck on the right edge behind OH1 (2) and right of Libero (6), then release to target on serve contact.' },
      2: { x: 80, y: 60, tip: 'Pull back to pass right side aligned with back-row receivers while staying in front of Setter (1). Usually stays on the right pin and does not switch to base with OPP unless communicated.' },
      3: { x: 36, y: 20, tip: 'Start between OPP (4) and OH1 (2) then transition to hit middle.' },
      4: { x: 7, y: 20, tip: 'Start all the way to the left of MB1 (3) and in front of OH2 (5); hits from Left Pin in R1. Usually does not switch to base with OH1 unless communicated.' },
      5: { x: 22, y: 60, tip: 'Pass Left Back, staying behind OPP (4) and left of Libero (6).' },
      6: { x: 50, y: 60, tip: 'Libero anchors Middle Back pass between OH2 (5) and Setter (1).' },
    },
  },
  2: {
    name: 'Rotation 2',
    short: 'R2',
    setterZone: 6,
    summary: 'Setter pushes up from Zone 6 (Middle Back) behind OPP (3). OH2, Libero, and OH1 form the 3-person pass.',
    zones: { 6: 'S', 1: 'OH1', 2: 'MB1', 3: 'OPP', 4: 'OH2', 5: 'MB2' },
    preServe: {
      1: { x: 82, y: 108, tip: 'Serve from behind the endline on the right side, then move into Middle Back base.' },
      2: { x: 57, y: 7, tip: 'Stand near the middle at the net slightly to the right (Zone 2 side), then slide left to Middle Front base.' },
      3: { x: 47, y: 20, tip: 'Start close behind MB1 (2) on the left, then go horizontally past MB1 and curve toward the net into Right Front base.' },
      4: { x: 18, y: 7, tip: 'Already home at Left Front base — stay left of OPP (3) and ready to block.' },
      5: { x: 17, y: 50, tip: 'Already home at Left Back base — stay left of Setter (6) and behind OH2 (4).' },
      6: { x: 80, y: 50, tip: 'Start up at base depth on the right side, right of Libero (5), ready in Right Back base.' },
    },
    serveReceive: {
      6: { x: 66, y: 18, tip: 'Push up right behind OPP (3) in Zone 7, staying right of Libero (5) and left of OH1 (1).' },
      1: { x: 78, y: 60, tip: 'Pass Right Back aligned with Libero (5), staying right of Setter (6) and behind MB1 (2).' },
      2: { x: 93, y: 33, tip: 'Start all the way to the right around the 10 ft line, right of OPP (3) and in front of OH1 (1), then run left to transition to middle.' },
      3: { x: 80, y: 7, tip: 'Start at the net on the right side (in front of Setter (6) and left of MB1 (2)), then transition to hit right side.' },
      4: { x: 22, y: 54, tip: 'Pull back and left to pass Left, staying left of OPP (3) and in front of Libero (5).' },
      5: { x: 50, y: 60, tip: 'Libero passes in the center behind OH2 (4) and left of Setter (6).' },
    },
  },
  3: {
    name: 'Rotation 3',
    short: 'R3',
    setterZone: 5,
    summary: 'Setter (5) pushes up behind MB2 (4) while OH2 (3) pulls back left to pass — S and OH2 swap diagonally as Setter releases to target and OH2 receives with OH1 and Libero.',
    zones: { 5: 'S', 6: 'OH1', 1: 'MB1', 2: 'OPP', 3: 'OH2', 4: 'MB2' },
    preServe: {
      1: { x: 17, y: 108, tip: 'Serve from behind the endline on the left side, then go straight up into Left Back base.' },
      2: { x: 82, y: 7, tip: 'Already home at Right Front base — stay right of OH2 (3) and ready to block.' },
      3: { x: 53, y: 20, tip: 'Start close behind MB2 (4) on the right, then go horizontally past MB2 and curve toward the net into Left Front base.' },
      4: { x: 43, y: 7, tip: 'Stand near the middle at the net slightly to the left (Zone 4 side), then slide right to Middle Front base.' },
      5: { x: 42, y: 50, tip: 'Start up at base depth close to center (left of OH1 (6)), then sprint across to Right Back base.' },
      6: { x: 50, y: 90, tip: 'Start deep in Middle Back base while Setter (5) runs across to Right Back.' },
    },
    serveReceive: {
      5: { x: 42, y: 20, tip: 'Push up near center just behind MB2 (4) and left of OH1 (6), then release to target on contact.' },
      6: { x: 52, y: 60, tip: 'Pass Middle Back between Setter (5) and Libero (1), behind OH2 (3).' },
      1: { x: 80, y: 60, tip: 'Libero passes Right Back aligned with OH1 (6), staying right of OH1 (6) and behind OPP (2).' },
      2: { x: 86, y: 18, tip: 'Stay right of OH2 (3) and in front of Libero (1) ready to hit Right Pin.' },
      3: { x: 20, y: 54, tip: 'Pull back and left just inside MB2 (4), staying left of OPP (2) and in front of OH1 (6).' },
      4: { x: 10, y: 12, tip: 'Tuck in the front-left corner in front of Setter (5) and left of OH2 (3), then transition to middle.' },
    },
  },
  4: {
    name: 'Rotation 4',
    short: 'R4',
    setterZone: 4,
    summary: 'S and MB2 stack on the front left; OH2 pulls back to pass left while back row (OH1, Libero, OPP) shifts right. This is the standard setup, often called "stack". There are many alternatives such as having OPP (1) serve-receive while the front row players swap in the center.',
    zones: { 4: 'S', 5: 'OH1', 6: 'MB1', 1: 'OPP', 2: 'OH2', 3: 'MB2' },
    preServe: {
      1: { x: 83, y: 108, tip: 'Serve from behind the endline on the right side, then step straight up into Right Back base.' },
      2: { x: 58, y: 28, tip: 'Stagger slightly behind Setter (4) on the outside track, going behind S past MB2 then curving to Left Front base. Note: sometimes OH takes the inside switch to punish teams that often overpass or setter dump.' },
      3: { x: 50, y: 7, tip: 'Stand at the net in the middle — already in Middle Front base.' },
      4: { x: 40, y: 17, tip: 'Take the inside track closer to MB2 (3) so you and OH2 (2) do not collide, cutting past MB2 to Right Front base. Note: sometimes OH takes the inside switch to punish teams that often overpass or setter dump.' },
      5: { x: 31, y: 90, tip: 'Start deep at base depth near the vertical line between Left Back and Middle Back, then shift right to Middle Back base.' },
      6: { x: 38, y: 50, tip: 'Start up at base depth near the vertical line between Left Back and Middle Back, then shift left to Left Back base.' },
    },
    serveReceive: {
      4: { x: 9, y: 10, tip: 'Stack on the front left at the net left of MB2 (3) and in front of OH1 (5), then release to target.' },
      5: { x: 52, y: 60, tip: 'Shift right to pass Middle Back aligned with Libero (6), staying behind Setter (4).' },
      6: { x: 78, y: 60, tip: 'Libero shifts right to pass Right Back between OH1 (5) and OPP (1), behind MB2 (3).' },
      1: { x: 90, y: 93, tip: 'Tuck on the back line deep right behind OH2 (2) and right of Libero (6); available for back-row D attack.' },
      2: { x: 22, y: 60, tip: 'Pull back and left just right of MB2 (3) and in front of OPP (1), ready to hit Left Pin.' },
      3: { x: 16, y: 16, tip: 'Stack on the front left between Setter (4) and OH2 (2), then transition to middle.' },
    },
  },
  5: {
    name: 'Rotation 5',
    short: 'R5',
    setterZone: 3,
    summary: 'Setter is Front Middle (Zone 3) near target. OH1, Libero, and OH2 pass; OPP drops to the back line in Zone 6.',
    zones: { 3: 'S', 4: 'OH1', 5: 'MB1', 6: 'OPP', 1: 'OH2', 2: 'MB2' },
    preServe: {
      1: { x: 82, y: 108, tip: 'Serve from behind the endline on the right side, then move into Middle Back base.' },
      2: { x: 57, y: 7, tip: 'Stand near the middle at the net slightly to the right (Zone 2 side), then slide left to Middle Front base.' },
      3: { x: 47, y: 20, tip: 'Start close behind MB2 (2) on the left, then go horizontally past MB2 and curve toward the net into Right Front base.' },
      4: { x: 18, y: 7, tip: 'Already home at Left Front base — stay left of Setter (3) and ready to block.' },
      5: { x: 17, y: 50, tip: 'Already home at Left Back base — stay left of OPP (6) and behind OH1 (4).' },
      6: { x: 80, y: 50, tip: 'Start up at base depth on the right side, right of Libero (5), ready in Right Back base.' },
    },
    serveReceive: {
      3: { x: 62, y: 7, tip: 'Start at the net near setting target between OH1 (4) and MB2 (2), in front of OPP (6).' },
      4: { x: 22, y: 54, tip: 'Pull back and left to pass Left, staying left of Setter (3) and in front of Libero (5).' },
      5: { x: 50, y: 60, tip: 'Libero passes Middle Back aligned with OH2 (1), behind OH1 (4) and left of OPP (6).' },
      6: { x: 62, y: 93, tip: 'Drop to the back line out of passers’ way behind Setter (3), between Libero (5) and OH2 (1).' },
      1: { x: 78, y: 60, tip: 'Pass Right Back aligned with Libero (5), staying right of OPP (6) and behind MB2 (2).' },
      2: { x: 82, y: 18, tip: 'Stay right of Setter (3) and in front of OH2 (1), then transition middle (optionally right side if communicated with setter).' },
    },
  },
  6: {
    name: 'Rotation 6',
    short: 'R6',
    setterZone: 2,
    summary: 'Setter is already at Right Front (Zone 2). OH1 pulls back left to pass with OH2 and Libero; OPP drops to the back line.',
    zones: { 2: 'S', 3: 'OH1', 4: 'MB1', 5: 'OPP', 6: 'OH2', 1: 'MB2' },
    preServe: {
      1: { x: 17, y: 108, tip: 'Serve from behind the endline on the left side, then go straight up into Left Back base.' },
      2: { x: 82, y: 7, tip: 'Already home at Right Front base — stay right of OH1 (3) and ready to block.' },
      3: { x: 53, y: 20, tip: 'Start close behind MB1 (4) on the right, then go horizontally past MB1 and curve toward the net into Left Front base.' },
      4: { x: 43, y: 7, tip: 'Stand near the middle at the net slightly to the left (Zone 4 side), then slide right to Middle Front base.' },
      5: { x: 42, y: 50, tip: 'Start up at base depth close to center (left of OH2 (6)), then sprint across to Right Back base.' },
      6: { x: 50, y: 90, tip: 'Start deep in Middle Back base while OPP (5) runs across to Right Back.' },
    },
    serveReceive: {
      2: { x: 76, y: 7, tip: 'Already home at the net in Right Front! Stay right of OH1 (3) and in front of Libero (1).' },
      3: { x: 22, y: 54, tip: 'Pull back and left to pass Left, staying between MB1 (4) and Setter (2), in front of OH2 (6).' },
      4: { x: 12, y: 16, tip: 'Tuck front-left to stay left of OH1 (3) and in front of OPP (5), then transition to middle.' },
      5: { x: 42, y: 93, tip: 'Can stand anywhere left of OH2 (6) and behind MB1 (4) — usually closer to the center on the back line to stay out of serve-receive and transition right.' },
      6: { x: 52, y: 60, tip: 'Pass Middle Back aligned with Libero (1), between OPP (5) and Libero (1), behind OH1 (3).' },
      1: { x: 78, y: 60, tip: 'Libero passes Right Back aligned with OH2 (6), behind Setter (2) and right of OH2 (6).' },
    },
  },
};

const PHASES = [
  { id: 'preServe', group: 'Serve', label: 'Pre-Serve', description: 'Starting spots before our team serves (overlap rules apply; Zone 1 serves).' },
  { id: 'serveReceive', group: 'Serve', label: 'Serve Receive', description: 'Starting spots before serve contact (overlap rules apply).' },
  { id: 'attackTransition', group: 'Offense', label: 'Attack Transition', description: 'Setter at target; hitters pull off to approach spots ready to attack.' },
  { id: 'outsideAttack', group: 'Offense', label: 'Outside Attack', description: 'Front-row OH attacks Left Pin while teammates form inner and outer coverage.' },
  { id: 'rightSideAttack', group: 'Offense', label: 'Right Side Attack', description: 'OPP attacks Right Pin (or back-row D in R4–R6) while teammates cover.' },
  { id: 'middlePipeAttack', group: 'Offense', label: 'Middle / Pipe Attack', description: 'Middle quick and back-row Pipe options with wings and back row covering.' },
  { id: 'baseDefense', group: 'Defense', label: 'Base Defense', description: 'Home defensive spots once the ball crosses the net.' },
  { id: 'outsideDefense', group: 'Defense', label: 'Outside Defense', description: 'Double block on our Right Pin against the opponent’s Outside; perimeter digs.' },
  { id: 'rightSideDefense', group: 'Defense', label: 'Right Side Defense', description: 'Double block on our Left Pin against the opponent’s Right Side; perimeter digs.' },
  { id: 'middleDefense', group: 'Defense', label: 'Middle Defense', description: 'Middle fronts the opponent’s quick while pins pinch and back row guards seams.' },
  { id: 'freeBall', group: 'Defense', label: 'Free Ball', description: 'Libero and back-row OH split the back court to pass the free ball while everyone else transitions to their attack approach spots.' },
  { id: 'playground', group: 'Sandbox', label: 'Playground', description: 'Drag any player around the court! Movement is clamped in real time so overlap rules can never be violated.', quizDisabled: true },
];

const PHASE_GROUPS = ['Serve', 'Offense', 'Defense', 'Sandbox'];
const QUIZ_PHASES = PHASES.filter((p) => !p.quizDisabled);
const QUIZ_PHASE_GROUPS = ['Serve', 'Offense', 'Defense'];
const PLAYGROUND_OVERLAP_MARGIN = 2;

const STANDARD_ROTATION_SPOTS = {
  4: { x: 20, y: 24 },
  3: { x: 50, y: 24 },
  2: { x: 80, y: 24 },
  5: { x: 20, y: 74 },
  6: { x: 50, y: 74 },
  1: { x: 80, y: 74 },
};

const GAME_SIM_TRANSITIONS = {
  preServe: [
    { to: 'baseDefense', label: 'Serve In → Base Defense', tone: 'blue' },
    { to: 'preServe', action: 'win', label: 'Win Point → Pre-Serve', tone: 'lime' },
    { to: 'serveReceive', action: 'lose', label: 'Lose Point → Serve Receive', tone: 'rose' },
  ],
  serveReceive: [
    { to: 'attackTransition', label: 'Pass In System → Attack Transition', tone: 'cyan' },
    { to: 'baseDefense', label: 'Ball Over → Base Defense', tone: 'blue' },
    { to: 'preServe', action: 'win', label: 'Win Point → Pre-Serve', tone: 'lime' },
    { to: 'serveReceive', action: 'lose', label: 'Lose Point → Serve Receive', tone: 'rose' },
  ],
  baseDefense: [
    { to: 'outsideDefense', label: 'Opponent Sets Outside → Outside Defense', tone: 'emerald' },
    { to: 'middleDefense', label: 'Opponent Sets Middle → Middle Defense', tone: 'violet' },
    { to: 'rightSideDefense', label: 'Opponent Sets Right → Right Defense', tone: 'amber' },
    { to: 'freeBall', label: 'Opponent Free Ball → Free Ball', tone: 'indigo' },
    { to: 'preServe', action: 'win', label: 'Win Point → Pre-Serve', tone: 'lime' },
  ],
  freeBall: [
    { to: 'attackTransition', label: 'In System Pass → Attack Transition', tone: 'cyan' },
    { to: 'baseDefense', label: 'Ball Over → Base Defense', tone: 'blue' },
    { to: 'preServe', action: 'win', label: 'Win Point → Pre-Serve', tone: 'lime' },
    { to: 'serveReceive', action: 'lose', label: 'Lose Point → Serve Receive', tone: 'rose' },
  ],
  outsideDefense: [
    { to: 'attackTransition', label: 'Pass In System → Attack Transition', tone: 'cyan' },
    { to: 'baseDefense', label: 'Ball Blocked / Over → Base Defense', tone: 'blue' },
    { to: 'preServe', action: 'win', label: 'Win Point → Pre-Serve', tone: 'lime' },
    { to: 'serveReceive', action: 'lose', label: 'Lose Point → Serve Receive', tone: 'rose' },
  ],
  middleDefense: [
    { to: 'attackTransition', label: 'Pass In System → Attack Transition', tone: 'cyan' },
    { to: 'baseDefense', label: 'Ball Blocked / Over → Base Defense', tone: 'blue' },
    { to: 'preServe', action: 'win', label: 'Win Point → Pre-Serve', tone: 'lime' },
    { to: 'serveReceive', action: 'lose', label: 'Lose Point → Serve Receive', tone: 'rose' },
  ],
  rightSideDefense: [
    { to: 'attackTransition', label: 'Pass In System → Attack Transition', tone: 'cyan' },
    { to: 'baseDefense', label: 'Ball Blocked / Over → Base Defense', tone: 'blue' },
    { to: 'preServe', action: 'win', label: 'Win Point → Pre-Serve', tone: 'lime' },
    { to: 'serveReceive', action: 'lose', label: 'Lose Point → Serve Receive', tone: 'rose' },
  ],
  attackTransition: [
    { to: 'outsideAttack', label: 'Set Outside → Outside Attack', tone: 'emerald' },
    { to: 'middlePipeAttack', label: 'Set Middle → Middle / Pipe Attack', tone: 'violet' },
    { to: 'rightSideAttack', label: 'Set Right Side → Right Side Attack', tone: 'amber' },
    { to: 'baseDefense', label: 'Ball Goes Over → Base Defense', tone: 'blue' },
    { to: 'serveReceive', action: 'lose', label: 'Lose Point → Serve Receive', tone: 'rose' },
  ],
  outsideAttack: [
    { to: 'baseDefense', label: 'Hit to Other Side → Base Defense', tone: 'blue' },
    { to: 'attackTransition', label: 'Recycle → Attack Transition', tone: 'cyan' },
    { to: 'preServe', action: 'win', label: 'Win Point → Pre-Serve', tone: 'lime' },
    { to: 'serveReceive', action: 'lose', label: 'Lose Point → Serve Receive', tone: 'rose' },
  ],
  middlePipeAttack: [
    { to: 'baseDefense', label: 'Hit to Other Side → Base Defense', tone: 'blue' },
    { to: 'attackTransition', label: 'Recycle → Attack Transition', tone: 'cyan' },
    { to: 'preServe', action: 'win', label: 'Win Point → Pre-Serve', tone: 'lime' },
    { to: 'serveReceive', action: 'lose', label: 'Lose Point → Serve Receive', tone: 'rose' },
  ],
  rightSideAttack: [
    { to: 'baseDefense', label: 'Hit to Other Side → Base Defense', tone: 'blue' },
    { to: 'attackTransition', label: 'Recycle → Attack Transition', tone: 'cyan' },
    { to: 'preServe', action: 'win', label: 'Win Point → Pre-Serve', tone: 'lime' },
    { to: 'serveReceive', action: 'lose', label: 'Lose Point → Serve Receive', tone: 'rose' },
  ],
};

const SIM_TONE_CLASSES = {
  emerald: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-100 hover:bg-emerald-500/25',
  cyan: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-100 hover:bg-cyan-500/25',
  blue: 'border-blue-500/40 bg-blue-500/15 text-blue-100 hover:bg-blue-500/25',
  indigo: 'border-indigo-500/40 bg-indigo-500/15 text-indigo-100 hover:bg-indigo-500/25',
  violet: 'border-violet-500/40 bg-violet-500/15 text-violet-100 hover:bg-violet-500/25',
  amber: 'border-amber-500/40 bg-amber-500/15 text-amber-100 hover:bg-amber-500/25',
  lime: 'border-lime-500/40 bg-lime-500/15 text-lime-100 hover:bg-lime-500/25',
  rose: 'border-rose-500/40 bg-rose-500/15 text-rose-100 hover:bg-rose-500/25',
};

const SIM_ANIM_DURATION_MS = 1100;

const SIM_FLOWCHART_LABELS = {
  preServe: 'Pre-Serve',
  serveReceive: 'Serve Receive',
  attackTransition: 'Attack Transition',
  baseDefense: 'Base Defense',
  outsideAttack: 'Outside',
  middlePipeAttack: 'Mid / Pipe',
  rightSideAttack: 'Right Side',
  outsideDefense: 'vs Outside',
  middleDefense: 'vs Middle',
  rightSideDefense: 'vs Right',
  freeBall: 'Free Ball',
};

function isOverlapPhase(phaseId) {
  return phaseId === 'serveReceive' || phaseId === 'preServe' || phaseId === 'playground';
}

function isDefensePhase(phaseId) {
  return (
    phaseId === 'baseDefense' ||
    phaseId === 'outsideDefense' ||
    phaseId === 'rightSideDefense' ||
    phaseId === 'middleDefense'
  );
}

// Overlap neighbor rules for serve receive
const OVERLAP_PAIRS = [
  { left: 4, right: 3 },
  { left: 3, right: 2 },
  { left: 5, right: 6 },
  { left: 6, right: 1 },
  { front: 4, back: 5 },
  { front: 3, back: 6 },
  { front: 2, back: 1 },
];

function isBackRowZone(zone) {
  return zone === 1 || zone === 5 || zone === 6;
}

function getDisplayTag(roleId, zone, phaseId) {
  if ((roleId === 'MB1' || roleId === 'MB2') && isBackRowZone(zone)) {
    // In Pre-Serve, Zone 1 (R3: MB1, R6: MB2) can be served by MB or Libero
    if (phaseId === 'preServe' && zone === 1) {
      return 'MB/L';
    }
    return 'L';
  }
  return roleId;
}

function scaleCourtPath(pathCommands) {
  return pathCommands
    .map((cmd) => {
      if (cmd[0] === 'Z') return 'Z';
      const [op, ...nums] = cmd;
      const scaled = nums.map((n) => Math.round((30 + (n / 100) * 300) * 10) / 10);
      return `${op} ${scaled.join(' ')}`;
    })
    .join(' ');
}

function getBaseDefensePos(roleId, zone) {
  const front = !isBackRowZone(zone);
  if (roleId === 'S') {
    return front
      ? { x: 82, y: 7, tip: 'Front-row Setter blocks at the net in Right Front (Zone 2).' }
      : {
          x: 83,
          y: 50,
          tip: 'Back-row Setter defends Right Back (Zone 1), about 5 ft off the sideline and 5 ft behind the 10 ft line.',
          coveragePath: [
            ['M', 50, 24],
            ['Q', 75, 21, 100, 22],
            ['L', 100, 78],
            ['Q', 75, 74, 50, 72],
            ['Z'],
          ],
        };
  }
  if (roleId === 'OPP') {
    return front
      ? { x: 82, y: 7, tip: 'Front-row Opposite blocks at the net in Right Front (Zone 2).' }
      : {
          x: 83,
          y: 50,
          tip: 'Back-row Opposite defends Right Back (Zone 1), about 5 ft off the sideline and 5 ft behind the 10 ft line.',
          coveragePath: [
            ['M', 50, 24],
            ['Q', 75, 21, 100, 22],
            ['L', 100, 78],
            ['Q', 75, 74, 50, 72],
            ['Z'],
          ],
        };
  }
  if (roleId === 'OH1' || roleId === 'OH2') {
    return front
      ? { x: 18, y: 7, tip: 'Front-row Outside blocks at the net in Left Front (Zone 4).' }
      : {
          x: 50,
          y: 90,
          tip: 'Back-row Outside defends on the baseline in Middle Back (Zone 6), covering both deep corners and chasing tools out of bounds.',
          coveragePath: [
            ['M', 0, 78],
            ['Q', 25, 74, 50, 72],
            ['Q', 75, 74, 100, 78],
            ['L', 100, 100],
            ['L', 0, 100],
            ['Z'],
          ],
        };
  }
  // MB1 / MB2 (or Libero in back row)
  return front
    ? { x: 50, y: 7, tip: 'Front-row Middle blocks at the net in Middle Front (Zone 3).' }
    : {
        x: 17,
        y: 50,
        tip: 'Libero defends Left Back (Zone 5), about 5 ft off the sideline and 5 ft behind the 10 ft line.',
        coveragePath: [
          ['M', 0, 22],
          ['Q', 25, 21, 50, 24],
          ['L', 50, 72],
          ['Q', 25, 74, 0, 78],
          ['Z'],
        ],
      };
}

function getAttackTransitionPos(roleId, zone) {
  const front = !isBackRowZone(zone);
  if (roleId === 'S') {
    return { x: 64, y: 7, tip: 'Setter releases to setting target at the net (between Zones 2 and 3) ready to distribute.' };
  }
  if (roleId === 'OPP') {
    return front
      ? { x: 100, y: 44, tip: 'Front-row Opposite pulls to the right sideline behind the 10 ft line to approach Right Pin.' }
      : { x: 100, y: 74, tip: 'Back-row Opposite pulls deep to the right sideline for a back-row (D) approach.' };
  }
  if (roleId === 'OH1' || roleId === 'OH2') {
    return front
      ? { x: -7, y: 34, tip: 'Front-row Outside pulls fully outside the left sideline near the 10 ft line to approach Left Pin.' }
      : { x: 38, y: 83, tip: 'Back-row Outside sets up deep (~15 ft behind the 10 ft line) slightly left of Middle for a Pipe approach.' };
  }
  return front
    ? { x: 46, y: 40, tip: 'Front-row Middle pulls back behind the 10 ft line ready to approach a quick.' }
    : { x: 17, y: 50, tip: 'Libero holds Left Back base, ready to cover or step in to out-of-system set.' };
}

function getOutsideAttackPos(roleId, zone) {
  const front = !isBackRowZone(zone);
  if (roleId === 'OH1' || roleId === 'OH2') {
    return front
      ? { x: 5, y: 7, tip: 'Front-row Outside attacks the Left Pin (Zone 4).' }
      : { x: 44, y: 70, tip: 'Back-row Outside forms outer coverage in deep middle-left for deflected blocks.' };
  }
  if (roleId === 'MB1' || roleId === 'MB2') {
    return front
      ? { x: 34, y: 16, tip: 'Front-row Middle drops low near the net for tight inner coverage just inside the Outside hitter.' }
      : { x: 16, y: 26, tip: 'Libero drops low in front of the 10 ft line behind the Outside hitter along the left line for tight inner coverage.' };
  }
  if (roleId === 'S') {
    return { x: 62, y: 20, tip: 'Setter drops off the net to cover tips and sharp blocks in the right-front inner ring.' };
  }
  return front
    ? { x: 74, y: 46, tip: 'Front-row Opposite pulls off to deep right-center outer coverage.' }
    : { x: 76, y: 62, tip: 'Back-row Opposite holds deep right-back outer coverage for high deflections.' };
}

function getRightSideAttackPos(roleId, zone) {
  const front = !isBackRowZone(zone);
  if (roleId === 'OPP') {
    return front
      ? { x: 95, y: 7, tip: 'Front-row Opposite attacks the Right Pin (Zone 2) at the net.' }
      : { x: 92, y: 38, tip: 'Back-row Opposite executes a back-row (D) attack from behind the 10 ft line on the right side.' };
  }
  if (roleId === 'MB1' || roleId === 'MB2') {
    return front
      ? { x: 51, y: 16, tip: 'Front-row Middle stays close to the net slightly left for tight inner coverage.' }
      : { x: 50, y: 42, tip: 'Libero holds slightly behind the 10 ft line in the center of the court for coverage.' };
  }
  if (roleId === 'S') {
    return front
      ? { x: 66, y: 14, tip: 'Front-row Setter holds Zone 7 slightly off the net to cover tight blocks on the back-row Right Side attack.' }
      : { x: 80, y: 29, tip: 'Back-row Setter drops behind the Opposite on the right side for inner coverage.' };
  }
  return front
    ? { x: 24, y: 17, tip: 'Front-row Outside stays about 5 ft off the net on the left side for coverage and transition.' }
    : { x: 64, y: 76, tip: 'Back-row Outside holds deep right-center outer coverage behind the Right Side attack.' };
}

function getMiddlePipeAttackPos(roleId, zone) {
  const front = !isBackRowZone(zone);
  if (roleId === 'MB1' || roleId === 'MB2') {
    return front
      ? { x: 55, y: 7, tip: 'Front-row Middle attacks a quick right next to the Setter at the net.' }
      : { x: 26, y: 33, tip: 'Libero steps up to the 10 ft line on the left side to cover the middle/pipe attack.' };
  }
  if (roleId === 'OH1' || roleId === 'OH2') {
    return front
      ? { x: 16, y: 15, tip: 'Front-row Outside stays close to the net on the left side to cover and hold the block.' }
      : { x: 50, y: 39, tip: 'Back-row Outside attacks the Pipe from behind the 10 ft line in the middle.' };
  }
  if (roleId === 'S') {
    return { x: 68, y: 7, tip: 'Setter stays at the net at setting target after setting the middle/pipe.' };
  }
  return front
    ? { x: 78, y: 32, tip: 'Front-row Opposite drops off the net to cover the right inner ring.' }
    : { x: 74, y: 66, tip: 'Back-row Opposite covers right-back behind the middle/pipe attack.' };
}

function getBlockShadowForPhase(phaseId) {
  if (phaseId === 'outsideDefense') {
    // Left ray touches the left edge of MB (66, 7) and angles to cross-court corner (0, 100); right ray straight back from OPP
    return {
      points: [[71, 0], [93, 0], [93, 100], [0, 100]],
      labelPos: { x: 70, y: 42 },
    };
  }
  if (phaseId === 'rightSideDefense') {
    // Mirror: right ray touches right edge of MB (34, 7) to cross-court corner (100, 100); left ray straight back from OH
    return {
      points: [[7, 0], [29, 0], [100, 100], [7, 100]],
      labelPos: { x: 30, y: 42 },
    };
  }
  if (phaseId === 'middleDefense') {
    return {
      points: [[42, 0], [58, 0], [66, 100], [34, 100]],
      labelPos: { x: 50, y: 42 },
    };
  }
  return null;
}

function getOutsideDefensePos(roleId, zone) {
  const front = !isBackRowZone(zone);
  if (roleId === 'S') {
    return front
      ? { x: 86, y: 7, tip: 'Front-row Setter sets the Right Pin block against the opponent’s Outside hitter.' }
      : {
          x: 94,
          y: 64,
          tip: 'Back-row Setter plays close to the right sideline a bit deeper to dig line shots and read tips up to 5 ft off the net.',
          coveragePath: [
            ['M', 65, 16],
            ['L', 100, 16],
            ['L', 100, 86],
            ['Q', 82, 77, 65, 68],
            ['L', 65, 16],
            ['Z'],
          ],
        };
  }
  if (roleId === 'OPP') {
    return front
      ? { x: 86, y: 7, tip: 'Front-row Opposite sets the Right Pin block against the opponent’s Outside hitter.' }
      : {
          x: 94,
          y: 64,
          tip: 'Back-row Opposite plays close to the right sideline a bit deeper to dig line shots and read tips up to 5 ft off the net.',
          coveragePath: [
            ['M', 65, 16],
            ['L', 100, 16],
            ['L', 100, 86],
            ['Q', 82, 77, 65, 68],
            ['L', 65, 16],
            ['Z'],
          ],
        };
  }
  if (roleId === 'MB1' || roleId === 'MB2') {
    return front
      ? { x: 72, y: 7, tip: 'Front-row Middle closes the double block inside the Right Pin blocker.' }
      : {
          x: 18,
          y: 52,
          tip: 'Libero stays up near Left Back base to dig hard cross-court swings and cover the left-front pocket and open center.',
          coveragePath: [
            ['M', 0, 33],
            ['Q', 36, 30, 65, 16],
            ['L', 65, 68],
            ['Q', 34, 74, 0, 78],
            ['Z'],
          ],
        };
  }
  return front
    ? {
        x: 22,
        y: 20,
        tip: 'Off-blocker Outside pulls off slightly up in front of the 10 ft line to cover sharp cross, front-left, and tips.',
        coveragePath: [
          ['M', 0, 0],
          ['L', 65, 0],
          ['L', 65, 16],
          ['Q', 36, 30, 0, 33],
          ['Z'],
        ],
      }
    : {
        x: 42,
        y: 90,
        tip: 'Back-row Outside holds the baseline leaning toward cross-court while covering both deep corners and chasing tools out of bounds.',
        coveragePath: [
          ['M', 0, 78],
          ['Q', 34, 74, 65, 68],
          ['Q', 82, 77, 100, 86],
          ['L', 100, 100],
          ['L', 0, 100],
          ['Z'],
        ],
      };
}

function getRightSideDefensePos(roleId, zone) {
  const front = !isBackRowZone(zone);
  if (roleId === 'OH1' || roleId === 'OH2') {
    return front
      ? { x: 14, y: 7, tip: 'Front-row Outside sets the Left Pin block against the opponent’s Right Side hitter.' }
      : {
          x: 58,
          y: 90,
          tip: 'Back-row Outside holds the baseline leaning toward cross-court while covering both deep corners and chasing tools out of bounds.',
          coveragePath: [
            ['M', 0, 84],
            ['Q', 22, 76, 44, 68],
            ['Q', 72, 74, 100, 78],
            ['L', 100, 100],
            ['L', 0, 100],
            ['Z'],
          ],
        };
  }
  if (roleId === 'MB1' || roleId === 'MB2') {
    return front
      ? { x: 28, y: 7, tip: 'Front-row Middle closes the double block inside the Left Pin blocker.' }
      : {
          x: 6,
          y: 64,
          tip: 'Libero plays near the left sideline and covers line, tips behind the block, and a large portion of the center court.',
          coveragePath: [
            ['M', 0, 16],
            ['L', 35, 16],
            ['L', 44, 24],
            ['L', 44, 68],
            ['Q', 22, 76, 0, 84],
            ['Z'],
          ],
        };
  }
  if (roleId === 'S') {
    return front
      ? {
          x: 78,
          y: 20,
          tip: 'Off-blocker Setter pulls off slightly up in front of the 10 ft line to cover sharp cross, front-right, and tips.',
          coveragePath: [
            ['M', 35, 0],
            ['L', 100, 0],
            ['L', 100, 33],
            ['Q', 72, 30, 44, 24],
            ['L', 35, 16],
            ['Z'],
          ],
        }
      : {
          x: 82,
          y: 52,
          tip: 'Back-row Setter defends right cross-court swings while Libero covers most of the left and center.',
          coveragePath: [
            ['M', 44, 24],
            ['Q', 72, 30, 100, 33],
            ['L', 100, 78],
            ['Q', 72, 74, 44, 68],
            ['L', 44, 24],
            ['Z'],
          ],
        };
  }
  return front
    ? {
        x: 78,
        y: 20,
        tip: 'Off-blocker Opposite pulls off slightly up in front of the 10 ft line to cover sharp cross, front-right, and tips.',
        coveragePath: [
          ['M', 35, 0],
          ['L', 100, 0],
          ['L', 100, 33],
          ['Q', 72, 30, 44, 24],
          ['L', 35, 16],
          ['Z'],
        ],
      }
    : {
        x: 82,
        y: 52,
        tip: 'Back-row Opposite defends right cross-court swings while Libero covers most of the left and center.',
        coveragePath: [
          ['M', 44, 24],
          ['Q', 72, 30, 100, 33],
          ['L', 100, 78],
          ['Q', 72, 74, 44, 68],
          ['L', 44, 24],
          ['Z'],
        ],
      };
}

function getMiddleDefensePos(roleId, zone) {
  const front = !isBackRowZone(zone);
  if (roleId === 'MB1' || roleId === 'MB2') {
    return front
      ? { x: 50, y: 7, tip: 'Front-row Middle fronts and blocks the opponent’s quick middle attack.' }
      : {
          x: 20,
          y: 62,
          tip: 'Libero defends the left-back seam against fast middle swings.',
          coveragePath: [
            ['M', 0, 24],
            ['Q', 25, 24, 50, 28],
            ['L', 50, 72],
            ['Q', 25, 74, 0, 78],
            ['Z'],
          ],
        };
  }
  if (roleId === 'OH1' || roleId === 'OH2') {
    return front
      ? { x: 24, y: 12, tip: 'Front-row Outside pinches slightly inside to read/assist on the middle while staying ready for pins.' }
      : {
          x: 50,
          y: 90,
          tip: 'Back-row Outside defends on the baseline behind the middle block, covering both deep corners and chasing tools out of bounds.',
          coveragePath: [
            ['M', 0, 78],
            ['Q', 25, 74, 50, 72],
            ['Q', 75, 74, 100, 78],
            ['L', 100, 100],
            ['L', 0, 100],
            ['Z'],
          ],
        };
  }
  if (roleId === 'S') {
    return front
      ? { x: 76, y: 12, tip: 'Front-row Setter pinches slightly inside to read/assist on the middle while staying ready for pins.' }
      : {
          x: 80,
          y: 62,
          tip: 'Back-row Setter defends the right-back seam against fast middle swings.',
          coveragePath: [
            ['M', 50, 28],
            ['Q', 75, 24, 100, 24],
            ['L', 100, 78],
            ['Q', 75, 74, 50, 72],
            ['Z'],
          ],
        };
  }
  return front
    ? { x: 76, y: 12, tip: 'Front-row Opposite pinches slightly inside to read/assist on the middle while staying ready for pins.' }
    : {
        x: 80,
        y: 62,
        tip: 'Back-row Opposite defends the right-back seam against fast middle swings.',
        coveragePath: [
          ['M', 50, 28],
          ['Q', 75, 24, 100, 24],
          ['L', 100, 78],
          ['Q', 75, 74, 50, 72],
          ['Z'],
        ],
      };
}

function getBallPosition(phaseId, positions) {
  if (phaseId === 'preServe') {
    const server = positions?.[1];
    return server ? { x: server.x + 6, y: server.y - 5 } : { x: 85, y: 103 };
  }
  if (phaseId === 'serveReceive') {
    // Serve coming from across the opponent's side
    return { x: 50, y: -14 };
  }
  if (phaseId === 'attackTransition') {
    // Setter setting from target
    const setter = Object.values(positions || {}).find((p) => p.roleId === 'S');
    return setter ? { x: setter.x + 4, y: Math.max(4, setter.y - 4) } : { x: 68, y: 8 };
  }
  if (phaseId === 'outsideAttack') {
    return { x: 10, y: 7 };
  }
  if (phaseId === 'rightSideAttack') {
    const opp = Object.values(positions || {}).find((p) => p.roleId === 'OPP');
    if (opp && isBackRowZone(opp.zone)) {
      // Back-row (D) set closer to back-row OPP behind the 10-foot line
      return { x: 90, y: 31 };
    }
    return { x: 90, y: 7 };
  }
  if (phaseId === 'middlePipeAttack') {
    return { x: 50, y: 7 };
  }
  if (phaseId === 'baseDefense') {
    // Opponent's side preparing to set
    return { x: 50, y: -15 };
  }
  if (phaseId === 'outsideDefense') {
    // Opponent Outside hitting on our Right Pin
    return { x: 88, y: -11 };
  }
  if (phaseId === 'rightSideDefense') {
    // Opponent Right Side hitting on our Left Pin
    return { x: 12, y: -11 };
  }
  if (phaseId === 'middleDefense') {
    // Opponent Middle hitting center net
    return { x: 50, y: -11 };
  }
  if (phaseId === 'freeBall') {
    // Easy high free ball crossing from opponent's side
    return { x: 50, y: -6 };
  }
  return null;
}

function getFreeBallPos(roleId, zone) {
  const front = !isBackRowZone(zone);
  if (!front && (roleId === 'MB1' || roleId === 'MB2')) {
    return {
      x: 30,
      y: 62,
      tip: 'Libero splits the left half of the back court on the free ball and delivers a high pass to target.',
    };
  }
  if (!front && (roleId === 'OH1' || roleId === 'OH2')) {
    return {
      x: 70,
      y: 62,
      tip: 'Back-row Outside splits the right half of the back court with the Libero on the free ball, then stays available for Pipe.',
    };
  }
  return getAttackTransitionPos(roleId, zone);
}

function getPositionsForPhase(rotationNum, phaseId, { swapR1Pins = false } = {}) {
  const rot = ROTATIONS[rotationNum];
  const shouldSwapPins =
    swapR1Pins &&
    rotationNum === 1 &&
    phaseId !== 'preServe' &&
    phaseId !== 'serveReceive' &&
    phaseId !== 'playground';
  const result = {};
  for (const [zStr, roleId] of Object.entries(rot.zones)) {
    const zone = Number(zStr);
    const calcRoleId = shouldSwapPins
      ? roleId === 'OH1'
        ? 'OPP'
        : roleId === 'OPP'
          ? 'OH1'
          : roleId
      : roleId;
    let pos;
    if (phaseId === 'preServe') {
      pos = rot.preServe[zone];
    } else if (phaseId === 'serveReceive' || phaseId === 'playground') {
      pos = rot.serveReceive[zone];
    } else if (phaseId === 'attackTransition') {
      pos = getAttackTransitionPos(calcRoleId, zone);
    } else if (phaseId === 'outsideAttack') {
      pos = getOutsideAttackPos(calcRoleId, zone);
    } else if (phaseId === 'rightSideAttack') {
      pos = getRightSideAttackPos(calcRoleId, zone);
    } else if (phaseId === 'middlePipeAttack') {
      pos = getMiddlePipeAttackPos(calcRoleId, zone);
    } else if (phaseId === 'outsideDefense') {
      pos = getOutsideDefensePos(calcRoleId, zone);
    } else if (phaseId === 'rightSideDefense') {
      pos = getRightSideDefensePos(calcRoleId, zone);
    } else if (phaseId === 'middleDefense') {
      pos = getMiddleDefensePos(calcRoleId, zone);
    } else if (phaseId === 'freeBall') {
      pos = getFreeBallPos(calcRoleId, zone);
    } else {
      pos = getBaseDefensePos(calcRoleId, zone);
    }
    result[zone] = { ...pos, roleId, zone, tag: getDisplayTag(roleId, zone, phaseId) };
  }
  return result;
}

function getOverlapPairsForPhase(phaseId) {
  if (phaseId === 'preServe') {
    // Zone 1 is the server behind the endline and is exempt from overlap rules
    return OVERLAP_PAIRS.filter(
      (p) => p.left !== 1 && p.right !== 1 && p.front !== 1 && p.back !== 1
    );
  }
  return OVERLAP_PAIRS;
}

function checkOverlapsForZone(
  positions,
  targetZone,
  candidatePos,
  phaseId = 'serveReceive',
  tolerance = 0
) {
  const faults = [];
  const getPos = (z) => (z === targetZone ? candidatePos : positions[z]);
  for (const pair of getOverlapPairsForPhase(phaseId)) {
    if (pair.left && pair.right && (pair.left === targetZone || pair.right === targetZone)) {
      const l = getPos(pair.left);
      const r = getPos(pair.right);
      if (l.x >= r.x + tolerance) {
        faults.push(
          pair.left === targetZone
            ? `Must stay LEFT of ${r.tag} (Zone ${pair.right})`
            : `Must stay RIGHT of ${l.tag} (Zone ${pair.left})`
        );
      }
    }
    if (pair.front && pair.back && (pair.front === targetZone || pair.back === targetZone)) {
      const f = getPos(pair.front);
      const b = getPos(pair.back);
      if (f.y >= b.y + tolerance) {
        faults.push(
          pair.front === targetZone
            ? `Must stay IN FRONT of ${b.tag} (Zone ${pair.back})`
            : `Must stay BEHIND ${f.tag} (Zone ${pair.front})`
        );
      }
    }
  }
  return faults;
}

function doesQuestionMatchFocusRoles(question, focusRoles) {
  if (!Array.isArray(focusRoles) || focusRoles.length === 0) return true;
  if (!question) return false;
  if (focusRoles.includes(question.targetRoleId)) return true;
  if (
    focusRoles.includes('L') &&
    (question.targetRoleId === 'MB1' || question.targetRoleId === 'MB2') &&
    isBackRowZone(question.targetZone)
  ) {
    return true;
  }
  return false;
}

function pickRandomQuizQuestion(
  focusRoles = [],
  allowedPhases = ['serveReceive'],
  prevQuestion = null,
  style = 'standard'
) {
  const phaseChoices =
    Array.isArray(allowedPhases) && allowedPhases.length > 0
      ? allowedPhases
      : ['serveReceive'];
  const selectedRoles = Array.isArray(focusRoles)
    ? focusRoles
    : focusRoles && focusRoles !== 'ALL'
      ? [focusRoles]
      : [];

  const candidates = [];
  for (let rotationNum = 1; rotationNum <= 6; rotationNum += 1) {
    const rot = ROTATIONS[rotationNum];
    const entries = Object.entries(rot.zones);
    let roleEntries;
    if (style === 'arrange') {
      roleEntries = [entries[0]];
    } else if (selectedRoles.length === 0) {
      roleEntries = entries;
    } else {
      const seenZones = new Set();
      roleEntries = [];
      for (const entry of entries) {
        const z = Number(entry[0]);
        const rId = entry[1];
        const matchesRole =
          selectedRoles.includes(rId) ||
          (selectedRoles.includes('L') &&
            (rId === 'MB1' || rId === 'MB2') &&
            isBackRowZone(z));
        if (matchesRole && !seenZones.has(z)) {
          seenZones.add(z);
          roleEntries.push(entry);
        }
      }
      if (roleEntries.length === 0) roleEntries = [entries[0]];
    }

    for (const phaseId of phaseChoices) {
      for (const [zStr, targetRoleId] of roleEntries) {
        candidates.push({
          rotationNum,
          phaseId,
          targetZone: Number(zStr),
          targetRoleId,
        });
      }
    }
  }

  const nonRepeating = prevQuestion
    ? candidates.filter((c) => {
        if (style === 'arrange') {
          return c.rotationNum !== prevQuestion.rotationNum;
        }
        return !(
          c.rotationNum === prevQuestion.rotationNum &&
          c.phaseId === prevQuestion.phaseId &&
          c.targetZone === prevQuestion.targetZone
        );
      })
    : candidates;

  const pool = nonRepeating.length > 0 ? nonRepeating : candidates;
  return pool[Math.floor(Math.random() * pool.length)];
}

function getOrCreateQuizAnonId() {
  try {
    const key = 'ccuc_rotation_quiz_anon_id';
    let id = window.localStorage.getItem(key);
    if (!id) {
      id =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `anon_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      window.localStorage.setItem(key, id);
    }
    return id;
  } catch {
    return null;
  }
}

export default function RotationSimulator({
  store,
  playerSession,
  onNavigate,
  routeHref,
}) {
  const [mode, setMode] = useState('explore'); // 'explore' | 'quiz'
  const [rotationNum, setRotationNum] = useState(1);
  const [phaseId, setPhaseId] = useState('serveReceive');
  const [selectedRole, setSelectedRole] = useState('S');
  const [showOverlapLines, setShowOverlapLines] = useState(true);
  const [showCoverageAreas, setShowCoverageAreas] = useState(true);

  // Playground state (per-rotation custom dragged positions)
  const svgRef = useRef(null);
  const didDragRef = useRef(false);
  const pointerDownOnPlayerRef = useRef(false);
  const [playgroundCoordsByRot, setPlaygroundCoordsByRot] = useState({});
  const [allowPlaygroundOverlap, setAllowPlaygroundOverlap] = useState(false);
  const [draggingZone, setDraggingZone] = useState(null);
  const [dragBlockMsg, setDragBlockMsg] = useState('');

  // Game Simulator state
  const [simRotation, setSimRotation] = useState(1);
  const [simPhase, setSimPhase] = useState('preServe');
  const [simServing, setSimServing] = useState('us'); // 'us' | 'them'
  const [simScore, setSimScore] = useState({ us: 0, them: 0 });
  const [simHistory, setSimHistory] = useState(['preServe']);
  const [simBanner, setSimBanner] = useState('Rally started — our serve in R1.');
  const [simPrevSnapshot, setSimPrevSnapshot] = useState(null); // { byRole, ball, phaseLabel }
  const [simAnimProgress, setSimAnimProgress] = useState(1); // 0..1
  const simRafRef = useRef(null);

  useEffect(() => {
    return () => {
      if (simRafRef.current) cancelAnimationFrame(simRafRef.current);
    };
  }, []);

  // Quiz state
  const [quizStyle, setQuizStyle] = useState('standard'); // 'standard' | 'hidden' | 'arrange'
  const [quizFocusRoles, setQuizFocusRoles] = useState([]); // [] = All positions
  const [quizPhases, setQuizPhases] = useState(['serveReceive']);
  const [quizQuestion, setQuizQuestion] = useState(() =>
    pickRandomQuizQuestion([], ['serveReceive'])
  );
  const [arrangeCoords, setArrangeCoords] = useState(() => ({ ...STANDARD_ROTATION_SPOTS }));
  const [placedPoint, setPlacedPoint] = useState(null);
  const [quizFeedback, setQuizFeedback] = useState(null);
  const [showQuizHint, setShowQuizHint] = useState(false);
  const [quizStats, setQuizStats] = useState({ correct: 0, total: 0, streak: 0, bestStreak: 0 });
  const quizAnonIdRef = useRef(null);

  useEffect(() => {
    if (!quizAnonIdRef.current) {
      quizAnonIdRef.current = getOrCreateQuizAnonId();
    }
    if (!store?.getMyRotationQuizStats) return;
    let active = true;
    store
      .getMyRotationQuizStats(playerSession ? null : quizAnonIdRef.current)
      .then((persisted) => {
        if (active && persisted) {
          setQuizStats(persisted);
        }
      })
      .catch(() => {
        // ignore and keep local session stats
      });
    return () => {
      active = false;
    };
  }, [store, playerSession]);

  const effectiveMode = mode;
  const isArrangeQuiz = effectiveMode === 'quiz' && quizStyle === 'arrange';
  const activeRotation =
    effectiveMode === 'quiz'
      ? quizQuestion.rotationNum
      : effectiveMode === 'sim'
        ? simRotation
        : rotationNum;
  const activePhase =
    effectiveMode === 'quiz'
      ? isArrangeQuiz
        ? 'serveReceive'
        : quizQuestion.phaseId
      : effectiveMode === 'sim'
        ? simPhase
        : phaseId;
  const isPlayground = effectiveMode === 'explore' && activePhase === 'playground';
  const canDragPlayers = isPlayground || (isArrangeQuiz && !quizFeedback);

  const swapR1Pins = effectiveMode === 'sim' && activeRotation === 1 && simServing === 'them';

  const positions = useMemo(() => {
    const base = getPositionsForPhase(activeRotation, activePhase, { swapR1Pins });
    if (effectiveMode === 'sim' && simPrevSnapshot && simAnimProgress < 1) {
      const split = 0.45;
      const passerRoleId = simPrevSnapshot.ballVia?.roleId || null;
      const interp = {};
      for (const [zStr, info] of Object.entries(base)) {
        const z = Number(zStr);
        const prev = simPrevSnapshot.byRole[info.roleId];
        if (prev) {
          const holdThisPlayer =
            Boolean(simPrevSnapshot.holdPlayersUntilPass) ||
            (passerRoleId != null && info.roleId === passerRoleId) ||
            Boolean(simPrevSnapshot.holdRoleIdsUntilPass?.includes(info.roleId));
          const mid = !holdThisPlayer ? simPrevSnapshot.midByRole?.[info.roleId] : null;
          let x;
          let y;
          if (mid) {
            if (simAnimProgress <= split) {
              const u = simAnimProgress / split;
              x = prev.x + (mid.x - prev.x) * u;
              y = prev.y + (mid.y - prev.y) * u;
            } else {
              const u = (simAnimProgress - split) / (1 - split);
              const easedU = 1 - Math.pow(1 - u, 2);
              x = mid.x + (info.x - mid.x) * easedU;
              y = mid.y + (info.y - mid.y) * easedU;
            }
          } else {
            let playerT = simAnimProgress;
            if (holdThisPlayer) {
              if (simAnimProgress <= split) {
                playerT = 0;
              } else {
                const u = (simAnimProgress - split) / (1 - split);
                playerT = 1 - Math.pow(1 - u, 2);
              }
            }
            x = prev.x + (info.x - prev.x) * playerT;
            y = prev.y + (info.y - prev.y) * playerT;
          }
          interp[z] = { ...info, x, y };
        } else {
          interp[z] = info;
        }
      }
      return interp;
    }
    if (isArrangeQuiz) {
      const merged = {};
      for (const [zStr, info] of Object.entries(base)) {
        const z = Number(zStr);
        const custom = arrangeCoords[z];
        merged[z] = custom ? { ...info, x: custom.x, y: custom.y } : info;
      }
      return merged;
    }
    if (!isPlayground) return base;
    const overrides = playgroundCoordsByRot[activeRotation];
    if (!overrides) return base;
    const merged = {};
    for (const [zStr, info] of Object.entries(base)) {
      const z = Number(zStr);
      const custom = overrides[z];
      merged[z] = custom ? { ...info, x: custom.x, y: custom.y } : info;
    }
    return merged;
  }, [activeRotation, activePhase, swapR1Pins, effectiveMode, simPrevSnapshot, simAnimProgress, isArrangeQuiz, arrangeCoords, isPlayground, playgroundCoordsByRot]);

  const selectedZone = useMemo(() => {
    if (effectiveMode === 'quiz' && !isArrangeQuiz) return quizQuestion.targetZone;
    if (!selectedRole) return null;
    if (selectedRole === 'L') {
      const found = Object.values(positions).find(
        (p) => (p.roleId === 'MB1' || p.roleId === 'MB2') && isBackRowZone(p.zone)
      );
      return found ? found.zone : null;
    }
    const found = Object.values(positions).find((p) => p.roleId === selectedRole);
    return found ? found.zone : null;
  }, [effectiveMode, isArrangeQuiz, quizQuestion.targetZone, positions, selectedRole]);

  const ballPos = useMemo(() => {
    if (effectiveMode !== 'sim') return null;
    const targetPositions = getPositionsForPhase(activeRotation, activePhase, { swapR1Pins });
    const targetBall = getBallPosition(activePhase, targetPositions);
    if (simPrevSnapshot?.ball && targetBall && simAnimProgress < 1) {
      const t = simAnimProgress;
      const via = simPrevSnapshot.ballVia;
      if (via) {
        const split = 0.45;
        if (t <= split) {
          const touch = simPrevSnapshot.ballTouch;
          if (touch) {
            const midT = split * 0.52;
            if (t <= midT) {
              const u = t / midT;
              return {
                x: simPrevSnapshot.ball.x + (touch.x - simPrevSnapshot.ball.x) * u,
                y: simPrevSnapshot.ball.y + (touch.y - simPrevSnapshot.ball.y) * u,
              };
            }
            const u = (t - midT) / (split - midT);
            return {
              x: touch.x + (via.x - touch.x) * u,
              y: touch.y + (via.y - touch.y) * u,
            };
          }
          const u = t / split;
          return {
            x: simPrevSnapshot.ball.x + (via.x - simPrevSnapshot.ball.x) * u,
            y: simPrevSnapshot.ball.y + (via.y - simPrevSnapshot.ball.y) * u,
          };
        }
        if (simPrevSnapshot.hideBallAfterVia) {
          return t >= 0.98 ? targetBall : null;
        }
        const u = (t - split) / (1 - split);
        return {
          x: via.x + (targetBall.x - via.x) * u,
          y: via.y + (targetBall.y - via.y) * u,
        };
      }
      return {
        x: simPrevSnapshot.ball.x + (targetBall.x - simPrevSnapshot.ball.x) * t,
        y: simPrevSnapshot.ball.y + (targetBall.y - simPrevSnapshot.ball.y) * t,
      };
    }
    return targetBall;
  }, [effectiveMode, activeRotation, activePhase, swapR1Pins, simPrevSnapshot, simAnimProgress]);

  const activePlayerInfo = selectedZone != null ? positions[selectedZone] : null;
  const rotationMeta = ROTATIONS[activeRotation];
  const phaseMeta = PHASES.find((p) => p.id === activePhase) || PHASES[0];

  const handleNavClinic = (e) => {
    if (!onNavigate || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onNavigate('clinic');
  };

  const handleStartNewQuestion = useCallback(
    (nextFocus = quizFocusRoles, nextPhases = quizPhases, nextStyle = quizStyle) => {
      const phasesToUse = nextStyle === 'arrange' ? ['serveReceive'] : nextPhases;
      setQuizQuestion((prev) =>
        pickRandomQuizQuestion(nextFocus, phasesToUse, prev, nextStyle)
      );
      setArrangeCoords({ ...STANDARD_ROTATION_SPOTS });
      setPlacedPoint(null);
      setQuizFeedback(null);
      setShowQuizHint(false);
      setDragBlockMsg('');
    },
    [quizFocusRoles, quizPhases, quizStyle]
  );

  const handleToggleQuizRole = (roleId) => {
    setQuizFocusRoles((prev) => {
      const exists = prev.includes(roleId);
      const next = exists ? prev.filter((id) => id !== roleId) : [...prev, roleId];
      if (!doesQuestionMatchFocusRoles(quizQuestion, next)) {
        handleStartNewQuestion(next);
      }
      return next;
    });
  };

  const handleToggleQuizPhase = (targetPhaseId) => {
    setQuizPhases((prev) => {
      const exists = prev.includes(targetPhaseId);
      if (exists && prev.length === 1) return prev; // Keep at least one phase selected
      const next = exists
        ? prev.filter((id) => id !== targetPhaseId)
        : [...prev, targetPhaseId];
      if (!next.includes(quizQuestion.phaseId)) {
        handleStartNewQuestion(quizFocusRoles, next);
      }
      return next;
    });
  };

  const startSimAnimation = useCallback((fromSnapshot) => {
    if (simRafRef.current) cancelAnimationFrame(simRafRef.current);
    setSimPrevSnapshot(fromSnapshot);
    setSimAnimProgress(0);
    const hasPass = Boolean(fromSnapshot?.ballVia);
    const duration = hasPass ? SIM_ANIM_DURATION_MS * 2 : SIM_ANIM_DURATION_MS;
    const startTime = performance.now();
    const step = (now) => {
      const elapsed = now - startTime;
      const raw = Math.min(1, elapsed / duration);
      // Use linear progress for 2-segment pass animations so both legs have balanced timing
      const nextProgress = hasPass ? raw : 1 - Math.pow(1 - raw, 3);
      setSimAnimProgress(nextProgress);
      if (raw < 1) {
        simRafRef.current = requestAnimationFrame(step);
      } else {
        simRafRef.current = null;
      }
    };
    simRafRef.current = requestAnimationFrame(step);
  }, []);

  const captureCurrentSimSnapshot = () => {
    const byRole = {};
    for (const p of Object.values(positions)) {
      byRole[p.roleId] = { x: p.x, y: p.y };
    }
    return {
      byRole,
      ball: ballPos ? { x: ballPos.x, y: ballPos.y } : null,
      phaseLabel: SIM_FLOWCHART_LABELS[simPhase] || simPhase,
      rotation: simRotation,
    };
  };

  const handleSimTransition = (nextPhase, note = '') => {
    const snap = captureCurrentSimSnapshot();
    const PASS_INTO_ATTACK_PHASES = new Set([
      'serveReceive',
      'freeBall',
      'baseDefense',
      'outsideDefense',
      'middleDefense',
      'rightSideDefense',
      'outsideAttack',
      'middlePipeAttack',
      'rightSideAttack',
    ]);
    const BALL_OVER_FROM_OTHER_SIDE_PHASES = new Set([
      'serveReceive',
      'freeBall',
      'outsideDefense',
      'middleDefense',
      'rightSideDefense',
    ]);
    const needsPassVia =
      (nextPhase === 'attackTransition' && PASS_INTO_ATTACK_PHASES.has(simPhase)) ||
      (nextPhase === 'baseDefense' && BALL_OVER_FROM_OTHER_SIDE_PHASES.has(simPhase));

    let passerTag = null;
    if (needsPassVia) {
      const allPlayers = Object.values(positions);
      const isRecycleFromAttack =
        simPhase === 'outsideAttack' ||
        simPhase === 'middlePipeAttack' ||
        simPhase === 'rightSideAttack';
      const isBlockOrOverFromDefense =
        nextPhase === 'baseDefense' &&
        (simPhase === 'outsideDefense' ||
          simPhase === 'middleDefense' ||
          simPhase === 'rightSideDefense');
      let candidates =
        simPhase === 'serveReceive'
          ? allPlayers.filter((p) => p.roleId !== 'S' && p.y >= 48 && p.y <= 80)
          : isBlockOrOverFromDefense
            ? allPlayers
            : isRecycleFromAttack
              ? allPlayers.filter((p) => p.roleId !== 'S' && p.y >= 16)
              : allPlayers.filter((p) => p.roleId !== 'S' && p.y >= 42);
      if (candidates.length === 0) {
        candidates = allPlayers.filter((p) => p.roleId !== 'S');
      }
      if (candidates.length > 0) {
        const chosen = candidates[Math.floor(Math.random() * candidates.length)];
        snap.ballVia = { x: chosen.x, y: chosen.y, tag: chosen.tag, roleId: chosen.roleId };
        if (isRecycleFromAttack && snap.ball) {
          // Ball moves forward into the opponent's block at the net before rebounding to our cover player
          snap.ballTouch = { x: snap.ball.x, y: -1 };
        }
        if (simPhase === 'serveReceive' && nextPhase === 'attackTransition') {
          // On serve receive, non-passing front-row players & setter release immediately on serve contact;
          // the serve-receive passers wait until the pass is made before transitioning.
          snap.holdRoleIdsUntilPass = candidates.map((p) => p.roleId);
        } else if (simPhase === 'serveReceive' && nextPhase === 'baseDefense') {
          // Overpass on serve receive: receivers wait until pass contact then go to base;
          // non-receivers start moving toward attack transition until pass contact, then pivot to base defense.
          const receiverRoleIds = candidates.map((p) => p.roleId);
          snap.holdRoleIdsUntilPass = receiverRoleIds;
          const attackTargets = getPositionsForPhase(simRotation, 'attackTransition', {
            swapR1Pins: simRotation === 1,
          });
          const midByRole = {};
          for (const target of Object.values(attackTargets)) {
            if (receiverRoleIds.includes(target.roleId)) continue;
            const start = snap.byRole[target.roleId];
            if (start) {
              midByRole[target.roleId] = {
                x: start.x + (target.x - start.x) * 0.6,
                y: start.y + (target.y - start.y) * 0.6,
              };
            }
          }
          snap.midByRole = midByRole;
        }
        passerTag = chosen.tag;
      }
    }

    if (nextPhase === 'serveReceive') {
      setSimServing('them');
    } else if (nextPhase === 'preServe') {
      setSimServing('us');
    }
    setSimPhase(nextPhase);
    setSimHistory((prev) => [...prev.slice(-7), nextPhase]);
    startSimAnimation(snap);
    if (note) {
      setSimBanner(note);
    } else {
      const meta = PHASES.find((p) => p.id === nextPhase);
      if (passerTag && meta) {
        setSimBanner(`${meta.label} (pass by ${passerTag}): ${meta.description}`);
      } else {
        setSimBanner(meta ? `${meta.label}: ${meta.description}` : '');
      }
    }
  };

  const handleSimPoint = (winner) => {
    const snap = captureCurrentSimSnapshot();
    const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
    const allPlayers = Object.values(positions);
    const pickPasser = (filterFn) => {
      const list = allPlayers.filter(filterFn);
      return list.length > 0 ? pick(list) : pick(allPlayers);
    };
    let playDesc = '';
    let landing = null;
    let touchPt = null;

    if (winner === 'us') {
      if (simPhase === 'preServe') {
        playDesc = 'Ace!';
        landing = { x: 20 + Math.round(Math.random() * 60), y: -16 };
      } else if (simPhase === 'serveReceive') {
        const outcome = pick([
          { desc: 'Opponent service error into the net!', pt: { x: 35 + Math.round(Math.random() * 30), y: -1 } },
          { desc: 'Opponent serve sails long out of bounds!', pt: { x: 25 + Math.round(Math.random() * 50), y: 108 } },
          { desc: 'Opponent serve sails wide out of bounds!', pt: Math.random() < 0.5 ? { x: -8, y: 65 } : { x: 108, y: 65 } },
        ]);
        playDesc = outcome.desc;
        landing = outcome.pt;
      } else if (simPhase === 'baseDefense') {
        const outcome = pick([
          { desc: 'Opponent error wide out of bounds!', pt: Math.random() < 0.5 ? { x: -8, y: 52 } : { x: 108, y: 52 } },
          { desc: 'Opponent hit sails long out of bounds!', pt: { x: 25 + Math.round(Math.random() * 50), y: 108 } },
          { desc: 'Opponent error into the net!', pt: { x: 50, y: -1 } },
        ]);
        playDesc = outcome.desc;
        landing = outcome.pt;
      } else if (simPhase === 'outsideDefense') {
        const outcome = pick([
          { desc: 'Stuff block on the right pin!', pt: { x: 86, y: -7 } },
          { desc: 'Opponent outside hits wide out of bounds!', pt: { x: 108, y: 42 } },
          { desc: 'Opponent outside hits long out of bounds!', pt: { x: 32, y: 108 } },
        ]);
        playDesc = outcome.desc;
        landing = outcome.pt;
      } else if (simPhase === 'middleDefense') {
        const outcome = pick([
          { desc: 'Stuff block in the middle!', pt: { x: 50, y: -7 } },
          { desc: 'Opponent middle hits long out of bounds!', pt: { x: 50, y: 108 } },
          { desc: 'Opponent middle hits wide out of bounds!', pt: Math.random() < 0.5 ? { x: -8, y: 55 } : { x: 108, y: 55 } },
        ]);
        playDesc = outcome.desc;
        landing = outcome.pt;
      } else if (simPhase === 'rightSideDefense') {
        const outcome = pick([
          { desc: 'Stuff block on the left pin!', pt: { x: 14, y: -7 } },
          { desc: 'Opponent right side hits wide out of bounds!', pt: { x: -8, y: 42 } },
          { desc: 'Opponent right side hits long out of bounds!', pt: { x: 68, y: 108 } },
        ]);
        playDesc = outcome.desc;
        landing = outcome.pt;
      } else if (simPhase === 'freeBall') {
        const outcome = pick([
          { desc: 'Opponent free ball into the net!', pt: { x: 50, y: -1 } },
          { desc: 'Opponent free ball sails long out of bounds!', pt: { x: 45, y: 108 } },
        ]);
        playDesc = outcome.desc;
        landing = outcome.pt;
      } else if (simPhase === 'outsideAttack') {
        const outcome = pick([
          { desc: 'Outside kill!', pt: { x: 76, y: -16 } },
          { desc: 'Tooled off the block out of bounds!', pt: { x: -8, y: -12 } },
        ]);
        playDesc = outcome.desc;
        landing = outcome.pt;
      } else if (simPhase === 'middlePipeAttack') {
        const outcome = pick([
          { desc: 'Middle / Pipe kill!', pt: { x: 50, y: -16 } },
          { desc: 'Tooled off the block out of bounds!', pt: Math.random() < 0.5 ? { x: -8, y: -12 } : { x: 108, y: -12 } },
        ]);
        playDesc = outcome.desc;
        landing = outcome.pt;
      } else if (simPhase === 'rightSideAttack') {
        const outcome = pick([
          { desc: 'Right side kill!', pt: { x: 24, y: -16 } },
          { desc: 'Tooled off the block out of bounds!', pt: { x: 108, y: -12 } },
        ]);
        playDesc = outcome.desc;
        landing = outcome.pt;
      } else {
        playDesc = 'Point won!';
        landing = { x: 50, y: -15 };
      }
    } else {
      if (simPhase === 'preServe') {
        const outcome = pick([
          { desc: 'Service error into the net.', pt: { x: 50, y: 1 } },
          { desc: 'Serve sails long out of bounds.', pt: { x: 45, y: -17 } },
          { desc: 'Serve sails wide out of bounds.', pt: Math.random() < 0.5 ? { x: -8, y: -12 } : { x: 108, y: -12 } },
        ]);
        playDesc = outcome.desc;
        landing = outcome.pt;
      } else if (simPhase === 'serveReceive') {
        const shankPasser = pickPasser((p) => p.roleId !== 'S' && p.y >= 48 && p.y <= 80);
        const outcome = pick([
          { desc: 'Opponent ace!', pt: { x: 28 + Math.round(Math.random() * 44), y: 74 }, touch: null },
          {
            desc: `Shanked serve receive by ${shankPasser.tag} out of bounds.`,
            pt: shankPasser.x < 50 ? { x: -10, y: 56 } : { x: 110, y: 56 },
            touch: { x: shankPasser.x, y: shankPasser.y },
          },
        ]);
        playDesc = outcome.desc;
        landing = outcome.pt;
        touchPt = outcome.touch;
      } else if (simPhase === 'attackTransition') {
        const outcome = pick([
          { desc: 'Set drifts into the net.', pt: { x: 64, y: 0 } },
          { desc: 'Out-of-system set sails out past the antenna.', pt: { x: 112, y: 6 } },
          { desc: 'Bad set sails wide out of bounds.', pt: { x: -10, y: 8 } },
        ]);
        playDesc = outcome.desc;
        landing = outcome.pt;
      } else if (simPhase === 'outsideAttack') {
        const outcome = pick([
          { desc: 'Blocked on the left pin.', pt: { x: 18, y: 24 } },
          { desc: 'Outside hit sails wide out of bounds.', pt: { x: -8, y: -12 } },
          { desc: 'Outside hit sails long out of bounds.', pt: { x: 74, y: -17 } },
        ]);
        playDesc = outcome.desc;
        landing = outcome.pt;
      } else if (simPhase === 'middlePipeAttack') {
        const outcome = pick([
          { desc: 'Blocked in the middle.', pt: { x: 50, y: 24 } },
          { desc: 'Middle / Pipe hit sails long out of bounds.', pt: { x: 50, y: -17 } },
        ]);
        playDesc = outcome.desc;
        landing = outcome.pt;
      } else if (simPhase === 'rightSideAttack') {
        const outcome = pick([
          { desc: 'Blocked on the right pin.', pt: { x: 82, y: 24 } },
          { desc: 'Right side hit sails wide out of bounds.', pt: { x: 108, y: -12 } },
          { desc: 'Right side hit sails long out of bounds.', pt: { x: 26, y: -17 } },
        ]);
        playDesc = outcome.desc;
        landing = outcome.pt;
      } else if (simPhase === 'outsideDefense') {
        const blocker = pickPasser((p) => !isBackRowZone(p.zone) && p.x >= 55);
        const outcome = pick([
          { desc: 'Opponent outside kill.', pt: { x: 26, y: 78 }, touch: null },
          { desc: 'Tooled off our block out of bounds.', pt: { x: 110, y: 26 }, touch: { x: blocker.x, y: blocker.y } },
        ]);
        playDesc = outcome.desc;
        landing = outcome.pt;
        touchPt = outcome.touch;
      } else if (simPhase === 'middleDefense') {
        const digger = pickPasser((p) => p.roleId !== 'S' && p.y >= 42);
        const outcome = pick([
          { desc: 'Opponent middle kill.', pt: { x: 64, y: 72 }, touch: null },
          {
            desc: `Shanked dig by ${digger.tag} out of bounds.`,
            pt: digger.x < 50 ? { x: -10, y: 64 } : { x: 110, y: 64 },
            touch: { x: digger.x, y: digger.y },
          },
        ]);
        playDesc = outcome.desc;
        landing = outcome.pt;
        touchPt = outcome.touch;
      } else if (simPhase === 'rightSideDefense') {
        const blocker = pickPasser((p) => !isBackRowZone(p.zone) && p.x <= 45);
        const outcome = pick([
          { desc: 'Opponent right-side kill.', pt: { x: 74, y: 78 }, touch: null },
          { desc: 'Tooled off our block out of bounds.', pt: { x: -10, y: 26 }, touch: { x: blocker.x, y: blocker.y } },
        ]);
        playDesc = outcome.desc;
        landing = outcome.pt;
        touchPt = outcome.touch;
      } else if (simPhase === 'freeBall') {
        const passer = pickPasser((p) => isBackRowZone(p.zone) && p.y >= 50);
        playDesc = `Shanked free ball by ${passer.tag} out of bounds.`;
        touchPt = { x: passer.x, y: passer.y };
        landing = passer.x < 50 ? { x: -10, y: 58 } : { x: 110, y: 58 };
      } else {
        playDesc = 'Point lost.';
        landing = { x: 50, y: 70 };
      }
    }

    if (landing) {
      snap.ballVia = landing;
      if (touchPt) {
        snap.ballTouch = touchPt;
      }
      if (winner === 'us' && simPhase === 'preServe') {
        // On an ace, players release to Base Defense while the serve flies, then jog back to Pre-Serve
        const baseTargets = getPositionsForPhase(simRotation, 'baseDefense');
        const midByRole = {};
        for (const target of Object.values(baseTargets)) {
          midByRole[target.roleId] = { x: target.x, y: target.y };
        }
        snap.midByRole = midByRole;
      } else {
        snap.holdPlayersUntilPass = true;
      }
      snap.hideBallAfterVia = true;
    }

    if (winner === 'us') {
      setSimScore((prev) => ({ ...prev, us: prev.us + 1 }));
      if (simServing === 'them') {
        const nextRot = (simRotation % 6) + 1;
        setSimRotation(nextRot);
        setSimServing('us');
        setSimPhase('preServe');
        setSimHistory(['preServe']);
        setSimBanner(`${playDesc} Side-out — rotated to R${nextRot} (our serve).`);
      } else {
        setSimPhase('preServe');
        setSimHistory(['preServe']);
        setSimBanner(`${playDesc} Holding serve in R${simRotation}.`);
      }
    } else {
      setSimScore((prev) => ({ ...prev, them: prev.them + 1 }));
      setSimServing('them');
      setSimPhase('serveReceive');
      setSimHistory(['serveReceive']);
      setSimBanner(`${playDesc} Back to Serve Receive in R${simRotation}.`);
    }
    startSimAnimation(snap);
  };

  const handleSimOptionClick = (option) => {
    if (option.action === 'win') {
      handleSimPoint('us');
    } else if (option.action === 'lose') {
      handleSimPoint('them');
    } else {
      handleSimTransition(option.to);
    }
  };

  const handleSimReplay = () => {
    if (!simPrevSnapshot) return;
    startSimAnimation(simPrevSnapshot);
  };

  const handleSimScrub = (nextVal) => {
    if (simRafRef.current) {
      cancelAnimationFrame(simRafRef.current);
      simRafRef.current = null;
    }
    setSimAnimProgress(nextVal);
  };

  const handleSimReset = () => {
    if (simRafRef.current) {
      cancelAnimationFrame(simRafRef.current);
      simRafRef.current = null;
    }
    setSimRotation(1);
    setSimPhase('preServe');
    setSimServing('us');
    setSimScore({ us: 0, them: 0 });
    setSimHistory(['preServe']);
    setSimPrevSnapshot(null);
    setSimAnimProgress(1);
    setSimBanner('Match reset — our serve in R1.');
  };

  const simNextTransitions = GAME_SIM_TRANSITIONS[simPhase] || [];
  const simNextIds = useMemo(
    () => new Set(simNextTransitions.map((t) => t.to)),
    [simNextTransitions]
  );

  const handleCourtClick = (e) => {
    if (didDragRef.current || pointerDownOnPlayerRef.current) {
      didDragRef.current = false;
      pointerDownOnPlayerRef.current = false;
      return;
    }
    if (effectiveMode !== 'quiz' || isArrangeQuiz) {
      if (selectedRole) setSelectedRole(null);
      return;
    }
    if (effectiveMode !== 'quiz' || quizFeedback) return;
    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();
    // Map click inside the court rectangle (viewBox -12 -36 384 426, court is x:30..330, y:30..330)
    const svgX = -12 + ((e.clientX - rect.left) / rect.width) * 384;
    const svgY = -36 + ((e.clientY - rect.top) / rect.height) * 426;
    const maxY = quizQuestion.phaseId === 'preServe' ? 112 : 94;
    const courtX = Math.max(4, Math.min(96, ((svgX - 30) / 300) * 100));
    const courtY = Math.max(6, Math.min(maxY, ((svgY - 30) / 300) * 100));
    setPlacedPoint({ x: Math.round(courtX), y: Math.round(courtY) });
  };

  const handlePlayerPointerDown = (p) => (ev) => {
    if (!canDragPlayers) return;
    ev.stopPropagation();
    ev.preventDefault();
    didDragRef.current = false;
    pointerDownOnPlayerRef.current = true;
    setSelectedRole((prev) =>
      prev === 'L' && (p.roleId === 'MB1' || p.roleId === 'MB2') && isBackRowZone(p.zone)
        ? 'L'
        : p.roleId
    );
    setDraggingZone(p.zone);
    setDragBlockMsg('');
    if (svgRef.current && svgRef.current.setPointerCapture) {
      try {
        svgRef.current.setPointerCapture(ev.pointerId);
      } catch {
        // ignore if pointer capture is unavailable
      }
    }
  };

  const handleCourtPointerMove = (ev) => {
    if (!canDragPlayers || draggingZone == null || !svgRef.current) return;
    ev.preventDefault();
    const rect = svgRef.current.getBoundingClientRect();
    const svgX = -12 + ((ev.clientX - rect.left) / rect.width) * 384;
    const svgY = -36 + ((ev.clientY - rect.top) / rect.height) * 426;
    const rawX = ((svgX - 30) / 300) * 100;
    const rawY = ((svgY - 30) / 300) * 100;

    let minX = 4;
    let maxX = 96;
    let minY = 6;
    let maxY = 94;
    let leftBlocker = null;
    let rightBlocker = null;
    let frontBlocker = null;
    let backBlocker = null;

    const enforceOverlap = isArrangeQuiz || !allowPlaygroundOverlap;
    if (enforceOverlap) {
      for (const pair of OVERLAP_PAIRS) {
        if (pair.right === draggingZone && positions[pair.left]) {
          const limit = positions[pair.left].x + PLAYGROUND_OVERLAP_MARGIN;
          if (limit > minX) {
            minX = limit;
            leftBlocker = positions[pair.left];
          }
        }
        if (pair.left === draggingZone && positions[pair.right]) {
          const limit = positions[pair.right].x - PLAYGROUND_OVERLAP_MARGIN;
          if (limit < maxX) {
            maxX = limit;
            rightBlocker = positions[pair.right];
          }
        }
        if (pair.back === draggingZone && positions[pair.front]) {
          const limit = positions[pair.front].y + PLAYGROUND_OVERLAP_MARGIN;
          if (limit > minY) {
            minY = limit;
            frontBlocker = positions[pair.front];
          }
        }
        if (pair.front === draggingZone && positions[pair.back]) {
          const limit = positions[pair.back].y - PLAYGROUND_OVERLAP_MARGIN;
          if (limit < maxY) {
            maxY = limit;
            backBlocker = positions[pair.back];
          }
        }
      }
    }

    const current = positions[draggingZone];
    const nextX = minX <= maxX ? Math.max(minX, Math.min(maxX, rawX)) : current.x;
    const nextY = minY <= maxY ? Math.max(minY, Math.min(maxY, rawY)) : current.y;

    if (enforceOverlap) {
      const blocks = [];
      if (rawX < minX && leftBlocker) {
        blocks.push(`must stay right of ${leftBlocker.tag} (Z${leftBlocker.zone})`);
      } else if (rawX > maxX && rightBlocker) {
        blocks.push(`must stay left of ${rightBlocker.tag} (Z${rightBlocker.zone})`);
      }
      if (rawY < minY && frontBlocker) {
        blocks.push(`must stay behind ${frontBlocker.tag} (Z${frontBlocker.zone})`);
      } else if (rawY > maxY && backBlocker) {
        blocks.push(`must stay in front of ${backBlocker.tag} (Z${backBlocker.zone})`);
      }
      setDragBlockMsg(blocks.length > 0 ? `Overlap limit: ${blocks.join(' · ')}` : '');
    } else {
      setDragBlockMsg('');
    }

    const roundedX = Math.round(nextX * 10) / 10;
    const roundedY = Math.round(nextY * 10) / 10;
    if (Math.abs(roundedX - current.x) > 0.2 || Math.abs(roundedY - current.y) > 0.2) {
      didDragRef.current = true;
    }

    if (isArrangeQuiz) {
      setArrangeCoords((prev) => ({
        ...prev,
        [draggingZone]: { x: roundedX, y: roundedY },
      }));
    } else {
      setPlaygroundCoordsByRot((prev) => ({
        ...prev,
        [activeRotation]: {
          ...(prev[activeRotation] || {}),
          [draggingZone]: { x: roundedX, y: roundedY },
        },
      }));
    }
  };

  const handleCourtPointerUp = (ev) => {
    if (draggingZone == null) return;
    setDraggingZone(null);
    setDragBlockMsg('');
    if (svgRef.current && svgRef.current.releasePointerCapture) {
      try {
        svgRef.current.releasePointerCapture(ev.pointerId);
      } catch {
        // ignore
      }
    }
  };

  const handleResetPlayground = () => {
    setPlaygroundCoordsByRot((prev) => {
      if (!prev[activeRotation]) return prev;
      const next = { ...prev };
      delete next[activeRotation];
      return next;
    });
    setDragBlockMsg('');
  };

  const handleSubmitPlacement = () => {
    if (quizFeedback) return;
    if (isArrangeQuiz) {
      const idealPositions = getPositionsForPhase(activeRotation, 'serveReceive');
      const perZone = Object.values(idealPositions).map((target) => {
        const placed = positions[target.zone];
        const dist = Math.hypot(placed.x - target.x, placed.y - target.y);
        const faults = checkOverlapsForZone(positions, target.zone, placed, 'serveReceive');
        return {
          zone: target.zone,
          roleId: target.roleId,
          tag: target.tag,
          placed: { x: placed.x, y: placed.y },
          target,
          dist: Math.round(dist),
          overlapFaults: faults,
          isCorrect: faults.length === 0 && dist <= 22,
        };
      });
      const correctCount = perZone.filter((r) => r.isCorrect).length;
      const isCorrect = correctCount === perZone.length;
      const arrangeFaults = perZone.flatMap((r) => r.overlapFaults);
      setQuizFeedback({
        isArrange: true,
        isCorrect,
        correctCount,
        totalCount: perZone.length,
        perZone,
        overlapFaults: arrangeFaults,
      });
      setQuizStats((prev) => {
        const nextStreak = isCorrect ? prev.streak + 1 : 0;
        return {
          correct: prev.correct + (isCorrect ? 1 : 0),
          total: prev.total + 1,
          streak: nextStreak,
          bestStreak: Math.max(prev.bestStreak, nextStreak),
        };
      });
      if (store?.recordRotationQuizAttempt) {
        store
          .recordRotationQuizAttempt({
            quizStyle: 'arrange',
            rotationNum: quizQuestion.rotationNum,
            phaseId: 'serveReceive',
            isCorrect,
            correctCount,
            totalCount: perZone.length,
            overlapFaultCount: arrangeFaults.length,
            usedHint: showQuizHint,
            anonSessionId: playerSession ? null : quizAnonIdRef.current,
          })
          .then((persisted) => {
            if (persisted) setQuizStats(persisted);
          })
          .catch(() => {
            // keep optimistic stats
          });
      }
      return;
    }

    if (!placedPoint) return;
    const target = positions[quizQuestion.targetZone];
    const dist = Math.hypot(placedPoint.x - target.x, placedPoint.y - target.y);
    const isHiddenServeReceive =
      quizStyle === 'hidden' && quizQuestion.phaseId === 'serveReceive';
    const overlapTolerance = isHiddenServeReceive ? 12 : 0;
    const overlapFaults = isOverlapPhase(quizQuestion.phaseId)
      ? checkOverlapsForZone(
          positions,
          quizQuestion.targetZone,
          placedPoint,
          quizQuestion.phaseId,
          overlapTolerance
        )
      : [];
    const strictOverlapWarnings =
      isHiddenServeReceive && overlapFaults.length === 0
        ? checkOverlapsForZone(
            positions,
            quizQuestion.targetZone,
            placedPoint,
            quizQuestion.phaseId,
            0
          )
        : [];

    const isCorrect = overlapFaults.length === 0 && dist <= 22;
    setQuizFeedback({
      isCorrect,
      dist: Math.round(dist),
      overlapFaults,
      overlapWarnings: isCorrect ? strictOverlapWarnings : [],
      target,
    });
    setQuizStats((prev) => {
      const nextStreak = isCorrect ? prev.streak + 1 : 0;
      return {
        correct: prev.correct + (isCorrect ? 1 : 0),
        total: prev.total + 1,
        streak: nextStreak,
        bestStreak: Math.max(prev.bestStreak, nextStreak),
      };
    });
    if (store?.recordRotationQuizAttempt) {
      store
        .recordRotationQuizAttempt({
          quizStyle,
          rotationNum: quizQuestion.rotationNum,
          phaseId: quizQuestion.phaseId,
          isCorrect,
          targetRoleId: quizQuestion.targetRoleId,
          targetZone: quizQuestion.targetZone,
          distance: Math.round(dist),
          overlapFaultCount: overlapFaults.length,
          usedHint: showQuizHint,
          anonSessionId: playerSession ? null : quizAnonIdRef.current,
        })
        .then((persisted) => {
          if (persisted) setQuizStats(persisted);
        })
        .catch(() => {
          // keep optimistic stats
        });
    }
  };

  // Active overlap violations in Playground mode (when free-drag is enabled)
  const playgroundViolations = useMemo(() => {
    if (!isPlayground) return [];
    const list = [];
    for (const pair of OVERLAP_PAIRS) {
      if (pair.left && pair.right && positions[pair.left] && positions[pair.right]) {
        const l = positions[pair.left];
        const r = positions[pair.right];
        if (l.x >= r.x) {
          list.push({
            a: l,
            b: r,
            message: `${l.tag} (Z${l.zone}) must stay left of ${r.tag} (Z${r.zone})`,
          });
        }
      }
      if (pair.front && pair.back && positions[pair.front] && positions[pair.back]) {
        const f = positions[pair.front];
        const b = positions[pair.back];
        if (f.y >= b.y) {
          list.push({
            a: f,
            b: b,
            message: `${f.tag} (Z${f.zone}) must stay in front of ${b.tag} (Z${b.zone})`,
          });
        }
      }
    }
    return list;
  }, [isPlayground, positions]);

  // Neighbor overlap lines & allowed zone boundaries for selected player in Explore / Sim / Arrange Quiz
  const showQuizArrangeOverlays = isArrangeQuiz && !quizFeedback;
  const overlapLines = useMemo(() => {
    if (
      !isOverlapPhase(activePhase) ||
      !showOverlapLines ||
      (effectiveMode === 'quiz' && !showQuizArrangeOverlays) ||
      selectedZone == null
    ) {
      return [];
    }
    const lines = [];
    for (const pair of getOverlapPairsForPhase(activePhase)) {
      if (pair.left === selectedZone || pair.right === selectedZone) {
        lines.push({ a: positions[pair.left], b: positions[pair.right], kind: 'lr' });
      }
      if (pair.front === selectedZone || pair.back === selectedZone) {
        lines.push({ a: positions[pair.front], b: positions[pair.back], kind: 'fb' });
      }
    }
    return lines;
  }, [activePhase, showOverlapLines, effectiveMode, showQuizArrangeOverlays, selectedZone, positions]);

  const overlapBounds = useMemo(() => {
    if (
      !isOverlapPhase(activePhase) ||
      !showOverlapLines ||
      (effectiveMode === 'quiz' && !showQuizArrangeOverlays) ||
      selectedZone == null
    ) {
      return null;
    }
    if (activePhase === 'preServe' && selectedZone === 1) return null;
    let minX = 0;
    let maxX = 100;
    let minY = 0;
    let maxY = 100;
    const vLines = [];
    const hLines = [];
    for (const pair of getOverlapPairsForPhase(activePhase)) {
      if (pair.right === selectedZone && positions[pair.left]) {
        minX = Math.max(minX, positions[pair.left].x);
        vLines.push(positions[pair.left].x);
      }
      if (pair.left === selectedZone && positions[pair.right]) {
        maxX = Math.min(maxX, positions[pair.right].x);
        vLines.push(positions[pair.right].x);
      }
      if (pair.back === selectedZone && positions[pair.front]) {
        minY = Math.max(minY, positions[pair.front].y);
        hLines.push(positions[pair.front].y);
      }
      if (pair.front === selectedZone && positions[pair.back]) {
        maxY = Math.min(maxY, positions[pair.back].y);
        hLines.push(positions[pair.back].y);
      }
    }
    return { minX, maxX, minY, maxY, vLines, hLines };
  }, [activePhase, showOverlapLines, effectiveMode, showQuizArrangeOverlays, selectedZone, positions]);

  // Path arrows from Pre-Serve starting spots to Base Defense for all moving players
  const preServePaths = useMemo(() => {
    if (activePhase !== 'preServe' || effectiveMode === 'quiz') return [];
    const list = [];
    for (const p of Object.values(positions)) {
      const dest = getBaseDefensePos(p.roleId, p.zone);
      const dist = Math.hypot(dest.x - p.x, dest.y - p.y);
      if (dist < 4) continue;

      const sx = 30 + (p.x / 100) * 300;
      const sy = 30 + (p.y / 100) * 300;
      const ex = 30 + (dest.x / 100) * 300;
      const ey = 30 + (dest.y / 100) * 300;
      const role = ROLE_BY_ID[p.roleId] || ROLES[0];

      const isFrontRowPinSwitch =
        !isBackRowZone(p.zone) &&
        p.roleId !== 'MB1' &&
        p.roleId !== 'MB2' &&
        Math.abs(dest.x - p.x) > 15 &&
        p.y > dest.y + 5;

      let d;
      if (isFrontRowPinSwitch) {
        // Wide cubic curve: travel horizontally past MB/inside blocker, then sweep radially into base
        const dir = ex >= sx ? 1 : -1;
        const startX = sx + dir * 18;
        const endX = ex - dir * 15;
        const endY = ey + 20;
        const radialLen = Math.max(8, Math.min(30, (sy - endY) / 0.8));
        const c2x = endX - dir * (radialLen * 0.6);
        const c2y = endY + radialLen * 0.8;
        const c1x = c2x;
        const c1y = sy;
        d = `M ${startX} ${sy} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${endX} ${endY}`;
      } else {
        const dx = ex - sx;
        const dy = ey - sy;
        const len = Math.hypot(dx, dy) || 1;
        const startTrim = len > 42 ? 18 : 0;
        const endTrim = len > 40 ? 24 : Math.min(10, len * 0.4);
        const fx = sx + (dx / len) * startTrim;
        const fy = sy + (dy / len) * startTrim;
        const tx = ex - (dx / len) * endTrim;
        const ty = ey - (dy / len) * endTrim;
        d = `M ${fx} ${fy} L ${tx} ${ty}`;
      }

      list.push({
        zone: p.zone,
        d,
        ex,
        ey,
        color: role.color,
        tag: p.tag,
        isSelected: p.zone === selectedZone,
      });
    }
    // Render selected player's arrow last (on top of other arrows)
    return list.sort((a, b) => (a.isSelected ? 1 : b.isSelected ? -1 : 0));
  }, [activePhase, effectiveMode, positions, selectedZone]);

  return (
    <div className="max-w-5xl mx-auto space-y-3 sm:space-y-6">
      {/* Header Card */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5 sm:p-6 shadow-xl space-y-3 sm:space-y-4">
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/35 flex items-center justify-center text-cyan-300 shrink-0">
              <Compass className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-2xl font-bold text-white leading-tight truncate">
                5-1 Rotation Simulator
              </h1>
              <p className="hidden sm:block text-xs sm:text-sm text-slate-400">
                Visualize all 6 rotations, overlap rules, and base defense spots.
              </p>
            </div>
          </div>

          <a
            href={routeHref ? routeHref('clinic') : '../'}
            onClick={handleNavClinic}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Back to Clinic</span>
            <span className="sm:hidden">Back</span>
          </a>
        </div>

        {/* Mode Switcher */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-3 sm:rounded-xl sm:border sm:border-cyan-500/25 sm:bg-cyan-500/5 sm:px-4 sm:py-2.5">
          <div className="hidden sm:inline-flex items-center gap-2 text-xs font-semibold text-cyan-200">
            <Compass className="w-3.5 h-3.5 text-cyan-400" />
            Explore diagrams, simulate live rallies, or test yourself in Quiz Mode
          </div>
          <div className="grid grid-cols-3 sm:inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-950/90 sm:bg-slate-900 p-1 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setMode('explore')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 sm:px-3 py-2 sm:py-1.5 text-xs font-semibold transition cursor-pointer ${
                effectiveMode === 'explore'
                  ? 'bg-cyan-500/20 border border-cyan-400/40 text-cyan-200'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Eye className="w-3.5 h-3.5 shrink-0" />
              <span>Explore</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('sim')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 sm:px-3 py-2 sm:py-1.5 text-xs font-semibold transition cursor-pointer ${
                effectiveMode === 'sim'
                  ? 'bg-violet-500/20 border border-violet-400/40 text-violet-200'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Play className="w-3.5 h-3.5 shrink-0" />
              <span>Game Sim</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('quiz');
                handleStartNewQuestion();
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 sm:px-3 py-2 sm:py-1.5 text-xs font-semibold transition cursor-pointer ${
                effectiveMode === 'quiz'
                  ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-200'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Target className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">Quiz</span>
              <span className="hidden sm:inline">Quiz Mode</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-6 items-start">
        {/* Left: Interactive SVG Half-Court */}
        <div className="lg:col-span-7 rounded-2xl border border-slate-800 bg-slate-900/80 p-3 sm:p-5 space-y-2.5 sm:space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-cyan-500/15 border border-cyan-500/30 px-2.5 py-0.5 text-xs font-bold text-cyan-300">
                  {rotationMeta.name}
                </span>
                <span className="rounded-lg bg-slate-800 border border-slate-700 px-2.5 py-0.5 text-xs font-semibold text-slate-200">
                  {phaseMeta.label}
                </span>
              </div>
            </div>

            {(effectiveMode !== 'quiz' || isArrangeQuiz) && isOverlapPhase(activePhase) && (
              <div className="flex items-center gap-3">
                {(isPlayground || (isArrangeQuiz && !quizFeedback)) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (isArrangeQuiz) {
                        setArrangeCoords({ ...STANDARD_ROTATION_SPOTS });
                        setDragBlockMsg('');
                      } else {
                        handleResetPlayground();
                      }
                    }}
                    disabled={!isArrangeQuiz && !playgroundCoordsByRot[activeRotation]}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset Spots
                  </button>
                )}
                <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showOverlapLines}
                    onChange={(e) => setShowOverlapLines(e.target.checked)}
                    className="rounded border-slate-600 bg-slate-800 text-cyan-400 focus:ring-cyan-500"
                  />
                  Show Overlap Links
                </label>
              </div>
            )}

            {effectiveMode === 'explore' && isDefensePhase(activePhase) && (
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showCoverageAreas}
                  onChange={(e) => setShowCoverageAreas(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-800 text-cyan-400 focus:ring-cyan-500"
                />
                Show Coverage Areas
              </label>
            )}
          </div>

          {/* Half-Court SVG */}
          <div className="relative w-full max-w-[340px] sm:max-w-[430px] lg:max-w-[460px] mx-auto">
            <svg
              ref={svgRef}
              viewBox="-12 -36 384 426"
              onClick={handleCourtClick}
              onPointerMove={handleCourtPointerMove}
              onPointerUp={handleCourtPointerUp}
              onPointerCancel={handleCourtPointerUp}
              className={`w-full h-auto rounded-2xl border border-slate-800 bg-slate-950 select-none ${
                canDragPlayers ? 'touch-none' : ''
              } ${
                draggingZone != null
                  ? 'cursor-grabbing'
                  : effectiveMode === 'quiz' && !isArrangeQuiz && !quizFeedback
                    ? 'cursor-crosshair'
                    : ''
              }`}
              role="img"
              aria-label={`Volleyball half-court diagram for ${rotationMeta.name} ${phaseMeta.label}`}
            >
              <defs>
                <clipPath id="courtSurfaceClip">
                  <rect x="30" y="30" width="300" height="300" rx="4" />
                </clipPath>
                {preServePaths.map((arrow) => (
                  <marker
                    key={`marker-${arrow.zone}`}
                    id={`preServeArrowHead-${arrow.zone}`}
                    viewBox="0 0 10 10"
                    refX="1.5"
                    refY="5"
                    markerUnits="userSpaceOnUse"
                    markerWidth={arrow.isSelected ? 12 : 10}
                    markerHeight={arrow.isSelected ? 12 : 10}
                    orient="auto"
                  >
                    <path d="M 0 1 L 10 5 L 0 9 z" fill={arrow.color} />
                  </marker>
                ))}
              </defs>

              {/* Out-of-bounds apron */}
              <rect x="-12" y="-36" width="384" height="426" fill="#0f172a" />

              {/* Playable court surface fill */}
              <rect x="30" y="30" width="300" height="300" rx="4" fill="#1e293b" />

              {/* Subtle Zone Numbers */}
              {[
                { z: '4', x: 75, y: 78 },
                { z: '3', x: 180, y: 78 },
                { z: '2', x: 285, y: 78 },
                { z: '5', x: 75, y: 240 },
                { z: '6', x: 180, y: 240 },
                { z: '1', x: 285, y: 240 },
              ].map((zm) => (
                <text
                  key={zm.z}
                  x={zm.x}
                  y={zm.y}
                  textAnchor="middle"
                  fill="#475569"
                  fontSize="24"
                  fontWeight="800"
                  opacity="0.35"
                >
                  {zm.z}
                </text>
              ))}

              {/* Defensive coverage areas & block shadow */}
              {effectiveMode === 'explore' && isDefensePhase(activePhase) && showCoverageAreas && (
                <g pointerEvents="none">
                  {(() => {
                    const shadow = getBlockShadowForPhase(activePhase);
                    if (!shadow) return null;
                    const pts = shadow.points
                      .map(([px, py]) => `${30 + (px / 100) * 300},${30 + (py / 100) * 300}`)
                      .join(' ');
                    return (
                      <g clipPath="url(#courtSurfaceClip)">
                        <polygon
                          points={pts}
                          fill="#94a3b8"
                          fillOpacity="0.16"
                          stroke="#cbd5e1"
                          strokeOpacity="0.38"
                          strokeWidth="1.25"
                          strokeDasharray="3 3"
                        />
                        <text
                          x={30 + (shadow.labelPos.x / 100) * 300}
                          y={30 + (shadow.labelPos.y / 100) * 300}
                          textAnchor="middle"
                          fill="#cbd5e1"
                          fontSize="8"
                          fontWeight="700"
                          letterSpacing="1"
                          opacity="0.55"
                        >
                          BLOCK
                        </text>
                      </g>
                    );
                  })()}

                  {Object.values(positions)
                    .filter((p) => p.coveragePath)
                    .sort((a, b) => (a.zone === selectedZone ? 1 : b.zone === selectedZone ? -1 : 0))
                    .map((p) => {
                      const role = ROLE_BY_ID[p.roleId] || ROLES[0];
                      const isSelected = p.zone === selectedZone;
                      return (
                        <path
                          key={`cov-${p.zone}`}
                          d={scaleCourtPath(p.coveragePath)}
                          fill={role.color}
                          fillOpacity={isSelected ? 0.28 : 0.12}
                          stroke={role.color}
                          strokeOpacity={isSelected ? 0.9 : 0.4}
                          strokeWidth={isSelected ? 2 : 1.25}
                          strokeLinejoin="round"
                        />
                      );
                    })}
                </g>
              )}

              {/* Allowed Standing Zone region coloring */}
              {overlapBounds && (
                <rect
                  x={30 + (overlapBounds.minX / 100) * 300}
                  y={30 + (overlapBounds.minY / 100) * 300}
                  width={Math.max(0, ((overlapBounds.maxX - overlapBounds.minX) / 100) * 300)}
                  height={Math.max(0, ((overlapBounds.maxY - overlapBounds.minY) / 100) * 300)}
                  fill="#22d3ee"
                  fillOpacity="0.08"
                />
              )}

              {/* Court border, 10-foot / 3m Attack line, and Net */}
              <rect x="30" y="30" width="300" height="300" rx="4" fill="none" stroke="#cbd5e1" strokeWidth="2.5" />
              <line x1="30" y1="130" x2="330" y2="130" stroke="#94a3b8" strokeWidth="2" />
              <line x1="20" y1="30" x2="340" y2="30" stroke="#38bdf8" strokeWidth="5" strokeLinecap="round" />
              <text x="34" y="20" textAnchor="start" fill="#38bdf8" fontSize="10" fontWeight="800" letterSpacing="2" opacity="0.85">
                NET
              </text>

              {/* Faint Boundary Guidelines */}
              {overlapBounds && (
                <g>
                  {overlapBounds.vLines.map((vx, i) => (
                    <line
                      key={`v-${i}`}
                      x1={30 + (vx / 100) * 300}
                      y1={30}
                      x2={30 + (vx / 100) * 300}
                      y2={330}
                      stroke="#f59e0b"
                      strokeWidth="1.5"
                      strokeDasharray="3 3"
                      opacity="0.38"
                    />
                  ))}
                  {overlapBounds.hLines.map((hy, i) => (
                    <line
                      key={`h-${i}`}
                      x1={30}
                      y1={30 + (hy / 100) * 300}
                      x2={330}
                      y2={30 + (hy / 100) * 300}
                      stroke="#38bdf8"
                      strokeWidth="1.5"
                      strokeDasharray="3 3"
                      opacity="0.38"
                    />
                  ))}
                </g>
              )}

              {/* Overlap Relationship Lines */}
              {overlapLines.map((line, i) => (
                <line
                  key={i}
                  x1={30 + (line.a.x / 100) * 300}
                  y1={30 + (line.a.y / 100) * 300}
                  x2={30 + (line.b.x / 100) * 300}
                  y2={30 + (line.b.y / 100) * 300}
                  stroke={line.kind === 'lr' ? '#f59e0b' : '#38bdf8'}
                  strokeWidth="2"
                  strokeDasharray="4 4"
                  opacity="0.75"
                />
              ))}

              {/* Playground Violated Overlap Lines */}
              {playgroundViolations.map((v, i) => (
                <line
                  key={`violation-${i}`}
                  x1={30 + (v.a.x / 100) * 300}
                  y1={30 + (v.a.y / 100) * 300}
                  x2={30 + (v.b.x / 100) * 300}
                  y2={30 + (v.b.y / 100) * 300}
                  stroke="#f43f5e"
                  strokeWidth="3"
                  strokeDasharray="5 3"
                  opacity="0.95"
                />
              ))}

              {/* Target Correct Radius in Quiz Feedback (Standard / All Hidden) */}
              {effectiveMode === 'quiz' && quizFeedback && !quizFeedback.isArrange && (
                <circle
                  cx={30 + (quizFeedback.target.x / 100) * 300}
                  cy={30 + (quizFeedback.target.y / 100) * 300}
                  r={66}
                  fill="#10b981"
                  fillOpacity="0.12"
                  stroke="#10b981"
                  strokeWidth="1.5"
                  strokeDasharray="4 4"
                />
              )}

              {/* Arrange All 6 Quiz Feedback Overlays */}
              {effectiveMode === 'quiz' && quizFeedback?.isArrange && (
                <g pointerEvents="none">
                  {quizFeedback.perZone.map((r) => {
                    const px = 30 + (r.placed.x / 100) * 300;
                    const py = 30 + (r.placed.y / 100) * 300;
                    const tx = 30 + (r.target.x / 100) * 300;
                    const ty = 30 + (r.target.y / 100) * 300;
                    return (
                      <g key={`arrange-fb-${r.zone}`}>
                        {!r.isCorrect && (
                          <>
                            <line
                              x1={px}
                              y1={py}
                              x2={tx}
                              y2={ty}
                              stroke="#f43f5e"
                              strokeWidth="2"
                              strokeDasharray="4 3"
                              opacity="0.85"
                            />
                            <circle
                              cx={tx}
                              cy={ty}
                              r="16"
                              fill="#10b981"
                              fillOpacity="0.18"
                              stroke="#10b981"
                              strokeWidth="2"
                              strokeDasharray="3 2"
                            />
                            <text
                              x={tx}
                              y={ty + 3.5}
                              textAnchor="middle"
                              fill="#a7f3d0"
                              fontSize="9"
                              fontWeight="800"
                            >
                              {r.tag}
                            </text>
                          </>
                        )}
                      </g>
                    );
                  })}
                </g>
              )}

              {/* Pre-Serve destination ghost rings & transition path arrows (rendered below players) */}
              {preServePaths.length > 0 && (
                <g pointerEvents="none">
                  {preServePaths.map((arrow) => {
                    const noneSelected = selectedZone == null;
                    const arrowOpacity = noneSelected ? 0.72 : arrow.isSelected ? 0.95 : 0.35;
                    const arrowWidth = noneSelected ? 2.5 : arrow.isSelected ? 3 : 2;
                    return (
                      <g key={`arrow-${arrow.zone}`} opacity={arrowOpacity}>
                        {arrow.isSelected && (
                          <circle
                            cx={arrow.ex}
                            cy={arrow.ey}
                            r="15"
                            fill={arrow.color}
                            fillOpacity="0.12"
                            stroke={arrow.color}
                            strokeWidth="1.5"
                            strokeDasharray="3 3"
                            opacity="0.85"
                          />
                        )}
                        <path
                          d={arrow.d}
                          fill="none"
                          stroke={arrow.color}
                          strokeWidth={arrowWidth}
                          strokeLinecap="round"
                          markerEnd={`url(#preServeArrowHead-${arrow.zone})`}
                        />
                      </g>
                    );
                  })}
                </g>
              )}

              {/* Players */}
              {Object.values(positions).map((p) => {
                const isTargetQuizHidden =
                  effectiveMode === 'quiz' &&
                  !quizFeedback &&
                  (quizStyle === 'hidden' ||
                    (quizStyle === 'standard' && p.zone === quizQuestion.targetZone));
                if (isTargetQuizHidden) return null;

                const cx = 30 + (p.x / 100) * 300;
                const cy = 30 + (p.y / 100) * 300;
                const role = ROLE_BY_ID[p.roleId] || ROLES[0];
                const isSelected = p.zone === selectedZone;
                const arrangeGrade =
                  effectiveMode === 'quiz' && quizFeedback?.isArrange
                    ? quizFeedback.perZone.find((r) => r.zone === p.zone)
                    : null;

                return (
                  <g
                    key={p.roleId}
                    style={{
                      transform: `translate(${cx}px, ${cy}px)`,
                    }}
                    onPointerDown={handlePlayerPointerDown(p)}
                    onClick={(ev) => {
                      if (effectiveMode !== 'quiz' || isArrangeQuiz) {
                        ev.stopPropagation();
                        didDragRef.current = false;
                        pointerDownOnPlayerRef.current = false;
                        if (canDragPlayers) {
                          setSelectedRole((prev) =>
                            prev === 'L' && isSelected ? 'L' : p.roleId
                          );
                        } else {
                          setSelectedRole((prev) =>
                            isSelected ? null : p.roleId
                          );
                        }
                      }
                    }}
                    className={
                      canDragPlayers
                        ? draggingZone === p.zone
                          ? 'cursor-grabbing'
                          : 'cursor-grab'
                        : effectiveMode !== 'quiz'
                          ? 'cursor-pointer'
                          : ''
                    }
                  >
                    {canDragPlayers && (
                      <circle cx={0} cy={0} r="26" fill="transparent" />
                    )}
                    {arrangeGrade && (
                      <circle
                        cx={0}
                        cy={0}
                        r="23"
                        fill="none"
                        stroke={arrangeGrade.isCorrect ? '#10b981' : '#f43f5e'}
                        strokeWidth="2.5"
                        opacity="0.9"
                      />
                    )}
                    {isSelected && !arrangeGrade && (
                      <circle
                        cx={0}
                        cy={0}
                        r="24"
                        fill="none"
                        stroke={role.color}
                        strokeWidth="2.5"
                        opacity="0.75"
                      />
                    )}
                    <circle
                      cx={0}
                      cy={0}
                      r="18"
                      fill={isSelected ? role.color : '#0f172a'}
                      stroke={role.color}
                      strokeWidth="2.5"
                    />
                    <text
                      x={0}
                      y={4}
                      textAnchor="middle"
                      fill={isSelected ? '#020617' : '#f8fafc'}
                      fontSize={p.tag.length >= 4 ? '9.5' : '11'}
                      fontWeight="800"
                    >
                      {p.tag}
                    </text>
                    <text
                      x={0}
                      y={29}
                      textAnchor="middle"
                      fill="#94a3b8"
                      fontSize="8.5"
                      fontWeight="700"
                    >
                      Z{p.zone}
                    </text>
                  </g>
                );
              })}

              {/* Animated Volleyball Indicator (Game Sim only) */}
              {ballPos && (
                <g
                  pointerEvents="none"
                  style={{
                    transform: `translate(${30 + (ballPos.x / 100) * 300}px, ${30 + (ballPos.y / 100) * 300}px)`,
                  }}
                >
                  <circle cx={0} cy={0} r="13" fill="#facc15" fillOpacity="0.22" />
                  <circle cx={0} cy={0} r="9.5" fill="#fef08a" stroke="#1d4ed8" strokeWidth="1.6" />
                  <path
                    d="M -6.5 -5.5 Q 0 0 6.5 -5.5 M -8 2.5 Q 0 -2 8 2.5 M 0 -9.5 Q 3 0 0 9.5"
                    fill="none"
                    stroke="#2563eb"
                    strokeWidth="1.2"
                    strokeLinecap="round"
                  />
                </g>
              )}

              {/* User Placed Pin in Quiz Mode (Standard / All Hidden) */}
              {effectiveMode === 'quiz' && !isArrangeQuiz && placedPoint && (
                <g>
                  <circle
                    cx={30 + (placedPoint.x / 100) * 300}
                    cy={30 + (placedPoint.y / 100) * 300}
                    r="18"
                    fill={
                      quizFeedback
                        ? quizFeedback.isCorrect
                          ? '#10b981'
                          : '#f43f5e'
                        : '#38bdf8'
                    }
                    fillOpacity="0.9"
                    stroke="#ffffff"
                    strokeWidth="2.5"
                  />
                  <text
                    x={30 + (placedPoint.x / 100) * 300}
                    y={30 + (placedPoint.y / 100) * 300 + 4}
                    textAnchor="middle"
                    fill="#020617"
                    fontSize="11"
                    fontWeight="800"
                  >
                    {positions[quizQuestion.targetZone]?.tag}
                  </text>
                </g>
              )}
            </svg>
          </div>

          {isPlayground ? (
            <div
              className={`rounded-xl border px-3 py-2 min-h-[40px] text-xs flex flex-wrap items-center justify-between gap-2 transition ${
                playgroundViolations.length > 0
                  ? 'border-rose-500/50 bg-rose-500/10 text-rose-200'
                  : dragBlockMsg
                    ? 'border-amber-500/45 bg-amber-500/10 text-amber-200'
                    : 'border-cyan-500/25 bg-cyan-500/5 text-slate-300'
              }`}
            >
              <span className="min-w-0 flex-1">
                {playgroundViolations.length > 0
                  ? `Overlap Fault: ${playgroundViolations.map((v) => v.message).join(' · ')}`
                  : dragBlockMsg
                    ? dragBlockMsg
                    : allowPlaygroundOverlap
                      ? 'Overlap violations allowed — drag players freely to test legal vs. illegal positions.'
                      : 'Drag any player on the court — overlap boundaries automatically prevent illegal positions.'}
              </span>
              <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-200 cursor-pointer select-none shrink-0">
                <input
                  type="checkbox"
                  checked={allowPlaygroundOverlap}
                  onChange={(e) => {
                    setAllowPlaygroundOverlap(e.target.checked);
                    setDragBlockMsg('');
                  }}
                  className="rounded border-slate-600 bg-slate-800 text-rose-400 focus:ring-rose-500"
                />
                Allow Overlap Violations
              </label>
            </div>
          ) : effectiveMode === 'sim' ? (
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-slate-300">
                  {simPrevSnapshot
                    ? `Transition: ${simPrevSnapshot.phaseLabel} → ${SIM_FLOWCHART_LABELS[simPhase] || simPhase}`
                    : 'Transition Progress (pick a next state to animate)'}
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-cyan-300 font-semibold">
                    {Math.round(simAnimProgress * 100)}%
                  </span>
                  <button
                    type="button"
                    disabled={!simPrevSnapshot}
                    onClick={handleSimReplay}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                    Replay
                  </button>
                </div>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                disabled={!simPrevSnapshot}
                value={Math.round(simAnimProgress * 100)}
                onChange={(e) => handleSimScrub(Number(e.target.value) / 100)}
                aria-label="Animation transition progress"
                className="w-full accent-violet-400 disabled:opacity-40 cursor-pointer"
              />
            </div>
          ) : isArrangeQuiz ? (
            <div
              className={`rounded-xl border px-3 py-2 min-h-[40px] text-xs flex items-center justify-between gap-2 transition ${
                dragBlockMsg
                  ? 'border-amber-500/45 bg-amber-500/10 text-amber-200'
                  : 'border-emerald-500/25 bg-emerald-500/5 text-slate-300'
              }`}
            >
              <span>
                {dragBlockMsg ||
                  (quizFeedback
                    ? 'Green rings mark correct players; dashed green circles show ideal spots for off-target players.'
                    : 'Drag all 6 players from their rotation spots into Serve Receive formation (overlaps are enforced).')}
              </span>
            </div>
          ) : (
            <p className="text-xs text-slate-400 text-center">
              {effectiveMode === 'explore'
                ? 'Tap any player on the court to inspect their zone and overlap rules.'
                : quizFeedback
                  ? 'Green ring shows the ideal target zone.'
                  : quizStyle === 'hidden'
                    ? 'All teammates are hidden — tap where this player stands, then check your spot.'
                    : 'Tap on the court to place your player, then check your spot.'}
            </p>
          )}
        </div>

        {/* Right: Controls & Coaching Notes */}
        <div className="lg:col-span-5 space-y-3 sm:space-y-4">
          {effectiveMode === 'explore' ? (
            <>
              {/* Rotation Picker */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Select Rotation
                  </h2>
                  <span className="text-xs text-cyan-300 font-semibold">
                    Setter in Zone {rotationMeta.setterZone}
                  </span>
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                  {[1, 2, 3, 4, 5, 6].map((num) => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => setRotationNum(num)}
                      className={`rounded-xl min-h-[42px] sm:min-h-0 py-2 text-xs font-bold border active:scale-[0.97] transition cursor-pointer ${
                        rotationNum === num
                          ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200 shadow'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white hover:border-slate-700'
                      }`}
                    >
                      R{num}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">{rotationMeta.summary}</p>
              </div>

              {/* Phase Picker */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-3">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Game Phase
                </h2>
                <div className="space-y-2.5">
                  {PHASE_GROUPS.map((groupName) => (
                    <div key={groupName} className="space-y-1">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        {groupName}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {PHASES.filter((ph) => ph.group === groupName).map((ph) => (
                          <button
                            key={ph.id}
                            type="button"
                            onClick={() => setPhaseId(ph.id)}
                            className={`rounded-xl px-2 py-1.5 text-xs font-semibold border transition cursor-pointer ${
                              phaseId === ph.id
                                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                                : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                            }`}
                          >
                            {ph.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-slate-400">{phaseMeta.description}</p>
              </div>

              {/* Position Focus & Tip */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Highlight Position
                  </h2>
                  {selectedRole && (
                    <button
                      type="button"
                      onClick={() => setSelectedRole(null)}
                      className="text-[11px] font-semibold text-slate-400 hover:text-white transition cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {SELECTABLE_ROLES.map((r) => {
                    const isSelected = selectedRole === r.id;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setSelectedRole((prev) => (prev === r.id ? null : r.id))}
                        className={`rounded-xl px-2.5 py-2 text-xs font-semibold border transition cursor-pointer ${
                          isSelected
                            ? r.bg
                            : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                        }`}
                      >
                        {r.short} · {r.label.split(' ')[0]}
                      </button>
                    );
                  })}
                </div>

                {activePlayerInfo ? (
                  <div className="rounded-xl border border-slate-700/80 bg-slate-950/90 p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-white">
                        {ROLE_BY_ID[activePlayerInfo.roleId]?.label}
                        {activePlayerInfo.tag === 'L' ? ' (Libero in Back Row)' : ''}
                      </span>
                      <span className="text-[11px] font-mono text-cyan-300">
                        Zone {activePlayerInfo.zone} ({isBackRowZone(activePlayerInfo.zone) ? 'Back' : 'Front'})
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">{activePlayerInfo.tip}</p>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    Select a player on the court or a position above to highlight their role and coaching tip.
                  </p>
                )}
              </div>
            </>
          ) : effectiveMode === 'sim' ? (
            /* Game Simulator Panel */
            <div className="space-y-4">
              {/* Next State Controls (top of Game Sim controls on mobile for immediate access right below court) */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5 sm:p-4 space-y-2.5 sm:space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-violet-300">
                    <GitBranch className="w-3.5 h-3.5" />
                    Next Game State
                  </div>
                  <div className="flex items-center gap-1.5 text-xs">
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-950 border border-slate-800 px-2 py-0.5 font-bold">
                      <span className="text-emerald-300">Us {simScore.us}</span>
                      <span className="text-slate-600">–</span>
                      <span className="text-rose-300">{simScore.them} Them</span>
                    </span>
                    <button
                      type="button"
                      onClick={handleSimReset}
                      title="Reset match"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-300 hover:text-white hover:bg-slate-700 transition cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reset
                    </button>
                  </div>
                </div>
                {simBanner && (
                  <p className="text-xs text-slate-300 leading-relaxed">{simBanner}</p>
                )}

                <div className="space-y-1.5">
                  {simNextTransitions.map((tr, idx) => {
                    const rotateHint =
                      tr.action === 'win' && simServing === 'them'
                        ? ` (Rotate → R${(simRotation % 6) + 1})`
                        : '';
                    return (
                      <button
                        key={`${simPhase}-${tr.to}-${tr.action || 'move'}-${idx}`}
                        type="button"
                        onClick={() => handleSimOptionClick(tr)}
                        className={`w-full flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 sm:py-2 text-xs font-semibold transition cursor-pointer ${
                          SIM_TONE_CLASSES[tr.tone] || SIM_TONE_CLASSES.cyan
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5 text-left">
                          {tr.action === 'win' && (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-lime-300" />
                          )}
                          {tr.action === 'lose' && (
                            <XCircle className="w-3.5 h-3.5 shrink-0 text-rose-300" />
                          )}
                          <span>
                            {tr.label}
                            {rotateHint}
                          </span>
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Rotation Bar */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5 sm:p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-slate-400">
                    Rotation ·{' '}
                    <span className={simServing === 'us' ? 'text-emerald-300' : 'text-amber-300'}>
                      {simServing === 'us' ? 'Our Serve' : 'Receiving'}
                    </span>
                  </span>
                  <span className="text-cyan-300 font-semibold">
                    Setter in Z{rotationMeta.setterZone}
                  </span>
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                  {[1, 2, 3, 4, 5, 6].map((num) => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => {
                        const snap = captureCurrentSimSnapshot();
                        setSimRotation(num);
                        setSimBanner(`Switched to Rotation ${num}.`);
                        startSimAnimation(snap);
                      }}
                      className={`rounded-lg min-h-[42px] sm:min-h-0 py-2 sm:py-1.5 text-xs font-bold border active:scale-[0.97] transition cursor-pointer ${
                        simRotation === num
                          ? 'bg-violet-500/20 border-violet-400 text-violet-100 shadow'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white hover:border-slate-700'
                      }`}
                    >
                      R{num}
                    </button>
                  ))}
                </div>
              </div>

              {/* Interactive Rally State Flowchart */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Rally Flowchart
                  </h2>
                  <div className="flex items-center gap-2 text-[10px]">
                    <span className="inline-flex items-center gap-1 text-violet-300 font-semibold">
                      <span className="h-2 w-2 rounded-full bg-violet-400 animate-pulse" />
                      Current
                    </span>
                    <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                      <span className="h-2 w-2 rounded-full border border-emerald-400 bg-emerald-500/30" />
                      Next
                    </span>
                  </div>
                </div>

                {/* Two-column Rally Flow: Offense (Left) <-> Defense (Right) */}
                {(() => {
                  const renderNode = (id, extraClass = '') => {
                    const isCurrent = simPhase === id;
                    const isNext = !isCurrent && simNextIds.has(id);
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => handleSimTransition(id)}
                        className={`relative rounded-xl border px-2 py-1.5 text-[11px] font-semibold transition cursor-pointer text-center leading-tight ${extraClass} ${
                          isCurrent
                            ? 'border-violet-400 bg-violet-500/25 text-white ring-2 ring-violet-400/40 shadow-md shadow-violet-500/20'
                            : isNext
                              ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-100 hover:bg-emerald-500/25'
                              : 'border-slate-800 bg-slate-950/80 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                        }`}
                      >
                        <span className="inline-flex items-center justify-center gap-1">
                          {isCurrent && (
                            <span className="h-1.5 w-1.5 rounded-full bg-violet-300 animate-pulse shrink-0" />
                          )}
                          <span>{SIM_FLOWCHART_LABELS[id]}</span>
                        </span>
                      </button>
                    );
                  };

                  return (
                    <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3 space-y-2">
                      {/* Row 1: Serve Start (Serving Left, Receiving Right) */}
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <div className="text-[9px] font-bold uppercase tracking-wider text-cyan-400/80 text-center">
                            Serving Start
                          </div>
                          {renderNode('preServe', 'w-full')}
                        </div>
                        <div className="space-y-1">
                          <div className="text-[9px] font-bold uppercase tracking-wider text-emerald-400/80 text-center">
                            Receiving Start
                          </div>
                          {renderNode('serveReceive', 'w-full')}
                        </div>
                      </div>

                      {/* Vertical connectors Row 1 -> Row 2 */}
                      <div className="grid grid-cols-2 gap-3 text-center text-[10px] text-slate-500 leading-none select-none">
                        <div className={simPhase === 'preServe' ? 'text-cyan-400 font-bold' : ''}>
                          ↓ serve in
                        </div>
                        <div className={simPhase === 'serveReceive' ? 'text-emerald-400 font-bold' : ''}>
                          ↓ pass in system
                        </div>
                      </div>

                      {/* Row 2: Rally Hubs (Base Defense <-> Attack Transition) */}
                      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
                        {renderNode('baseDefense', 'w-full py-2')}
                        <span
                          className={`text-xs font-bold select-none ${
                            simPhase === 'attackTransition' || simPhase === 'baseDefense'
                              ? 'text-cyan-300'
                              : 'text-slate-600'
                          }`}
                          title="Free ball / ball over"
                        >
                          ⇄
                        </span>
                        {renderNode('attackTransition', 'w-full py-2')}
                      </div>

                      {/* Vertical connectors Row 2 -> Row 3 */}
                      <div className="grid grid-cols-2 gap-3 text-center text-[10px] text-slate-500 leading-none select-none">
                        <div className={simPhase === 'baseDefense' ? 'text-amber-400 font-bold' : ''}>
                          ↓ opponent sets
                        </div>
                        <div className={simPhase === 'attackTransition' ? 'text-emerald-400 font-bold' : ''}>
                          ↓ set hitter
                        </div>
                      </div>

                      {/* Row 3: Defense (Left) & Attack (Right) Branches */}
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500 text-center">
                            Our Defense
                          </div>
                          <div className="grid grid-cols-1 gap-1">
                            {renderNode('outsideDefense', 'w-full')}
                            {renderNode('middleDefense', 'w-full')}
                            {renderNode('rightSideDefense', 'w-full')}
                            {renderNode('freeBall', 'w-full')}
                          </div>
                        </div>
                        <div className="space-y-1">
                          <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500 text-center">
                            Our Attack
                          </div>
                          <div className="grid grid-cols-1 gap-1">
                            {renderNode('outsideAttack', 'w-full')}
                            {renderNode('middlePipeAttack', 'w-full')}
                            {renderNode('rightSideAttack', 'w-full')}
                          </div>
                        </div>
                      </div>

                      {/* Return Loop Legend */}
                      <div className="pt-1.5 border-t border-slate-800/80 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-[10px] text-slate-500">
                        <span>Defense → Attack Transition / Base</span>
                        <span>·</span>
                        <span>Attacks → Base Defense / Recycle</span>
                      </div>
                    </div>
                  );
                })()}

                {/* Rally Trail */}
                {simHistory.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1 text-[10px] text-slate-400">
                    <span className="font-semibold text-slate-500 mr-0.5">Rally:</span>
                    {simHistory.map((stepId, idx) => (
                      <React.Fragment key={`${stepId}-${idx}`}>
                        {idx > 0 && <span className="text-slate-600">→</span>}
                        <span
                          className={
                            idx === simHistory.length - 1
                              ? 'text-violet-200 font-semibold'
                              : 'text-slate-400'
                          }
                        >
                          {SIM_FLOWCHART_LABELS[stepId] || stepId}
                        </span>
                      </React.Fragment>
                    ))}
                  </div>
                )}
              </div>

              {/* Track a Player Through the Rally */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Track Position
                  </h2>
                  {selectedRole && (
                    <button
                      type="button"
                      onClick={() => setSelectedRole(null)}
                      className="text-[11px] font-semibold text-slate-400 hover:text-white transition cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {SELECTABLE_ROLES.map((r) => {
                    const isSelected = selectedRole === r.id;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setSelectedRole((prev) => (prev === r.id ? null : r.id))}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold border transition cursor-pointer ${
                          isSelected
                            ? r.bg
                            : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                        }`}
                      >
                        {r.short}
                      </button>
                    );
                  })}
                </div>
                {activePlayerInfo && (
                  <p className="text-xs text-slate-300 leading-relaxed pt-1">
                    <span className="font-semibold text-white">
                      {ROLE_BY_ID[activePlayerInfo.roleId]?.label} (Z{activePlayerInfo.zone}):
                    </span>{' '}
                    {activePlayerInfo.tip}
                  </p>
                )}
              </div>
            </div>
          ) : (
            /* Interactive Quiz Panel */
            <div className="rounded-2xl border border-emerald-500/30 bg-slate-900/80 p-3.5 sm:p-5 space-y-3.5 sm:space-y-4">
              <div className="flex items-center justify-between">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-300">
                  <Sparkles className="w-3.5 h-3.5" />
                  Rotation Challenge
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2 py-1 text-slate-200 font-semibold">
                    <Trophy className="w-3.5 h-3.5 text-amber-400" />
                    {quizStats.correct}/{quizStats.total}
                  </span>
                  <span className="rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-2 py-1 text-emerald-300 font-semibold">
                    Streak: {quizStats.streak}
                  </span>
                </div>
              </div>

              {/* Prompt (placed at top so mobile users see prompt + Check button right below the court without scrolling) */}
              <div className="rounded-xl border border-slate-700 bg-slate-950 p-3.5 sm:p-4 space-y-1">
                <div className="text-xs text-slate-400">
                  {rotationMeta.name} · {phaseMeta.label}
                </div>
                {isArrangeQuiz ? (
                  <>
                    <div className="text-sm sm:text-base font-bold text-white">
                      Arrange all 6 players for{' '}
                      <span className="text-cyan-300">{rotationMeta.name} Serve Receive</span>
                    </div>
                    <div className="text-xs text-slate-400">
                      Setter starts in Zone {rotationMeta.setterZone}. Drag players from their 6 rotation spots without violating overlaps.
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-sm sm:text-base font-bold text-white">
                      Where does{' '}
                      <span className="text-cyan-300">
                        {ROLE_BY_ID[quizQuestion.targetRoleId]?.label} (
                        {positions[quizQuestion.targetZone]?.tag})
                      </span>{' '}
                      stand?
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs text-slate-400">
                      {showQuizHint || quizFeedback ? (
                        <span className="text-amber-300/90">
                          Hint: Starting Zone {quizQuestion.targetZone} (
                          {isBackRowZone(quizQuestion.targetZone) ? 'Back Row' : 'Front Row'})
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setShowQuizHint(true)}
                          className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20 transition cursor-pointer"
                        >
                          <HelpCircle className="w-3 h-3" />
                          Show Hint
                        </button>
                      )}
                      {quizStyle === 'hidden' && (
                        <span>· All other players hidden</span>
                      )}
                    </div>
                  </>
                )}
              </div>

              {/* Feedback or Check Button */}
              {quizFeedback ? (
                <div
                  className={`rounded-xl border p-3.5 sm:p-4 space-y-2 ${
                    quizFeedback.isCorrect
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-100'
                      : 'border-rose-500/40 bg-rose-500/10 text-rose-100'
                  }`}
                >
                  <div className="flex items-center gap-2 font-bold text-sm">
                    {quizFeedback.isCorrect ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        {quizFeedback.isArrange ? 'Spot on! All 6 players in formation!' : 'Spot on!'}
                      </>
                    ) : (
                      <>
                        <XCircle className="w-4 h-4 text-rose-400" />
                        {quizFeedback.isArrange
                          ? `${quizFeedback.correctCount}/${quizFeedback.totalCount} players in position`
                          : quizFeedback.overlapFaults.length > 0
                            ? 'Overlap Fault!'
                            : 'Slightly off position'}
                      </>
                    )}
                  </div>
                  {quizFeedback.isArrange ? (
                    <div className="space-y-1.5">
                      {quizFeedback.perZone
                        .filter((r) => !r.isCorrect)
                        .map((r) => (
                          <div key={r.zone} className="text-xs text-slate-200 leading-relaxed">
                            <span className="font-semibold text-rose-200">
                              {r.tag} (Z{r.zone}):
                            </span>{' '}
                            {r.target.tip}
                          </div>
                        ))}
                      {quizFeedback.isCorrect && (
                        <p className="text-xs text-slate-200 leading-relaxed">
                          {rotationMeta.summary}
                        </p>
                      )}
                    </div>
                  ) : (
                    <>
                      {quizFeedback.overlapFaults.length > 0 && (
                        <ul className="list-disc pl-5 text-xs space-y-1 text-rose-200">
                          {quizFeedback.overlapFaults.map((f, i) => (
                            <li key={i}>{f}</li>
                          ))}
                        </ul>
                      )}
                      {quizFeedback.overlapWarnings?.length > 0 && (
                        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200 space-y-0.5">
                          <div className="font-semibold">Close to overlap (counted as correct in All Hidden):</div>
                          <ul className="list-disc pl-4 space-y-0.5">
                            {quizFeedback.overlapWarnings.map((w, i) => (
                              <li key={i}>{w}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      <p className="text-xs text-slate-200 leading-relaxed">{quizFeedback.target.tip}</p>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => handleStartNewQuestion()}
                    className="mt-2 w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-2.5 text-xs transition cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Next Question
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!isArrangeQuiz && !placedPoint}
                    onClick={handleSubmitPlacement}
                    className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-bold py-2.5 text-xs transition cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {isArrangeQuiz ? 'Check Formation' : 'Check My Spot'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (isArrangeQuiz) {
                        setArrangeCoords({ ...STANDARD_ROTATION_SPOTS });
                        setDragBlockMsg('');
                      } else {
                        setPlacedPoint(null);
                      }
                    }}
                    disabled={!isArrangeQuiz && !placedPoint}
                    className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-xs font-semibold text-slate-300 hover:text-white disabled:opacity-40 cursor-pointer"
                    title={isArrangeQuiz ? 'Reset spots' : 'Clear pin'}
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Quiz Settings (Style, Position, Phases) */}
              <div className="pt-3 border-t border-slate-800/80 space-y-3.5">
                {/* Quiz Style Picker */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Quiz Style
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { id: 'standard', label: 'Standard', sub: '1 missing' },
                      { id: 'hidden', label: 'All Hidden', sub: 'Solo recall' },
                      { id: 'arrange', label: 'Arrange All 6', sub: 'Serve Receive' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setQuizStyle(opt.id);
                          handleStartNewQuestion(quizFocusRoles, quizPhases, opt.id);
                        }}
                        className={`rounded-xl border px-1.5 sm:px-2 py-2 sm:py-1.5 text-center transition cursor-pointer ${
                          quizStyle === opt.id
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-100'
                            : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white hover:border-slate-700'
                        }`}
                      >
                        <div className="text-[11px] sm:text-xs font-bold leading-tight">{opt.label}</div>
                        <div className="text-[10px] opacity-75">{opt.sub}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Filter by Position & Game Phases (for Standard & All Hidden) */}
                {!isArrangeQuiz && (
                  <>
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          Practice Positions{' '}
                          <span className="text-slate-500 normal-case font-normal">
                            ({quizFocusRoles.length === 0 ? 'All' : `${quizFocusRoles.length} selected`})
                          </span>
                        </label>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setQuizFocusRoles([]);
                          }}
                          className={`rounded-lg px-2.5 py-1.5 sm:py-1 text-xs font-semibold border cursor-pointer ${
                            quizFocusRoles.length === 0
                              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                              : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                          }`}
                        >
                          All
                        </button>
                        {SELECTABLE_ROLES.map((r) => {
                          const active = quizFocusRoles.includes(r.id);
                          return (
                            <button
                              key={r.id}
                              type="button"
                              onClick={() => handleToggleQuizRole(r.id)}
                              className={`rounded-lg px-2.5 py-1.5 sm:py-1 text-xs font-semibold border cursor-pointer ${
                                active
                                  ? r.bg
                                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                              }`}
                            >
                              {r.short}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Filter by Game Phases */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          Game Phases ({quizPhases.length}/{QUIZ_PHASES.length})
                        </label>
                        <div className="flex items-center gap-2 text-[11px]">
                          <button
                            type="button"
                            onClick={() => {
                              const allIds = QUIZ_PHASES.map((p) => p.id);
                              setQuizPhases(allIds);
                            }}
                            disabled={quizPhases.length === QUIZ_PHASES.length}
                            className="text-cyan-300 hover:text-cyan-200 disabled:opacity-40 disabled:cursor-not-allowed font-semibold cursor-pointer"
                          >
                            Select All
                          </button>
                          <span className="text-slate-600">·</span>
                          <button
                            type="button"
                            onClick={() => {
                              const next = ['serveReceive'];
                              setQuizPhases(next);
                              if (quizQuestion.phaseId !== 'serveReceive') {
                                handleStartNewQuestion(quizFocusRoles, next);
                              }
                            }}
                            disabled={quizPhases.length === 1 && quizPhases[0] === 'serveReceive'}
                            className="text-slate-400 hover:text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed font-semibold cursor-pointer"
                          >
                            Serve Receive Only
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        {QUIZ_PHASE_GROUPS.map((groupName) => (
                          <div key={groupName} className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 w-12 shrink-0">
                              {groupName}
                            </span>
                            {QUIZ_PHASES.filter((p) => p.group === groupName).map((p) => {
                              const active = quizPhases.includes(p.id);
                              return (
                                <button
                                  key={p.id}
                                  type="button"
                                  onClick={() => handleToggleQuizPhase(p.id)}
                                  className={`rounded-lg px-2 py-1.5 sm:py-1 text-[11px] font-semibold border transition cursor-pointer ${
                                    active
                                      ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-100'
                                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white hover:border-slate-700'
                                  }`}
                                >
                                  {p.label}
                                </button>
                              );
                            })}
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </div>

              <div className="flex items-start gap-2 text-[11px] text-slate-400 pt-1">
                <HelpCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-slate-500" />
                <span>
                  In Serve Receive and Pre-Serve, your spot is checked for both accuracy and legal overlap against adjacent teammates.
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
