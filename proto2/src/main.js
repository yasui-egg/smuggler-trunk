// 起動。シードは URL の ?seed= で指定できる（なければランダム）。
import { newGame } from './game.js';
import { CONFIG } from './config.js';
import { mount } from './ui.js';

// ?deepen=forecast,stakes（all ですべて）で、深める〔仮〕の仕組みを切り替える
const dp = new URLSearchParams(location.search).get('deepen');
if (dp) for (const k of Object.keys(CONFIG.deepen)) CONFIG.deepen[k] = dp === 'all' || dp.split(',').includes(k);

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
