// Writes every page. Run: node lander/make.mjs
import fs from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';
import { outline, GAP } from './mark.js';
import { build } from './codegen.js';
import { compile, attack } from './engine.js';
import { examples } from './examples.js';
const here = path.dirname(fileURLToPath(import.meta.url));
const at = ([x, y]) => [(32 + x * 12.6).toFixed(1), (32 - y * 12.6).toFixed(1)];
const clot = 'M' + outline(0.115).filter((_, i, a) => i % 3 === 0 || i === a.length - 1).map(p => at(p).join(' ')).join('L');
// The X and GitHub marks, drawn as shapes so they stay sharp at any size.
const glyph = d => `<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="${d}"/></svg>`;
const X = glyph('M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z');
const GITHUB = glyph('M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12');
const xLink = label => `<a class="x" href="https://x.com/BludClient" target="_blank" rel="noopener">${X}${label}</a>`;
const social = `<div class="social"><a href="https://x.com/BludClient" target="_blank" rel="noopener" aria-label="Blud on X" title="X">${X}</a><a href="https://github.com/BludClient/blud" target="_blank" rel="noopener" aria-label="Blud on GitHub" title="GitHub">${GITHUB}</a></div>`;
// The same outline as two arms that start at the lowest point, so the page can run blood up both sides.
const ringPoints = outline(0.115).map(([x, y]) => [x, -y]), ringLow = ringPoints.reduce((m, p, i) => p[1] > ringPoints[m][1] ? i : m, 0), ringArms = [ringPoints.slice(0, ringLow + 1).reverse(), ringPoints.slice(ringLow)].map(a => 'M' + a.map(p => p.map(v => v.toFixed(3)).join(' ')).join('L'));
const bead = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#e0192f"/>`;
const drop = (x, y, s) => `<path transform="translate(${x} ${y}) scale(${s})" d="M0-10C2.500-5.500 6.500-2 6.500 3A6.500 6.500 0 0 1-6.500 3C-6.500-2-2.500-5.500 0-10Z" fill="#e0192f"/>`;
const bar = (d, w = 7) => `<path d="${d}" fill="none" stroke="#f5ebe8" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const marks = {
  Clot: bar(clot) + bead(...at(GAP), 4),
  Hemo: bar('M15 8V56M15 40C15 30 22 25 31 25S49 30 49 41V56', 8) + drop(32, 47, 1),
  Ichor: bar('M32 30V56M21 56H43', 8) + drop(32, 13, 1.15),
  Rhesus: bar('M32 6C38 16 53 26 53 40A21 19 0 0 1 11 40C11 26 26 16 32 6Z', 6) + '<path d="M32 30V50M22 40H42" stroke="#e0192f" stroke-width="6.500" stroke-linecap="round"/>',
  Vein: bar('M9 10C12 26 22 28 29 40M55 10C52 26 42 28 35 40', 8) + drop(32, 51, 1.05)
};
const svg = (n, s) => `<svg viewBox="0 0 64 64" width="${s}" height="${s}" aria-hidden="true">${marks[n]}</svg>`;
const SITE = 'https://blud.dev/', attr = s => s.replaceAll('"', '&quot;');
const head = (title, search, desc, at = '') => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${desc}">
<link rel="canonical" href="${SITE}${at}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Blud">
<meta property="og:url" content="${SITE}${at}">
<meta property="og:title" content="${attr(title)}">
<meta property="og:description" content="${attr(desc)}">
<meta property="og:image" content="${SITE}embed.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Find the leak before they do. Blud, attack testing for Solana programs.">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:site" content="@BludClient">
<meta name="theme-color" content="#080304">${at === 'admin' ? '\n<meta name="robots" content="noindex">' : ''}
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='-10 -13 20 24'%3E%3Cpath d='M0-10C2.500-5.500 6.500-2 6.500 3A6.500 6.500 0 0 1-6.500 3C-6.500-2-2.500-5.500 0-10Z' fill='%23e0192f'/%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Familjen+Grotesk:wght@400;500;600;700&family=Spline+Sans+Mono:wght@400;500&display=swap">
<link rel="stylesheet" href="style.css">
</head>`;
// Real output from the compiler, so the figures on the page can't go stale.
const num = n => n.toLocaleString('en'), esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const table = examples.filter(x => x.id !== 'own').map(x => { const b = build(x.source), A = attack(compile(x.source), 1), r = A.run(4000); return { ...x, instructions: b.instructions, bytes: b.elf.length, space: b.space, steps: r.found?.acts.length }; });
const vault = build(examples[0].source), excerpt = { source: examples[0].source.split('\n').slice(18, 20).map(l => l.trim()).join('\n'), rows: vault.rows.filter(r => r.line === 19 || r.line === 20).map(r => ({ ...r, hex: [...vault.text.subarray(r.i * 8, r.i * 8 + 8)].map(x => x.toString(16).padStart(2, '0')).join(' ') })) };
const sec = (h, html, id = '') => `  <section data-ch style="--h:${h}"${id && ` id="${id}"`}><div class="pin"><div class="copy">${html}</div></div></section>`;

fs.writeFileSync(path.join(here, 'index.html'), `${head('Blud: attack testing for Solana programs', 'A dark, scroll-driven landing page with flat 2D artwork for Blud, a browser tool that attacks Solana programs written in Blood. Scrolling lets three drops escape from a flat drop-shaped logo and pulls them back. Also known as scrollytelling or a product lander.', 'Blud attacks your Solana program and shows you the shortest way to break it.')}
<body>
<a class="skip" href="#story">Skip to content</a>
<svg id="ring" viewBox="-3 -3 6 6" width="600" height="600" aria-hidden="true"><g fill="none" stroke-width=".5" stroke-linecap="round" stroke-linejoin="round">${['#e0192f', '#f5ebe8'].map(c => ringArms.map(d => `<path d="${d}" stroke="${c}"/>`).join('')).join('')}</g></svg>
<canvas id="stage" aria-hidden="true"></canvas>
<header>
  <a class="logo" href="#top" aria-label="Blud, back to top">${svg('Clot', 38)}Blud</a>
  <nav class="top" aria-label="Pages"><a href="play.html">Compiler</a><a href="network.html">Network</a><a href="explore.html">Explore</a><a href="docs.html">Docs</a></nav>
  ${social}
</header>
<main id="story">
${sec(140, `
    <h1>Find the leak before they do</h1>
    <p>Write a Solana program in Blood, compile it in your browser and let Blud attack it. If a rule breaks, you see the shortest way it happened.</p>
    <p><a class="btn" href="play.html">Open the compiler</a></p>
    <div id="ca" class="none"><span>CA</span><code>Loading</code><button hidden aria-label="Copy the contract address">Copy</button><i class="sr" role="status"></i></div>`, 'top')}
${sec(150, `
    <h2>Say what must never happen</h2>
    <p>You write one rule beside your program. Every transaction has to respect it, in any order.</p>
    <pre><code>if before.locked {
    assert after.balance >= before.balance
}</code></pre>`)}
${sec(160, `
    <h2>Then put it under pressure</h2>
    <p>Blud makes up deposits, locks and withdrawals and tries them in random order, over and over.</p>`, 'attack')}
${sec(170, `
    <h2>It finds the opening</h2>
    <p>This program pays out without checking the lock. One missing check, and the money runs out through it.</p>`)}
${sec(260, `
    <h2>Three steps, nothing extra</h2>
    <p>Every step that didn’t matter is dropped. What’s left is the shortest attack, ready to replay.</p>
    <ol id="steps">
      <li><code>deposit(1)</code><span>balance 1</span></li>
      <li><code>lock()</code><span>balance 1</span></li>
      <li><code>withdraw(1)</code><span>balance 0</span></li>
    </ol>`)}
${sec(150, `
    <h2>Close it with one line</h2>
    <pre><code>if v.locked { fail .Locked }</code></pre>
    <p>Run the same attack again. This time nothing gets out.</p>
    <p><a class="btn" href="play.html">Try it yourself</a></p>`)}
</main>
<section class="after">
  <div class="cols"><div>
    <h2>Every line, down to the instruction</h2>
    <p>Blud compiles to sBPF, the bytecode Solana runs. These ${num(excerpt.rows.length)} instructions are what lines 19 and 20 of the vault become. In the compiler, click any line to see its own.</p>
    <pre><code>${esc(excerpt.source)}</code></pre>
  </div><pre class="dump" tabindex="0" aria-label="Bytecode for lines 19 and 20"><code>${excerpt.rows.map(r => `<i>${String(r.i).padStart(4, '0')}</i>  <u>${r.hex}</u>  ${esc(r.text)}`).join('\n')}</code></pre></div>
  <div class="scroll"><table><caption>Example programs, measured from the current compiler</caption><thead><tr><th>Program</th><th>What it does</th><th>Shortest attack</th><th>Instructions</th><th>File</th><th>State</th></tr></thead><tbody>${table.map(x => `<tr><td><a href="play.html#${x.id}">${esc(x.name)}</a></td><td>${esc(x.blurb)}</td><td>${x.steps ? `${x.steps} ${x.steps === 1 ? 'step' : 'steps'}` : 'none found'}</td><td>${num(x.instructions)}</td><td>${num(x.bytes)} B</td><td>${num(x.space)} B</td></tr>`).join('')}</tbody></table></div>
  <div class="cols even"><div><h3>From a terminal</h3><p>No dependencies, just Node 22 or later. It exits with 1 when a rule breaks, so it fits in automated checks.</p><pre class="dump"><code>node lander/blud.mjs attack vault.blood --seconds 30
node lander/blud.mjs build vault.blood --out build
node lander/blud.mjs verify vault.blood --program ADDRESS</code></pre><p><a href="docs.html#commands">Command line guide</a></p></div>
  <div><h3>From your AI agent</h3><p>An MCP server with ten tools: compile, attack, verify, read the network. It never signs anything or holds a key.</p><pre class="dump"><code>claude mcp add --transport http blud \\
  https://blud.dev/mcp</code></pre><p><a href="docs.html#agents">Set up an agent</a></p></div></div>
</section>
<footer>
  <p>Blud is an independent project. It isn’t made or endorsed by Anomaly or the Solana Foundation. Passing its tests doesn’t mean a program is safe.</p>
  <a href="https://blood-lang.org">About the Blood language</a>
  ${xLink('@BludClient')}
</footer>
<script type="module" src="scene.js"></script>
<script type="module" src="ca.js"></script>
</body>
</html>
`);

const nav = on => `<header>
  <a class="logo" href="index.html" aria-label="Blud, home">${svg('Clot', 34)}Blud</a>
  <nav class="top" aria-label="Pages">${[['play', 'Compiler'], ['network', 'Network'], ['explore', 'Explore'], ['docs', 'Docs']].map(([f, n]) => `<a href="${f}.html"${f === on ? ' aria-current="page"' : ''}>${n}</a>`).join('')}</nav>
  ${social}
</header>`;
const page = (file, title, search, desc, main, foot = '') => fs.writeFileSync(path.join(here, file + '.html'), `${head(title, search, desc, file).replace('href="style.css"', 'href="play.css"')}
<body class="${file}">
${nav(file)}
${main}
<footer><p>${foot || 'Blud is an independent project. It isn’t made or endorsed by Anomaly or the Solana Foundation.'}</p></footer>
<script type="module" src="${file}.js"></script>
</body>
</html>
`);
page('play', 'Blud compiler', 'A dark code playground that compiles a small Blood program to Solana bytecode in the browser and attacks it. A person edits the program, sees the shortest list of transactions that breaks its rule, then reads the assembly, downloads the program, verifies or deploys it on devnet and copies a TypeScript client. Also known as an online IDE, compiler explorer or fuzzer.', 'Compile a Blood program for Solana, attack it, verify it and deploy it to devnet.', `<main>
  <section class="code" aria-label="Program">
    <div class="bar"><code id="fname"></code><label class="pick"><span class="sr">Program</span><select id="programs"></select></label><p id="blurb"></p><button id="reset" hidden>Undo my changes</button><label class="file">Open a file<input id="file" type="file" accept=".blood,.txt"></label></div>
    <div class="editor"><div><pre id="paint" aria-hidden="true"></pre><textarea id="source" aria-label="Program source. Press Escape, then Tab, to leave the editor" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" wrap="off"></textarea></div></div>
    <div class="foot"><p id="problem" role="status"></p><p id="built"></p><p id="caret"></p><button id="go" class="btn">Attack</button></div>
  </section>
  <section class="side" aria-label="Output">
    <div class="tabs" id="tabs">${[['attack', 'Attack'], ['program', 'Program'], ['client', 'Client'], ['verify', 'Verify'], ['deploy', 'Deploy']].map(([k, n]) => `<button data-tab="${k}" aria-pressed="${k === 'attack'}">${n}</button>`).join('')}</div>
    <div class="result" id="result" data-state="idle">
      <div class="blood" aria-hidden="true"><svg viewBox="0 0 600 70" preserveAspectRatio="none"><path d="M0 0H600V12C585 12 582 46 568 46S552 10 530 10 505 66 488 66 470 14 440 14 418 38 402 38 386 8 350 8 322 58 304 58 288 12 250 12 230 32 214 32 196 8 160 8 134 68 116 68 98 12 70 12 48 40 34 40 18 12 0 12Z"/></svg></div>
      <div class="inner" id="out" aria-live="polite"></div>
    </div>
    <div class="panel" id="panel" hidden></div>
  </section>
</main>`, 'Blud has its own compiler for part of Blood. It’s tested against the official one, but nobody has audited it. A clean attack is not a proof. Your code stays in this browser unless you deploy it.');
page('network', 'Blud network', 'A dark live dashboard of Solana mainnet: transactions per second by minute, epoch progress, validators and stake, recent blocks, node versions, a searchable list of nodes and the programs using the most compute. A person changes the time window, filters by client and opens a node for details. Also known as a blockchain explorer or validator dashboard.', 'Live figures from Solana mainnet.', `<main>
  <div class="title"><h1>Solana mainnet</h1><p id="live" role="status">Loading</p><button id="pause">Pause</button></div>
  <dl class="strip">${[['Slot', 'slot'], ['Block height', 'height'], ['Transactions per second', 'tps'], ['Transactions per block', 'perblock'], ['Slot time', 'slottime'], ['Nodes in gossip', 'gossip']].map(([n, i]) => `<div><dt>${n}</dt><dd id="${i}">–</dd></div>`).join('')}</dl>
  <div class="board"><figure><div class="opts"><div id="metric"><button data-v="tps" aria-pressed="true">Per second</button><button data-v="block" aria-pressed="false">Per block</button><button data-v="time" aria-pressed="false">Slot time</button></div><div id="span"><button data-v="30" aria-pressed="false">30 min</button><button data-v="60" aria-pressed="true">60 min</button><button data-v="120" aria-pressed="false">2 hours</button></div></div><div id="chart" tabindex="0" role="img" aria-label="Chart by minute. Use the arrow keys to read each minute"></div><p id="read" role="status"></p></figure><section class="side2"><h2>Epoch</h2><div id="epoch"></div></section></div>
  <section><h2>Recent blocks</h2><p class="lead">A sample, one every few seconds. Fees are what the leader earned, in SOL.</p><div class="scroll"><table><thead><tr><th>Slot</th><th>Height</th><th>Blockhash</th><th>Transactions</th><th>Leader</th><th>Fees</th><th>Age</th></tr></thead><tbody id="blocks"></tbody></table></div></section>
  <section><h2>Program activity</h2><p class="lead">What the programs in the last four whole blocks did. Updates every minute.</p>
    <dl class="strip four">${[['Blocks read', 'ablocks'], ['Transactions', 'atx'], ['Compute units', 'aunits'], ['Fees paid', 'afees']].map(([n, i]) => `<div><dt>${n}</dt><dd id="${i}">–</dd></div>`).join('')}</dl>
    <div class="opts sorts"><span>Sort by</span><div id="sort" role="group" aria-label="Sort programs by">${[['units', 'Compute'], ['calls', 'Calls'], ['transactions', 'Transactions'], ['failed', 'Failed']].map(([v, n], i) => `<button data-v="${v}" aria-pressed="${!i}">${n}</button>`).join('')}</div></div>
    <div class="scroll"><table><thead><tr><th>Program</th><th>Calls</th><th>Transactions</th><th>Failed</th><th>Compute units</th><th>Share of compute</th></tr></thead><tbody id="activity"></tbody></table></div><p class="lead" id="acount" role="status">Reading four whole blocks. This takes a few seconds.</p></section>
  <section class="two"><div><h2>Clients</h2><p class="lead">Choose one to filter the nodes below.</p><div class="bars" id="clients"></div></div><div><h2>Versions</h2><p class="lead">The ten most common.</p><div class="bars" id="versions"></div></div></section>
  <section><h2>Nodes</h2><div class="find"><label for="q" class="sr">Search nodes</label><input id="q" type="search" placeholder="Address, client or version" autocomplete="off" spellcheck="false"><button id="clear" hidden>Clear filters</button><p id="count" role="status"></p></div><div class="scroll"><table><thead><tr><th>Node</th><th>Stake</th><th>Status</th><th>Client</th><th>Version</th></tr></thead><tbody id="nodes"></tbody></table></div><button id="more" hidden>Show 50 more</button></section>
  <dialog id="detail" aria-labelledby="dname"></dialog>
</main>`, 'Figures come from a public Solana server and show that one server’s view. Blud doesn’t run a validator.');
page('explore', 'Blud explore', 'A dark directory of projects that use the Blood language on Solana, such as frameworks, libraries and clients. A person searches the list, opens a project or suggests one through a form. Also known as an ecosystem page or project index.', 'Projects that use Blood on Solana.', `<main class="read">
  <h1>Blood on Solana</h1><p class="lead">Being listed isn’t an endorsement or a security review.</p>
  <div class="find"><label for="q" class="sr">Search projects</label><input id="q" type="search" placeholder="Search projects" autocomplete="off"><p id="count" role="status"></p></div>
  <ul id="list"></ul>
  <div id="live" hidden></div>
  <h2 id="submit">Suggest a project</h2><p class="lead">We read every suggestion before it’s listed.</p>
  <form id="form"><label for="name">Name</label><input id="name" maxlength="80" required autocomplete="off"><label for="url">Website or repository</label><input id="url" type="url" maxlength="300" placeholder="https://" pattern="https://.+" required autocomplete="off"><label for="about">What it does</label><textarea id="about" maxlength="400" rows="3" required></textarea><button class="btn">Send suggestion</button><p id="sent" role="status"></p></form>
</main>`);
page('admin', 'Blud admin', '', 'For the owner of this site.', `<main class="read admin"><h1>Admin</h1>
  <div id="out"><p>Log in with the owner’s Jupiter wallet to change the contract address on the home page.</p><button class="btn" id="login">Log in with Jupiter</button></div>
  <div id="in" hidden><p class="sub">Logged in as <code id="who"></code> <button id="leave">Log out</button></p><h2>Contract address</h2><p>On the site now: <code id="live"></code></p>
    <form id="edit"><label for="value">New address</label><input id="value" autocomplete="off" autocapitalize="off" spellcheck="false" required><div class="acts"><button class="btn">Save</button><button type="button" id="down" hidden>Take it down</button></div></form><p class="fine">Jupiter asks you to sign a message for each change. It costs nothing and moves no money.</p></div>
  <p id="said" role="status"></p></main>`);
page('docs', 'Blud docs', 'The guide to Blud, a browser compiler and attack tool for Solana programs written in Blood. Covers writing a program, signers, supported language features, accounts, verifying, deploying to devnet, the command line and connecting an AI agent. Also known as documentation or a manual.', 'How to write, attack, verify and deploy a program with Blud.', `<main class="read docs"><nav id="toc" aria-label="On this page"></nav><article id="body"><h1>Docs</h1></article></main>`);

const why = {
  Clot: 'What stops the bleeding. The drop is also a C, and the red bead closes its opening.',
  Hemo: 'From the Greek word for blood. Soft and friendly, with a drop held under the h.',
  Ichor: 'The blood of the Greek gods. A lowercase i with a drop for its dot.',
  Rhesus: 'The plus or minus in a blood type, like a test that passes or fails.',
  Vein: 'Two paths meet and one drop comes out: many attempts, one result.'
};
const names = Object.keys(why);
fs.writeFileSync(path.join(here, 'names.html'), `${head('Name and logo options', 'A dark page comparing five name and logo ideas for a tool that tests Solana programs written in Blood: Clot, Hemo, Ichor, Rhesus and Vein. Each has a polished metal mark with a red drop and a one-line reason. Also known as a logo sheet or brand options.', 'Five names and metal logos to choose from.')}
<body class="names">
<main>
  <section class="lead"><div class="big">${svg('Clot', 420)}</div><div><h1>Clot</h1><p>${why.Clot}</p></div></section>
  <section class="rest">${names.slice(1).map(n => `<article>${svg(n, 150)}<h2>${n}</h2><p>${why[n]}</p></article>`).join('')}</section>
  <section class="small"><h2>At small sizes</h2><div>${names.map(n => `<span>${svg(n, 32)}${n}</span>`).join('')}</div></section>
</main>
<script type="module">import { smooth } from './smooth.js'; smooth();</script>
</body>
</html>
`);
