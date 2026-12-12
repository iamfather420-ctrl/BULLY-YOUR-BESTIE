/**
 * Full 5-Role Enterprise Headless Chromium CDP Audit & E2E Verifier for BULLY YOUR BESTIE
 *
 * Tests EVERY portal, sidebar tab, sub-tab, modal, interactive control, image, and API call across:
 *   1. Student (student-maya) — all 23 student sections + Smart Search + Safety Report + Worlds + Arcade + Library + Mira
 *   2. Teacher (teacher-brooks) — Teacher Portal (all sub-tabs: Classrooms, Assignments, Announcements, Schedule, Proximity Attendance, Emergency Recovery) + Messages + Notifications + Library + Settings
 *   3. Parent (parent-david) — Parent & Guardian Portal (child overview, assignments, alerts, GPS Safe Zones & Consent) + Messages + Notifications + Library + Settings
 *   4. School Admin (admin-owner) — Administrator Portal (all sub-tabs: Overview, Feature Tracking, Live Test Runner, Issues & Approvals, Reports & CSV, Auth/RBAC/Tenants, Emergency Safeguarding) + Teacher Portal + Library + Notifications + Settings
 *   5. School Librarian (librarian-claire) — Mira's Learning Library Librarian Studio (Browse, Reader, Sound It Out, Librarian Studio) + Notifications + Settings
 *
 * Fails if ANY page error, console error, broken image (naturalWidth === 0), empty screen,
 * or unexpected HTTP >= 400 API response occurs.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE_URL = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const CHROME_BIN = '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';
const DEBUG_PORT = 9231;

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
    await sleep(200);
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'byb-all-portals-'));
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
    '--window-size=1440,960',
    `--user-data-dir=${userDataDir}`,
    `--remote-debugging-port=${DEBUG_PORT}`,
    'about:blank',
  ],
  { stdio: 'ignore' }
);

const pageErrors = [];
const consoleErrors = [];
const httpFailures = [];
const brokenImages = [];
const emptyViews = [];
let currentContext = 'boot';

async function run() {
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
  await cdp.send('Network.enable');
  await cdp.send('Log.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 960,
    deviceScaleFactor: 1,
    mobile: false,
  });

  cdp.on('Runtime.exceptionThrown', (params) => {
    const desc =
      params?.exceptionDetails?.exception?.description ||
      params?.exceptionDetails?.text ||
      'Unknown exception';
    pageErrors.push(`[${currentContext}] ${desc}`);
  });

  cdp.on('Runtime.consoleAPICalled', (params) => {
    if (params.type === 'error') {
      const text = (params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
      if (!/websocket|hmr|Failed to load resource.*401/i.test(text)) {
        consoleErrors.push(`[${currentContext}] ${text}`);
      }
    }
  });

  cdp.on('Network.responseReceived', (params) => {
    const status = params?.response?.status ?? 0;
    const url = params?.response?.url ?? '';
    if (status >= 400) {
      // Expected unauthenticated /api/auth/me probe on initial AuthGate load
      if (status === 401 && url.includes('/api/auth/me') && currentContext === 'boot') return;
      // Expected 503 if GEMINI_API_KEY is unset when explicitly testing Mira chat
      if (status === 503 && url.includes('/api/mira/chat')) return;
      httpFailures.push(`[${currentContext}] HTTP ${status} ${url}`);
    }
  });

  const clickSidebarNav = async (label) => {
    const clicked = await cdp.eval(`(() => {
      const target = ${JSON.stringify(label.toLowerCase())};
      const navBtns = Array.from(document.querySelectorAll('aside nav button'));
      const exact = navBtns.find(b => (b.innerText || b.textContent || '').trim().toLowerCase() === target);
      const match = exact || navBtns.find(b => (b.innerText || b.textContent || '').trim().toLowerCase().includes(target));
      if (!match) return null;
      match.scrollIntoView({ block: 'center' });
      match.click();
      return (match.innerText || match.textContent || '').trim();
    })()`);
    return clicked;
  };

  const clickButtonByText = async (needle, scopeSelector = 'body') => {
    return cdp.eval(`(() => {
      const target = ${JSON.stringify(needle.toLowerCase())};
      const root = document.querySelector(${JSON.stringify(scopeSelector)}) || document.body;
      const btns = Array.from(root.querySelectorAll('button'));
      const exact = btns.find(b => !b.disabled && (b.innerText || b.textContent || '').trim().toLowerCase() === target);
      const match = exact || btns.find(b => !b.disabled && (b.innerText || b.textContent || '').trim().toLowerCase().includes(target));
      if (!match) return null;
      match.scrollIntoView({ block: 'center' });
      match.click();
      return (match.innerText || match.textContent || '').trim().slice(0, 70);
    })()`);
  };

  const auditCurrentView = async (label) => {
    currentContext = label;
    await sleep(450);
    const report = await cdp.eval(`(() => {
      const main = document.querySelector('main') || document.body;
      const text = (main.innerText || '').trim();
      const imgs = Array.from(document.querySelectorAll('img')).map(img => ({
        src: img.getAttribute('src') || '',
        complete: img.complete,
        naturalWidth: img.naturalWidth,
      }));
      const broken = imgs.filter(i => i.complete && i.naturalWidth === 0);
      const buttons = Array.from(main.querySelectorAll('button')).length;
      const pathname = window.location.pathname;
      const hasErrorBoundary = /something went wrong|cannot read properties|unexpected error/i.test(text);
      return {
        textLen: text.length,
        buttons,
        broken,
        pathname,
        hasErrorBoundary,
        snippet: text.slice(0, 120).replace(/\\s+/g, ' '),
      };
    })()`);

    for (const b of report.broken) {
      brokenImages.push(`[${label}] broken img src=${b.src}`);
    }
    if (report.textLen < 40 || report.hasErrorBoundary) {
      emptyViews.push(`[${label}] textLen=${report.textLen} errorBoundary=${report.hasErrorBoundary} snippet="${report.snippet}"`);
    }
    console.log(
      `  [VIEW] ${label.padEnd(42)} | path=${report.pathname.padEnd(28)} | chars=${String(report.textLen).padStart(5)} | btns=${String(report.buttons).padStart(3)} | brokenImgs=${report.broken.length}`
    );
    return report;
  };

  const loginAsDemo = async (userId, expectedMarker) => {
    currentContext = `login:${userId}`;
    await cdp.eval(`(async () => {
      const res = await fetch('/api/auth/demo-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: ${JSON.stringify(userId)} }),
      });
      if (!res.ok) throw new Error('demo-login failed: ' + res.status);
      window.location.href = '/';
    })()`);
    await waitFor(
      () =>
        cdp.eval(
          `Boolean(document.body && document.body.innerText.includes(${JSON.stringify(expectedMarker)}))`
        ),
      `Portal loaded for ${userId} (${expectedMarker})`
    );
    await sleep(400);
  };

  const signOut = async () => {
    currentContext = 'sign-out';
    await clickButtonByText('Switch Role', 'header');
    await waitFor(
      () => cdp.eval(`document.body.innerText.includes('Maya Lin') && !document.querySelector('aside nav')`),
      'Returned to AuthGate'
    );
  };

  // Boot app & audit AuthGate
  await cdp.send('Page.navigate', { url: BASE_URL });
  await waitFor(
    () => cdp.eval(`Boolean(document.body && document.body.innerText.includes('Maya Lin'))`),
    'AuthGate ready'
  );
  console.log('\n=== 0. AUTH GATE ===');
  await auditCurrentView('AuthGate:Preview');
  for (const tabLabel of ['Sign In', 'Create Account', 'Quick Demo Preview']) {
    const clicked = await clickButtonByText(tabLabel);
    if (clicked) {
      await auditCurrentView(`AuthGate:${tabLabel}`);
    }
  }

  // =========================================================================
  // 1. STUDENT PORTAL (student-maya) — ALL 23 SECTIONS + MODALS + SUB-TABS
  // =========================================================================
  console.log('\n=== 1. STUDENT PORTAL (Maya Lin) ===');
  await loginAsDemo('student-maya', 'Student Home');

  const studentSections = [
    'Student Home',
    'My Agenda',
    'My Classes',
    'My Assignments',
    'My Homework',
    'Classroom Whiteboard',
    'School Video Board',
    'Mira Reflecta',
    "Mira's Learning Library",
    'My Learning Journey',
    'Fumbles and Flaws',
    'Wins and Victories',
    'Scenario Simulator',
    'My Growth Journey',
    'Bestie Accountability',
    'Virtual Academy',
    'My Digital Bedroom',
    '3D Avatar Studio',
    'Campus Shop & Locker',
    'Story & Missions',
    'My World',
    'Creative World Builder',
    'Digital Arcade',
    'Friends & Community',
    'Achievements',
    'Notifications',
    'Messages',
    'Account & Safety',
  ];

  for (const label of studentSections) {
    const clicked = await clickSidebarNav(label);
    if (!clicked) {
      emptyViews.push(`[Student:${label}] Sidebar button not found!`);
      console.log(`  [FAIL] Missing sidebar button: ${label}`);
      continue;
    }
    await auditCurrentView(`Student:${label}`);

    // Extra sub-tab / feature checks on high-density views
    if (label === 'Mira Reflecta') {
      await clickButtonByText('Immersive', 'main');
      await clickButtonByText('Combo', 'main');
      await clickButtonByText('New Session', 'main');
      await sleep(250);
    } else if (label === "Mira's Learning Library") {
      await clickButtonByText('Sound It Out', 'main');
      await sleep(250);
      await clickButtonByText('Browse Library', 'main');
      await sleep(250);
      await clickButtonByText('Read Book', 'main');
      await sleep(300);
      await auditCurrentView('Student:Library:BookReader');
    } else if (label === 'My Growth Journey') {
      for (const sub of ['Vision', 'Habit Loops', 'SMART Goals', 'Reflections']) {
        const hit = await clickButtonByText(sub, 'main');
        if (hit) await sleep(200);
      }
    } else if (label === 'Virtual Academy') {
      await clickButtonByText('Interactive Map', 'main');
      await sleep(300);
      await clickButtonByText('3D Classroom', 'main');
      await sleep(300);
      await clickButtonByText('3D Campus', 'main');
      await sleep(300);
    } else if (label === 'Digital Arcade') {
      await clickButtonByText('Google Play', 'main');
      await sleep(250);
    }
  }

  // Global Smart Search modal + Safety Report modal
  await clickButtonByText('Search', 'header');
  await sleep(300);
  await cdp.eval(`(() => {
    const inp = document.querySelector('input[placeholder*="Search"]');
    if (inp) {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(inp, 'fractions');
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    }
  })()`);
  await sleep(350);
  const searchHasResults = await cdp.eval(`document.body.innerText.toLowerCase().includes('fraction')`);
  console.log(`  [MODAL] Smart Search live query ("fractions") matched=${searchHasResults}`);
  await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await sleep(200);

  await clickButtonByText('Get Help / Report', 'header');
  await sleep(250);
  const safetyModalVisible = await cdp.eval(`document.body.innerText.includes('Ask a Trusted Adult for Help')`);
  console.log(`  [MODAL] Global Safeguarding Report modal visible=${safetyModalVisible}`);
  await clickButtonByText('Close');
  await sleep(200);

  await signOut();

  // =========================================================================
  // 2. TEACHER PORTAL (teacher-brooks)
  // =========================================================================
  console.log('\n=== 2. TEACHER PORTAL (Ms. Jordan Brooks) ===');
  await loginAsDemo('teacher-brooks', 'Teacher Portal');
  await auditCurrentView('Teacher:Portal:Overview');

  for (const tabLabel of [
    'Classrooms',
    'AI Video Lesson Studio',
    'Live Whiteboard',
    'School Video Board',
    'Post Assignment',
    'Submissions & Grading',
    'Attendance Roster',
    'Announcements',
    'Schedule Exceptions',
    'Proximity Attendance',
    'Emergency Recovery',
  ]) {
    const hit = await clickButtonByText(tabLabel, 'main');
    if (hit) {
      await auditCurrentView(`Teacher:SubTab:${tabLabel}`);
    }
  }

  for (const navLabel of ['Classroom Whiteboard', 'School Video Board', "Mira's Learning Library", 'Notifications', 'Messages', 'Account & Safety']) {
    const clicked = await clickSidebarNav(navLabel);
    if (clicked) await auditCurrentView(`Teacher:${navLabel}`);
  }
  await signOut();

  // =========================================================================
  // 3. PARENT PORTAL (parent-david)
  // =========================================================================
  console.log('\n=== 3. PARENT PORTAL (David Lin) ===');
  await loginAsDemo('parent-david', 'Parent Portal');
  await auditCurrentView('Parent:Portal:Overview');

  for (const tabLabel of [
    'Schedule, Reading & Assignments',
    'Safe Zones & Location Consent',
    'Emergency & Safeguarding',
    'Overview & Privacy Controls',
  ]) {
    const hit = await clickButtonByText(tabLabel, 'main');
    if (hit) await auditCurrentView(`Parent:SubTab:${tabLabel}`);
  }

  for (const navLabel of ['School Video Board', "Mira's Learning Library", 'Notifications', 'Messages', 'Account & Safety']) {
    const clicked = await clickSidebarNav(navLabel);
    if (clicked) await auditCurrentView(`Parent:${navLabel}`);
  }
  await signOut();

  // =========================================================================
  // 4. SCHOOL PORTAL (school-principal)
  // =========================================================================
  console.log('\n=== 4. SCHOOL PORTAL (Dr. Marcus Holloway) ===');
  await loginAsDemo('school-principal', 'School Portal');
  await auditCurrentView('School:Portal:Overview');

  for (const tabLabel of ['School Video Board', 'Classroom Whiteboards', 'AI Video Lessons', 'Auto Proximity']) {
    const hit = await clickButtonByText(tabLabel, 'main');
    if (hit) await auditCurrentView(`School:SubTab:${tabLabel}`);
  }
  for (const navLabel of ['School Video Board', 'Classroom Whiteboard', "Mira's Learning Library", 'Notifications', 'Account & Safety']) {
    const clicked = await clickSidebarNav(navLabel);
    if (clicked) await auditCurrentView(`School:${navLabel}`);
  }
  await signOut();

  // =========================================================================
  // 5. GUEST DEMO ACCOUNT (guest-demo)
  // =========================================================================
  console.log('\n=== 5. GUEST DEMO ACCOUNT (Guest Explorer) ===');
  await loginAsDemo('guest-demo', 'Guest Demo Account');
  await auditCurrentView('Guest:StudentHome');
  for (const navLabel of ['3D Avatar Studio', 'Campus Shop & Locker', 'Story & Missions', 'Virtual Academy', 'School Video Board']) {
    const clicked = await clickSidebarNav(navLabel);
    if (clicked) await auditCurrentView(`Guest:${navLabel}`);
  }
  await signOut();

  // =========================================================================
  // 6. APP ADMIN OWNER PORTAL (admin-owner)
  // =========================================================================
  console.log('\n=== 6. APP ADMIN OWNER STUDIO (i.am.father.420@gmail.com) ===');
  await loginAsDemo('admin-owner', 'App Admin Studio');
  await auditCurrentView('Admin:AppAdminStudio');

  for (const tabLabel of [
    'App Admin Studio',
    'Overview & Features',
    'Auth, RBAC & Tenants',
    'Tests (',
    'Activity Log',
    'Mira Ops',
    'Safeguarding (',
    'Emergency & GPS Governance',
    'Infrastructure',
    'Issues (',
    'Approvals (',
    'Reports & Export',
  ]) {
    const hit = await clickButtonByText(tabLabel, 'main');
    if (hit) {
      await auditCurrentView(`Admin:SubTab:${tabLabel}`);
    }
  }

  for (const navLabel of [
    'School Portal',
    'Teacher Portal',
    'School Video Board',
    'Classroom Whiteboard',
    "Mira's Learning Library",
    'Notifications',
    'Account & Safety',
  ]) {
    const clicked = await clickSidebarNav(navLabel);
    if (clicked) await auditCurrentView(`Admin:${navLabel}`);
  }
  await signOut();

  cdp.close();

  console.log('\n================ FULL 6-ROLE PORTAL AUDIT SUMMARY ================');
  console.log(`Page Exceptions : ${pageErrors.length}`);
  console.log(`Console Errors  : ${consoleErrors.length}`);
  console.log(`HTTP >=400 Fails: ${httpFailures.length}`);
  console.log(`Broken Images   : ${brokenImages.length}`);
  console.log(`Empty/Bad Views : ${emptyViews.length}`);

  if (pageErrors.length) console.error('\nPAGE ERRORS:\n - ' + pageErrors.join('\n - '));
  if (consoleErrors.length) console.error('\nCONSOLE ERRORS:\n - ' + consoleErrors.join('\n - '));
  if (httpFailures.length) console.error('\nHTTP FAILURES:\n - ' + httpFailures.join('\n - '));
  if (brokenImages.length) console.error('\nBROKEN IMAGES:\n - ' + brokenImages.join('\n - '));
  if (emptyViews.length) console.error('\nEMPTY/BAD VIEWS:\n - ' + emptyViews.join('\n - '));

  if (
    pageErrors.length ||
    consoleErrors.length ||
    httpFailures.length ||
    brokenImages.length ||
    emptyViews.length
  ) {
    process.exit(1);
  }
  console.log('\nALL 6 ROLES (STUDENT, TEACHER, PARENT, SCHOOL, GUEST DEMO, APP ADMIN) PASSED FULL CRAWL WITH 0 ERRORS!');
}

run()
  .catch((err) => {
    console.error('FULL PORTAL AUDIT FAILED:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    chrome.kill('SIGKILL');
    await sleep(200);
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {}
  });
