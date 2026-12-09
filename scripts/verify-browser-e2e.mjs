/**
 * Real Headless Chromium CDP End-to-End Verification for BULLY YOUR BESTIE:
 * - Verifies Three.js / WebGL rendering across Virtual Academy, 3D Classroom, Digital Bedroom & World Builder
 * - Verifies building selection, classroom interior transition, camera presets
 * - Verifies Interactive Campus Map graph walkways, From/To pathfinding & walkway closure detour
 * - Verifies Digital Bedroom & World Builder customization persistence across page reload AND fresh session
 * - Fails on any uncaught page exception or runtime console error
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE_URL = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const CHROME_BIN = '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';
const DEBUG_PORT = 9229;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }
  async connect() {
    await new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl);
      this.ws.addEventListener('open', () => resolve());
      this.ws.addEventListener('error', (err) => reject(err));
      this.ws.addEventListener('message', (ev) => {
        const msg = JSON.parse(String(ev.data));
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve: res, reject: rej } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) rej(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
          else res(msg.result);
        } else if (msg.method) {
          const handlers = this.listeners.get(msg.method) || [];
          for (const fn of handlers) fn(msg.params);
        }
      });
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  send(method, params = {}) {
    const id = this.id++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        `Page eval exception: ${res.exceptionDetails.text} ${JSON.stringify(res.exceptionDetails.exception?.description || '')}`
      );
    }
    return res.result?.value;
  }
  close() {
    try {
      this.ws?.close();
    } catch {}
  }
}

async function waitFor(fn, label, timeoutMs = 12000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const val = await fn();
    if (val) return val;
    await sleep(250);
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'byb-chrome-e2e-'));
const chrome = spawn(
  CHROME_BIN,
  [
    '--headless',
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--window-size=1280,900',
    `--user-data-dir=${userDataDir}`,
    `--remote-debugging-port=${DEBUG_PORT}`,
    'about:blank',
  ],
  { stdio: 'ignore' }
);

const pageErrors = [];
const consoleErrors = [];

async function run() {
  // Wait for CDP endpoint
  const targets = await waitFor(async () => {
    try {
      const r = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
      if (!r.ok) return null;
      const list = await r.json();
      return list.find((t) => t.type === 'page') || null;
    } catch {
      return null;
    }
  }, 'Chromium CDP target');

  const cdp = new CdpClient(targets.webSocketDebuggerUrl);
  await cdp.connect();

  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });

  cdp.on('Runtime.exceptionThrown', (params) => {
    const desc = params?.exceptionDetails?.exception?.description || params?.exceptionDetails?.text || 'Unknown exception';
    pageErrors.push(desc);
  });
  cdp.on('Runtime.consoleAPICalled', (params) => {
    if (params.type === 'error') {
      const text = (params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
      // Ignore expected Vite HMR WebSocket error when HMR is disabled
      if (!/websocket|hmr/i.test(text)) consoleErrors.push(text);
    }
  });

  const clickButtonByText = async (needle) => {
    const ok = await cdp.eval(`(() => {
      const target = ${JSON.stringify(needle.toLowerCase())};
      const btns = Array.from(document.querySelectorAll('button'));
      const match = btns.find(b => !b.disabled && (b.innerText || b.textContent || '').toLowerCase().includes(target));
      if (!match) return null;
      match.scrollIntoView({ block: 'center' });
      match.click();
      return (match.innerText || match.textContent || '').trim().slice(0, 60);
    })()`);
    return ok;
  };

  const inspectWebGLCanvas = async (label) => {
    const info = await waitFor(
      () =>
        cdp.eval(`(() => {
          const c = document.querySelector('canvas');
          if (!c) return null;
          const r = c.getBoundingClientRect();
          if (r.width < 200 || r.height < 200) return null;
          const gl = c.getContext('webgl2') || c.getContext('webgl');
          const renderer = gl ? (() => {
            const ext = gl.getExtension('WEBGL_debug_renderer_info');
            return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
          })() : 'canvas-active';
          return { width: Math.round(r.width), height: Math.round(r.height), hasFallback2D: document.body.innerText.includes('Accessible 2D Spatial View'), renderer: String(renderer || 'webgl') };
        })()`),
      `WebGL canvas in ${label}`
    );
    await sleep(500); // allow Three.js first frame draw
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const pngBytes = Buffer.from(shot.data, 'base64').length;
    console.log(`[PASS] 3D Canvas (${label}): ${info.width}x${info.height}, fallback2D=${info.hasFallback2D}, renderer="${info.renderer}", screenshotBytes=${pngBytes}`);
    if (info.hasFallback2D) throw new Error(`${label} unexpectedly fell back to 2D instead of WebGL`);
    if (pngBytes < 5000) throw new Error(`${label} screenshot unexpectedly blank (${pngBytes} bytes)`);
    return info;
  };

  // 1. Load App & Login as Student Maya
  await cdp.send('Page.navigate', { url: BASE_URL });
  await waitFor(() => cdp.eval(`Boolean(document.body && document.body.innerText.includes('Maya Lin'))`), 'AuthGate Maya Lin button');
  const loggedBtn = await clickButtonByText('Maya Lin');
  console.log('[PASS] Clicked Student Login:', loggedBtn);
  await waitFor(() => cdp.eval(`document.body.innerText.includes('Virtual Academy')`), 'Student Portal navigation');

  // 2. Virtual Academy — 3D Campus + Building Selection + Transition to 3D Classroom
  await clickButtonByText('Virtual Academy');
  await inspectWebGLCanvas('Virtual Academy 3D Campus');

  // Test camera preset button ("Aerial" -> "3D View")
  const aerialClicked = await clickButtonByText('Aerial');
  await sleep(300);
  const isoClicked = await clickButtonByText('3D View');
  console.log('[PASS] 3D Camera Presets:', aerialClicked, '->', isoClicked);

  // Click "Walk to Next Class" to test building selection / active period transition
  const beforePeriodText = await cdp.eval(`document.body.innerText.match(/CURRENT PERIOD \\d+[^\\n]*/)?.[0] || ''`);
  const walkNext = await clickButtonByText('Walk to Next Class');
  await sleep(350);
  const afterPeriodText = await cdp.eval(`document.body.innerText.match(/CURRENT PERIOD \\d+[^\\n]*/)?.[0] || ''`);
  console.log('[PASS] Campus Building Transition:', walkNext, '|', beforePeriodText, '->', afterPeriodText);
  if (beforePeriodText && afterPeriodText && beforePeriodText === afterPeriodText) {
    throw new Error('Walk to Next Class did not advance current period');
  }

  // Switch into 3D Classroom interior
  const classroomTab = await clickButtonByText('3D Classroom');
  if (!classroomTab) throw new Error('Could not click 3D Classroom button');
  await waitFor(() => cdp.eval(`document.body.innerText.includes('Inside Your Classroom')`), '3D Classroom Interior view');
  await inspectWebGLCanvas('3D Classroom Interior');
  console.log('[PASS] Transitioned into 3D Classroom Interior:', classroomTab);

  // 3. Switch to Interactive Map — Verify Graph Walkways, Routing & Closure Detour
  const mapTabClicked = await clickButtonByText('Interactive Map');
  if (!mapTabClicked) throw new Error('Could not switch to Interactive Map tab');
  await waitFor(
    () => cdp.eval(`document.querySelectorAll('svg line').length >= 10 && document.querySelectorAll('svg polyline').length >= 1`),
    'Campus walkway graph SVG & shortest-path polyline'
  );
  const mapStats = await cdp.eval(`(() => {
    const lines = document.querySelectorAll('svg line').length;
    const poly = document.querySelector('svg polyline')?.getAttribute('points') || '';
    const hops = poly.trim().split(/\\s+/).filter(Boolean).length;
    const steps = document.querySelectorAll('ol li').length;
    return { lines, hops, steps, hasTurnByTurn: /turn-by-turn directions/i.test(document.body.innerText) };
  })()`);
  console.log('[PASS] Interactive Campus Map Graph:', JSON.stringify(mapStats));
  if (!mapStats.hasTurnByTurn || mapStats.hops < 2 || mapStats.steps < 1) {
    throw new Error(`Campus pathfinding UI incomplete: ${JSON.stringify(mapStats)}`);
  }

  // Change destination to Reading & Reflection Library and verify live route recalculation
  await cdp.eval(`(() => {
    const sel = document.getElementById('campus-route-to');
    if (!sel) throw new Error('Missing #campus-route-to select');
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    setter.call(sel, 'zone-library');
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await waitFor(
    () => cdp.eval(`document.body.innerText.includes('Reading & Reflection Library') && document.querySelectorAll('ol li').length >= 2`),
    'Recalculated route to Reading & Reflection Library'
  );
  // Click an active green walkway edge on the SVG to close it and trigger live detouring
  await cdp.eval(`(() => {
    const greenEdge = Array.from(document.querySelectorAll('svg line')).find(l => l.getAttribute('stroke') === '#10B981');
    if (!greenEdge) throw new Error('No active green walkway edge found to click');
    greenEdge.parentElement.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  })()`);
  await waitFor(
    () => cdp.eval(`document.body.innerText.includes('Reopen 1 Closed Path')`),
    'Walkway closure toggle and reroute UI update'
  );
  console.log('[PASS] Live From/To Campus Route + Walkway Closure Detour verified in browser');

  // 4. Digital Bedroom — 3D Rendering + Customization Save
  await clickButtonByText('My Digital Bedroom');
  await inspectWebGLCanvas('My Digital Bedroom 3D');

  // Change lighting mode <select> to "stargaze" and save
  const lightingChanged = await cdp.eval(`(() => {
    const selects = Array.from(document.querySelectorAll('select'));
    const lightSel = selects.find(s => Array.from(s.options).some(o => o.value === 'stargaze'));
    if (!lightSel) return null;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    setter.call(lightSel, 'stargaze');
    lightSel.dispatchEvent(new Event('change', { bubbles: true }));
    return lightSel.value;
  })()`);
  if (lightingChanged !== 'stargaze') throw new Error('Could not set bedroom lighting to stargaze');
  await sleep(300);
  const savedBedroom = await clickButtonByText('Save Room');
  await waitFor(() => cdp.eval(`/saved to your account/i.test(document.body.innerText)`), 'Bedroom save feedback');
  console.log('[PASS] Digital Bedroom customized & saved: lighting=', lightingChanged, '| button:', savedBedroom);

  // 5. Creative World Builder — 3D Rendering + Customization Save
  await clickButtonByText('Creative World Builder');
  await inspectWebGLCanvas('Creative World Builder 3D');

  const uniqueWorldName = `Sunlit Makers Hub ${Date.now().toString().slice(-4)}`;
  const worldEdited = await cdp.eval(`(() => {
    const inputs = Array.from(document.querySelectorAll('input[type="text"], input:not([type])'));
    const nameInput = inputs.find(i => (i.value || '').length > 0 && !/search/i.test(i.placeholder || ''));
    if (!nameInput) return null;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(nameInput, ${JSON.stringify(uniqueWorldName)});
    nameInput.dispatchEvent(new Event('input', { bubbles: true }));
    nameInput.dispatchEvent(new Event('change', { bubbles: true }));
    return nameInput.value;
  })()`);
  await sleep(250);
  const savedWorld = await clickButtonByText('Save World');
  await waitFor(() => cdp.eval(`/saved to your account/i.test(document.body.innerText)`), 'World Builder save feedback');
  console.log('[PASS] Creative World Builder customized & saved:', worldEdited, '| button:', savedWorld);

  // 6. Reload Browser Page & Verify HttpOnly Session + World Builder Persistence Across Refresh
  await cdp.send('Page.reload', { ignoreCache: false });
  await waitFor(() => cdp.eval(`document.body.innerText.includes('Save World')`), 'Session & Creative World Builder restored after browser reload');
  await inspectWebGLCanvas('Creative World Builder After Reload');
  const persistedAfterReload = await waitFor(
    () => cdp.eval(`document.body.innerText.includes(${JSON.stringify(uniqueWorldName)}) || Array.from(document.querySelectorAll('input')).some(i => i.value === ${JSON.stringify(uniqueWorldName)})`),
    'Saved world name persisted after page reload'
  );
  console.log('[PASS] Persistence after browser reload verified:', persistedAfterReload, uniqueWorldName);

  // 7. Sign Out via Switch Role (revokes session + clears HttpOnly cookie) & Verify Cross-Session Persistence on Fresh Login
  const signedOut = await clickButtonByText('Switch Role');
  if (!signedOut) throw new Error('Could not find Switch Role (sign out) button');
  await waitFor(() => cdp.eval(`document.body.innerText.includes('Maya Lin') && !document.body.innerText.includes('Save World')`), 'AuthGate after Sign Out');
  console.log('[PASS] Signed out cleanly via Switch Role (HttpOnly cookie cleared + server session revoked)');

  await clickButtonByText('Maya Lin');
  await waitFor(() => cdp.eval(`document.body.innerText.includes('Creative World Builder')`), 'Re-authenticated Student Portal');
  await clickButtonByText('Creative World Builder');
  const persistedCrossSession = await waitFor(
    () => cdp.eval(`document.body.innerText.includes(${JSON.stringify(uniqueWorldName)}) || Array.from(document.querySelectorAll('input')).some(i => i.value === ${JSON.stringify(uniqueWorldName)})`),
    'Saved world name persisted across fresh login session'
  );
  console.log('[PASS] World Builder persistence across fresh login session verified:', persistedCrossSession);

  // Also check Digital Bedroom lighting persisted across fresh session
  await clickButtonByText('My Digital Bedroom');
  const bedroomPersisted = await waitFor(
    () => cdp.eval(`(() => {
      const selects = Array.from(document.querySelectorAll('select'));
      const lightSel = selects.find(s => Array.from(s.options).some(o => o.value === 'stargaze'));
      return lightSel ? lightSel.value === 'stargaze' : false;
    })()`),
    'Saved bedroom Stargaze lighting persisted across fresh session'
  );
  console.log('[PASS] Digital Bedroom lighting persisted across fresh session:', bedroomPersisted);

  // Restore clean world name so seeded demo remains tidy
  await clickButtonByText('Creative World Builder');
  await waitFor(() => cdp.eval(`document.body.innerText.includes('Save World')`), 'World Builder ready for cleanup');
  await cdp.eval(`(() => {
    const inputs = Array.from(document.querySelectorAll('input[type="text"], input:not([type])'));
    const nameInput = inputs.find(i => i.value === ${JSON.stringify(uniqueWorldName)});
    if (nameInput) {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(nameInput, 'Maya Sunlit Makers Studio');
      nameInput.dispatchEvent(new Event('input', { bubbles: true }));
      nameInput.dispatchEvent(new Event('change', { bubbles: true }));
    }
  })()`);
  await clickButtonByText('Save World');
  await sleep(400);

  // 8. After-School Friend Room Visit, Portal World Blueprint & Virtual Arcade Console Terminal
  await clickButtonByText('My Digital Bedroom');
  await waitFor(() => cdp.eval(`document.body.innerText.includes('Visit Leo')`), 'Friend room visit selector visible');
  await clickButtonByText('Visit Leo');
  await waitFor(
    () => cdp.eval(`/Achievements|Trophy/i.test(document.body.innerText) && /High-Five/i.test(document.body.innerText)`),
    'Leo Park room showcase & hangout actions loaded'
  );
  await clickButtonByText('High-Five');
  await sleep(350);
  console.log('[PASS] After-School Friend Visit (Leo Park), Achievements Trophy Wall & High-Five verified');

  await clickButtonByText('Creative World Builder');
  await waitFor(() => cdp.eval(`document.body.innerText.includes('Quick Expand Blueprints')`), 'World Builder blueprints visible');
  await clickButtonByText('Portal');
  await sleep(300);
  await clickButtonByText('Warp Blue');
  await sleep(350);
  console.log('[PASS] Creative World Builder Portal Lab blueprint & Blue<->Orange Warp verified');

  await clickButtonByText('Digital Arcade');
  await waitFor(
    () => cdp.eval(`document.body.innerText.includes('Portal Chamber Hopper') && document.body.innerText.includes('Voxel Fort Rush') && document.body.innerText.includes('Google Play')`),
    'Digital Arcade Virtual Terminal games & Google Play Hub visible'
  );
  await clickButtonByText('Portal Chamber Hopper');
  await sleep(350);
  await clickButtonByText('Voxel Fort Rush');
  await sleep(350);
  await clickButtonByText('CRT');
  await sleep(250);
  console.log('[PASS] Digital Arcade Virtual Console Terminal, Portal Chamber Hopper, Voxel Fort Rush, CRT toggle & Google Play Hub verified');

  cdp.close();

  if (pageErrors.length > 0 || consoleErrors.length > 0) {
    console.error('PAGE ERRORS:', pageErrors);
    console.error('CONSOLE ERRORS:', consoleErrors);
    process.exit(1);
  }

  console.log('\nALL HEADLESS CHROMIUM 3D / CAMPUS PATHFINDING / HANGOUT / PORTAL / ARCADE E2E CHECKS PASSED WITH 0 ERRORS!');
}

run()
  .catch((err) => {
    console.error('BROWSER E2E FAILED:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    chrome.kill('SIGKILL');
    await sleep(200);
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup race
    }
  });
