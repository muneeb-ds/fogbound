// Four people play a whole game in real browser windows: npm run dev, then npm run test:browser
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const BASE = process.env.BASE ?? 'http://localhost:8787';
const OUT = process.env.SHOTS ?? '/tmp/shots';
mkdirSync(OUT, { recursive: true });
const run = Math.random().toString(36).slice(2, 7);
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-proxy-server'] });
const problems = [];
const people = {};
const shot = (p, name) => p.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
const overflow = async (p, what) => {
  const w = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (w > 0) problems.push(`${what}: page is ${w}px too wide`);
};

async function open(name, path, phone) {
  const ctx = await browser.newContext({ viewport: phone ? { width: 375, height: 780 } : { width: 1360, height: 860 } });
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && problems.push(`${name}: ${m.text()}`));
  p.on('dialog', (d) => d.accept());
  await p.goto(BASE + path);
  return p;
}
async function signUp(p, name) {
  await p.getByLabel('Username').fill(`${name}_${run}`);
  await p.getByLabel('Display name').fill(name);
  await p.getByLabel('Password').fill('correct horse');
  await p.getByRole('button', { name: 'Create account' }).click();
  await p.getByRole('button', { name: 'I’ve saved it' }).click();
}

const ana = people.Ana = await open('Ana', '/');
await ana.getByRole('button', { name: 'PANCAKE' }).waitFor(); await ana.evaluate(() => document.fonts.ready.then(() => {})); await shot(ana, '01-welcome');
await ana.getByRole('button', { name: 'PANCAKE' }).click();
await ana.getByRole('button', { name: 'MIDNIGHT' }).click();
await ana.getByText('That was the Assassin').waitFor();
await ana.getByRole('link', { name: 'Create account' }).click();
await signUp(ana, 'Ana');
await ana.getByRole('heading', { name: 'Hi, Ana' }).waitFor();
await ana.getByRole('button', { name: 'Start a public party' }).click();
await ana.getByRole('region', { name: 'Blue', exact: true }).waitFor();
const link = ana.url();

// Friends arrive by link, signed out, and land straight in the party after making an account.
for (const [name, phone] of [['Ben'], ['Cy', true], ['Dee']]) {
  const p = people[name] = await open(name, new URL(link).pathname, phone);
  await signUp(p, name);
  await p.getByRole('region', { name: 'Blue', exact: true }).waitFor();
}
const { Ben: ben, Cy: cy, Dee: dee } = people;
const side = (p, t) => p.getByRole('region', { name: t, exact: true });
await side(ana, 'Red').getByRole('button', { name: 'Join Red as Spymaster' }).click();
await side(ben, 'Blue').getByRole('button', { name: 'Join Blue as Spymaster' }).click();
await side(cy, 'Red').getByRole('button', { name: 'Join Red as Operative' }).click();
await side(dee, 'Blue').getByRole('button', { name: 'Join Blue as Operative' }).click();
await ana.getByRole('button', { name: /Word packs/ }).click();
await ana.getByRole('button', { name: /Two-faced/ }).click();
await ana.getByRole('button', { name: 'Done', exact: true }).click();
await ana.getByRole('button', { name: /Timer/ }).click();
await ana.getByRole('button', { name: '3 min', exact: true }).click();
await ana.getByRole('button', { name: 'Start game' }).waitFor();
await shot(ana, '02-lobby'); await shot(cy, '03-lobby-phone'); await overflow(cy, 'lobby');
await ana.getByRole('button', { name: 'Start game' }).click();
await ana.locator('.board .tile').first().waitFor();

const teams = { teal: [ana, cy], tangerine: [ben, dee] };
for (let turn = 0; turn < 30; turn++) {
  if (await ana.locator('.result').count()) break;
  const t = await ana.evaluate(() => document.documentElement.dataset.turn);
  const [keeper, crew] = teams[t];
  if (turn === 0) { await keeper.waitForTimeout(400); await shot(keeper, '04-keeper'); }
  await keeper.getByLabel('Your one-word clue').fill(`Zyx${turn}qq`);
  await keeper.getByRole('button', { name: 'How many words it points to' }).click();
  await keeper.getByRole('button', { name: '3', exact: true }).click();
  await keeper.getByRole('button', { name: 'Give clue' }).click();
  await crew.getByRole('button', { name: 'End turn' }).waitFor();
  for (let n = 0; n < (t === 'teal' ? 3 : 1); n++) {
    const word = await keeper.locator(`.tile.down.${t} .face`).first().innerText();
    await crew.locator('.face', { hasText: new RegExp(`^${word}$`) }).click();
    const uncover = crew.getByRole('button', { name: `Reveal ${word}`, exact: true });
    await uncover.waitFor();
    if (turn < 2 && n === 1) { await crew.waitForTimeout(400); await shot(crew, `05-crew-${t}`); await overflow(crew, 'table'); }
    await uncover.click();
    await crew.locator('.tile.up .face', { hasText: new RegExp(`^${word}$`) }).waitFor();
    if (await crew.locator('.result').count()) break;
  }
  if (await crew.locator('.result').count()) break;
  await crew.getByRole('button', { name: 'End turn' }).click();
  await ana.waitForFunction((was) => document.documentElement.dataset.turn !== was, t);
}
await cy.getByText('Your team wins!').waitFor();
await cy.getByText('+16 overall').waitFor();
await ana.waitForTimeout(400);
await shot(ana, '06-result'); await shot(cy, '07-result-phone'); await overflow(cy, 'result');

// Reload mid-party keeps the seat; then rematch.
await dee.reload(); await dee.locator('.result').waitFor();
await ana.getByRole('button', { name: 'Play again' }).click();
await cy.locator('.result').waitFor({ state: 'detached' });

// Friends and comparison
await ben.goto(`${BASE}/add/ana_${run}`);
await ben.getByRole('button', { name: 'Send friend request' }).click();
await ben.getByText('Request sent').first().waitFor();
await ana.goto(`${BASE}/friends`);
await ana.getByRole('button', { name: 'Accept' }).click();
await ana.getByRole('link', { name: 'Compare' }).click();
await ana.getByText('You’re the better Spymaster by 32 points.').waitFor();
await shot(ana, '08-compare');
await ana.goto(`${BASE}/leaderboard`); await ana.getByRole('button', { name: 'Spymasters' }).click();
await ana.locator('.ranks tbody tr').nth(1).waitFor(); await shot(ana, '09-leaderboard');
await ana.setViewportSize({ width: 375, height: 780 }); await overflow(ana, 'leaderboard'); await shot(ana, '10-leaderboard-phone');
await ana.goto(BASE); await ana.getByText('Your ratings').waitFor(); await overflow(ana, 'home'); await ana.waitForTimeout(300); await shot(ana, '11-home-phone');
await ana.setViewportSize({ width: 1360, height: 860 }); await shot(ana, '12-home');
await ana.goto(`${BASE}/rules`); await shot(ana, '13-rules');

console.log(problems.length ? `Problems:\n${problems.join('\n')}` : 'browser test passed');
await browser.close();
process.exit(problems.length ? 1 : 0);
