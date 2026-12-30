import { readFileSync } from 'node:fs';
import { loadModel } from '../engine/neuralfoil.js';
export const read = (name) => JSON.parse(readFileSync(new URL('../' + name, import.meta.url)));
export const small = loadModel(read('data/net-medium.json')), large = loadModel(read('data/net-large.json'));
export const sections = read('data/sections.json');
export const needs = (P, o = {}) => ({ mission: P, altitude: 100, twist: 1, thick: 9, moment: 0.1, te: 0.6, finish: 'normal', ...o });
