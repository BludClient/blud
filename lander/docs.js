import { docs } from './guide.js';
import { smooth } from './smooth.js';
smooth();
const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]), line = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>'), here = /^http/.test(location.origin) ? location.origin : 'https://blud.dev';
const html = b => b.trim().split(/```\n([\s\S]*?)```/).map((p, i) => i % 2 ? `<div class="snip"><button>Copy</button><pre tabindex="0"><code>${esc(p.trim().replace('SERVER', here))}</code></pre></div>` : p.trim().split(/\n\n+/).filter(Boolean).map(x => x.startsWith('- ') ? `<ul>${x.split('\n').map(l => `<li>${line(l.slice(2))}</li>`).join('')}</ul>` : `<p>${line(x)}</p>`).join('')).join('');
document.getElementById('toc').innerHTML = docs.map(d => `<a href="#${d.id}">${d.title}</a>`).join('');
document.getElementById('body').insertAdjacentHTML('beforeend', docs.map(d => `<section id="${d.id}"><h2>${d.title}</h2>${html(d.body)}</section>`).join(''));
if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
document.getElementById('body').addEventListener('click', async e => { const b = e.target.closest('.snip button'); if (!b) return; try { await navigator.clipboard.writeText(b.nextElementSibling.textContent); b.textContent = 'Copied'; } catch { getSelection().selectAllChildren(b.nextElementSibling); b.textContent = 'Selected'; } setTimeout(() => { b.textContent = 'Copy'; }, 1600); });
