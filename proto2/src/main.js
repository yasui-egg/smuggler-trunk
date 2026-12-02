// 起動。シードは URL の ?seed= で指定できる（なければランダム）。
import { newGame } from './game.js';
import { mount } from './ui.js';

function start(seed) {
  const url = new URL(location.href);
  url.searchParams.set('seed', seed);
  history.replaceState(null, '', url);
  const state = newGame(seed);
  window.__game = state; // 確かめる用
  mount(state, start);
}

const params = new URLSearchParams(location.search);
start(params.get('seed') || Math.random().toString(36).slice(2, 8));
