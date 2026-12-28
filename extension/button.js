'use strict';
// Adds one button to public GitHub repos. It opens Scudo with the link filled in, and nothing is sent
// until you click it. No permissions, no tracking, and no button on private repos.
const SCUDO = 'https://scudo-canmh.sprites.app'; // your own copy? Put its address here

const meta = (n) => document.querySelector(`meta[name="octolytics-dimension-repository_${n}"]`)?.content;
function repoLink() {
  const name = meta('nwo');
  const here = location.pathname.split('/').filter(Boolean);
  if (!name || meta('public') !== 'true' || here.slice(0, 2).join('/').toLowerCase() !== name.toLowerCase()) return null;
  return `https://github.com/${here[2] === 'tree' ? here.slice(0, 4).join('/') : name}`; // keep the branch, if one is open
}

const host = document.createElement('div');
const root = host.attachShadow({ mode: 'closed' }); // GitHub's styles and ours stay apart
const style = new CSSStyleSheet();
style.replaceSync(`a { position: fixed; right: 20px; bottom: 20px; z-index: 99; display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 0 18px 0 8px; border-radius: 8px; background: #1a181d; color: #fff6f1; font: 500 15px/1 system-ui, sans-serif; text-decoration: none; box-shadow: 0 0 0 1px #3a363e; }
a:hover { color: #ffb3e7; } a:focus-visible { outline: 3px solid #f1fd55; outline-offset: 3px; } svg { width: 30px; height: 30px; border-radius: 5px; }`);
root.adoptedStyleSheets = [style];
const a = document.createElement('a'); a.target = '_blank'; a.rel = 'noreferrer';
a.innerHTML = '<svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#fe4b20"/><path d="M7 7c6 0 7-1.500 9-2.500C18 5.500 19 7 25 7v9.500c0 5.500-4 9-9 11-5-2-9-5.500-9-11z" fill="#1a181d"/><path d="M16 10.500a3.300 3.300 0 0 0-1.700 6.100L13.500 22h5l-.8-5.400A3.300 3.300 0 0 0 16 10.500z" fill="#ffb3e7"/></svg>'; a.append('Check with Scudo'); root.append(a);

let was;
function update() {
  const link = repoLink();
  if (link === was && host.isConnected === !!link) return;
  was = link;
  if (!link) return host.remove();
  a.href = `${SCUDO}/?repo=${encodeURIComponent(link)}`;
  document.body.append(host);
}
update();
// GitHub swaps pages without loading a new one, so look again after each swap.
for (const e of ['turbo:load', 'turbo:render', 'pjax:end', 'popstate']) addEventListener(e, () => setTimeout(update, 0), true);
setInterval(update, 1000);
