// Robot link: keeps an NT4 connection to 10.TE.AM.2, auto-reconnects, and feeds the pose + gamepads into the store.
import { decodeMulti } from '../../node_modules/@msgpack/msgpack/dist.esm/index.mjs';
import { store } from './app.js';
import { onTopicChange } from './settings.js';
import { teamToAddress } from '../core/address.js';
import { NT4Client, PoseWatcher } from '../core/nt4.js';
import { padStyleFromId } from '../core/keys.js';

let client = null, watcher = null, retry = null;

function start() {
  stop();
  const host = (store.settings.address || '').trim() || teamToAddress(store.settings.team);
  const url = `ws://${host}:5810/nt/balta-trace`;
  const c = new NT4Client(url, { WebSocketImpl: WebSocket, decodeMulti });
  client = c;
  c.onStatus((s) => {
    if (client !== c) return; // a replaced client must not touch state or reconnect
    store.conn = s;
    if (s === 'disconnected' && !c.closed) { clearTimeout(retry); retry = setTimeout(() => { if (client === c && !c.closed) c.connect(); }, 1000); }
  });
  watcher = new PoseWatcher(c, store.settings.poseTopic);
  c.connect();
}

function stop() {
  clearTimeout(retry);
  const old = client;
  client = null; watcher = null;
  if (old) old.close();
  store.conn = 'disconnected'; store.poseStatus = 'stale';
}

export function readGamepads() {
  const pads = [...(navigator.getGamepads ? navigator.getGamepads() : [])].filter(Boolean);
  store.padConnected = pads.length > 0;
  if (pads.length) store.padStyle = padStyleFromId(pads[0].id); // PS4/PS5 -> ✕○□△ names
  return pads;
}

export function init() {
  onTopicChange.push(start);
  start();
}
export function onTeamChange() { start(); }

export function tick() {
  if (watcher) {
    store.poseStatus = watcher.status;
    if (watcher.latest) store.pose = watcher.latest;
  }
  readGamepads();
}
