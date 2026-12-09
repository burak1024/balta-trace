// Robot link: keeps an NT4 connection to 10.TE.AM.2, auto-reconnects, and feeds the pose + gamepads into the store.
import { decodeMulti } from '../../node_modules/@msgpack/msgpack/dist.esm/index.mjs';
import { store } from './app.js';
import { onTopicChange } from './settings.js';
import { teamToAddress } from '../core/address.js';
import { NT4Client, PoseWatcher } from '../core/nt4.js';

let client = null, watcher = null, retry = null;

function start() {
  stop();
  const host = (store.settings.address || '').trim() || teamToAddress(store.settings.team);
  const url = `ws://${host}:5810/nt/balta-trace`;
  client = new NT4Client(url, { WebSocketImpl: WebSocket, decodeMulti });
  client.onStatus((s) => {
    store.conn = s;
    if (s === 'disconnected' && !client.closed) { clearTimeout(retry); retry = setTimeout(() => client && client.connect(), 1000); }
  });
  watcher = new PoseWatcher(client, store.settings.poseTopic);
  client.connect();
}

function stop() {
  clearTimeout(retry);
  if (client) client.close();
  client = null; watcher = null;
  store.conn = 'disconnected'; store.poseStatus = 'stale';
}

export function readGamepads() {
  const pads = [...(navigator.getGamepads ? navigator.getGamepads() : [])].filter(Boolean);
  store.padConnected = pads.length > 0;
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
