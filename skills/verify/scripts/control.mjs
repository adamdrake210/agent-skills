#!/usr/bin/env node
import { spawn, spawnSync, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const REPO_ROOT = (() => {
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim()
  } catch {
    return process.cwd()
  }
})()
const STATE_DIR = path.join(REPO_ROOT, '.verify')
const STATE_FILE = path.join(STATE_DIR, 'state.json')
const PROFILE_DIR = path.join(STATE_DIR, 'profile')
const LOG_DIR = path.join(STATE_DIR, 'logs')
const EVIDENCE_ROOT = path.join(STATE_DIR, 'evidence')

const PORT_RANGE = 10
const DEV_PORT_BASE = Number(process.env.VERIFY_DEV_PORT_BASE ?? 3100)
const CDP_PORT_BASE = Number(process.env.VERIFY_CDP_PORT_BASE ?? 9400)
const DEV_CMD = process.env.VERIFY_DEV_CMD ?? 'pnpm dev --port {port}'
const READY_PATH = process.env.VERIFY_READY_PATH ?? '/'
const BLOCK_HOSTS = (process.env.VERIFY_BLOCK_HOSTS ?? '')
  .split(',')
  .map((host) => host.trim())
  .filter(Boolean)
const DEV_START_TIMEOUT_MS = 120_000
const SETTLE_TIMEOUT_MS = 8_000
const SERVER_ERROR_STREAK_LIMIT = 3
const DESKTOP_VIEWPORT = [1400, 1000]

const HELP = `control: drive a web app in a real Chromium to verify a change.
One dev server + one Chromium per checkout, on ports derived from the checkout path.
Every command connects over CDP, does one thing and exits. The browser keeps its state.

Usage: node <path-to>/control.mjs <command> [args] [flags]   (run from the checkout root)

Lifecycle
  launch [--headed]            Start the dev server (VERIFY_DEV_CMD) and Chromium, wait until ready
  launch --url <baseUrl> [--headed]
                               Start only Chromium, against a running or live site. goto paths
                               resolve against it. Evidence goes to .verify/evidence/<run id>/.
                               Exits 3 with STOP after ${SERVER_ERROR_STREAK_LIMIT} 5xx responses in a row
  doctor                       Read-only health check: checkout, dev server, browser, painting
  info                         Print ports, URLs and paths for this checkout
  cleanup                      Stop only the pids launch recorded; .verify/evidence survives

Target flags (click, fill, wait, text, count, snapshot, screenshot):
  --testid X | --role R --name N | --label L | --placeholder P | --text T | --css C
  add --nth N to pick one of several matches, --exact for exact name/text match

Drive
  goto <path|url>              Navigate, e.g. goto /settings
  viewport <width> <height>    Emulate a viewport until "viewport reset" (phone: 390 844)
  click <target>
  fill <target> <value>
  type <text>                  Type into the focused element, key by key
  press <key>                  Keyboard press on the focused element, e.g. Enter, Escape
  wait <target> [--state visible|hidden|attached|detached] [--timeout ms]
  wait-settle [--timeout ms]   Wait for network idle

goto, click, fill, type and press wait up to ${SETTLE_TIMEOUT_MS / 1000}s for network idle afterwards;
--no-settle skips it. --pause <ms> waits first (for animations).

Observe
  url                          Print the current URL
  text <target>                Print innerText of every match, one "[index] text" block each
  count <target>               Print how many elements match
  snapshot [<target>] [--out name.aria.yml]   Accessibility tree (YAML), whole page by default
  screenshot <name.png> [--full | <target>] [--scale N]
                               Saved under the evidence dir. A target crops to that element
  shot <file.html|url> <name> [--width 700,375] [--height 900] [--full] [--scale 2]
                               Screenshot a file or URL in its own headless browser, one
                               <name>-<width>.png per width. Needs no launch
  eval <js>                    Evaluate an expression in the page, print JSON
  console [--errors] [--clear] Console messages and page errors captured by earlier commands
  network [--failed] [--bodies [--full]] [--clear]
                               fetch/XHR calls: method, status, URL, request body. --bodies adds
                               the response (first 1500 chars, or all with --full)

Every command prints CONSOLE: to stderr when the page logged a warning, error or uncaught
exception while it ran. Network and console are only recorded while a command runs.

Environment
  VERIFY_DEV_CMD        Dev server command, {port} is substituted (default: pnpm dev --port {port})
  VERIFY_DEV_PORT_BASE  First dev server port (default 3100); the port is base + offset
  VERIFY_CDP_PORT_BASE  First Chromium CDP port (default 9400); the port is base + offset
  VERIFY_PORT_OFFSET    Force the offset, 0-${PORT_RANGE - 1} (default: hash of the checkout path)
  VERIFY_READY_PATH     Path polled until the dev server answers (default /)
  VERIFY_CHROME         Browser executable (default: playwright's Chromium, then Google Chrome)
  VERIFY_BLOCK_HOSTS    Comma list of hosts to block, e.g. us.i.posthog.com,*.sentry.io

Needs playwright-core in the checkout (pnpm add -D playwright-core) and lsof on PATH.
`

const BOOLEAN_FLAGS = new Set([
  'exact',
  'full',
  'headed',
  'no-settle',
  'errors',
  'failed',
  'bodies',
  'clear',
  'help',
])

function parseArgs(argv) {
  const positional = []
  const flags = {}
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument.startsWith('--')) {
      const key = argument.slice(2)
      const next = argv[index + 1]
      if (BOOLEAN_FLAGS.has(key) || next === undefined || next.startsWith('--')) {
        flags[key] = true
      } else {
        flags[key] = next
        index += 1
      }
    } else {
      positional.push(argument)
    }
  }
  return { positional, flags }
}

function fail(message) {
  console.error(`error: ${message}`)
  process.exit(1)
}

async function loadChromium() {
  for (const base of [path.join(REPO_ROOT, 'package.json'), import.meta.url]) {
    try {
      const resolved = createRequire(base).resolve('playwright-core')
      const playwright = await import(pathToFileURL(resolved).href)
      return playwright.chromium ?? playwright.default.chromium
    } catch {
      continue
    }
  }
  fail(
    `playwright-core not found from ${REPO_ROOT}. Install it there: pnpm add -D playwright-core`,
  )
}

let chromium

function derivePorts() {
  const override = process.env.VERIFY_PORT_OFFSET
  const offset =
    override !== undefined
      ? Number(override)
      : createHash('sha1').update(REPO_ROOT).digest().readUInt16BE(0) % PORT_RANGE
  if (!Number.isInteger(offset) || offset < 0 || offset >= PORT_RANGE)
    fail(`VERIFY_PORT_OFFSET must be 0-${PORT_RANGE - 1}`)
  return { devPort: DEV_PORT_BASE + offset, cdpPort: CDP_PORT_BASE + offset }
}

function readState() {
  if (!fs.existsSync(STATE_FILE)) return null
  return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))
}

function writeState(state) {
  fs.mkdirSync(STATE_DIR, { recursive: true })
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2))
}

function requireState() {
  const state = readState()
  if (!state) fail('no instance for this checkout. Run `launch` first.')
  return state
}

function isAlive(pid) {
  if (!pid) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function runLsof(args) {
  try {
    return execFileSync('lsof', args, {
      stdio: ['ignore', 'pipe', 'ignore'],
    }).toString()
  } catch (error) {
    if (error.code === 'ENOENT') fail('lsof is required (port and process checks)')
    return ''
  }
}

function listenerPids(port) {
  return runLsof(['-nP', '-t', `-iTCP:${port}`, '-sTCP:LISTEN'])
    .trim()
    .split('\n')
    .filter(Boolean)
    .map(Number)
}

function processCwd(pid) {
  return runLsof(['-a', '-p', String(pid), '-d', 'cwd', '-Fn'])
    .split('\n')
    .find((line) => line.startsWith('n'))
    ?.slice(1)
}

function descendantPids(pid) {
  const result = spawnSync('pgrep', ['-P', String(pid)], { encoding: 'utf8' })
  const children = (result.stdout ?? '')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map(Number)
  return children.flatMap((child) => [child, ...descendantPids(child)])
}

async function httpStatus(url, options = {}) {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(options.timeoutMs ?? 4000),
      redirect: 'manual',
    })
    return { ok: true, status: response.status }
  } catch (error) {
    return { ok: false, error: error.cause?.code ?? error.name ?? String(error) }
  }
}

const answers = (result) => result.ok && result.status < 400

async function waitFor(check, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(`timed out after ${timeoutMs}ms waiting for ${label}`)
}

function isRemote(state = readState()) {
  return Boolean(state?.baseUrl)
}

function evidenceDir(state = readState()) {
  return isRemote(state) ? path.join(EVIDENCE_ROOT, state.runId) : EVIDENCE_ROOT
}

function appOrigin(state) {
  return state.baseUrl ?? `http://localhost:${state.devPort}`
}

function appUrl(state, pathname = '/') {
  return new URL(pathname, `${appOrigin(state)}/`).href
}

function chromeExecutable() {
  const candidates = [process.env.VERIFY_CHROME, chromium.executablePath()]
  const cache =
    process.platform === 'darwin'
      ? path.join(os.homedir(), 'Library/Caches/ms-playwright')
      : path.join(os.homedir(), '.cache/ms-playwright')
  if (fs.existsSync(cache)) {
    const builds = fs
      .readdirSync(cache)
      .filter((name) => /^chromium-\d+$/.test(name))
      .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
    for (const build of builds) {
      candidates.push(
        path.join(
          cache,
          build,
          'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
        ),
        path.join(cache, build, 'chrome-mac/Chromium.app/Contents/MacOS/Chromium'),
        path.join(cache, build, 'chrome-linux/chrome'),
      )
    }
  }
  candidates.push(
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  )
  const found = candidates.find((candidate) => candidate && fs.existsSync(candidate))
  if (!found)
    fail(
      'no Chromium found. Run `pnpm exec playwright-core install chromium` or set VERIFY_CHROME.',
    )
  return found
}

async function connect(state) {
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${state.cdpPort}`)
  const context = browser.contexts()[0]
  const page = context.pages()[0] ?? (await context.newPage())
  recordActivity(page)
  return { browser, page }
}

function appendLog(file, entry) {
  fs.mkdirSync(LOG_DIR, { recursive: true })
  fs.appendFileSync(
    path.join(LOG_DIR, file),
    JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n',
  )
}

function isFetch(request) {
  return ['fetch', 'xhr'].includes(request.resourceType())
}

const pageProblems = []

const isPageProblem = ({ type }) => ['pageerror', 'error', 'warning'].includes(type)

function reportPageProblems() {
  if (!pageProblems.length) return
  console.error(
    `CONSOLE: ${pageProblems.length} warning(s) or error(s) while this ran. Read them before calling it done:`,
  )
  for (const { type, text } of pageProblems)
    console.error(`  ${type.padEnd(9)} ${text.split('\n')[0].slice(0, 300)}`)
}

function recordActivity(page) {
  page.on('console', (message) => {
    const entry = { type: message.type(), text: message.text().slice(0, 20_000) }
    appendLog('console.ndjson', entry)
    if (isPageProblem(entry)) pageProblems.push(entry)
  })
  page.on('pageerror', (error) => {
    const entry = { type: 'pageerror', text: String(error).slice(0, 20_000) }
    appendLog('console.ndjson', entry)
    pageProblems.push(entry)
  })
  page.on('requestfailed', (request) => {
    if (!isFetch(request)) return
    appendLog('network.ndjson', {
      method: request.method(),
      url: request.url(),
      failure: request.failure()?.errorText ?? 'failed',
    })
  })
  page.on('response', async (response) => {
    const request = response.request()
    if (!isFetch(request) || request.method() === 'OPTIONS') return
    const responseBody = await response.text().then(
      (text) => text.slice(0, 50_000),
      () => undefined,
    )
    appendLog('network.ndjson', {
      method: request.method(),
      url: response.url(),
      status: response.status(),
      body: request.postData()?.slice(0, 500),
      response: responseBody,
    })
  })
}

async function settle(page, flags) {
  if (flags.pause) await page.waitForTimeout(Number(flags.pause))
  if (flags['no-settle']) return
  await page
    .waitForLoadState('networkidle', { timeout: SETTLE_TIMEOUT_MS })
    .catch(() => {})
}

function locate(page, flags) {
  let locator
  const exact = Boolean(flags.exact)
  if (flags.testid) locator = page.locator(`[data-testid="${flags.testid}"]`)
  else if (flags.role)
    locator = page.getByRole(flags.role, flags.name ? { name: flags.name, exact } : undefined)
  else if (flags.label) locator = page.getByLabel(flags.label, { exact })
  else if (flags.placeholder) locator = page.getByPlaceholder(flags.placeholder, { exact })
  else if (flags.text) locator = page.getByText(flags.text, { exact })
  else if (flags.css) locator = page.locator(flags.css)
  else return null
  if (flags.nth !== undefined) locator = locator.nth(Number(flags.nth))
  return locator
}

function requireTarget(page, flags) {
  const locator = locate(page, flags)
  if (!locator)
    fail('missing target: pass --testid, --role/--name, --label, --placeholder, --text or --css')
  return locator
}

function evidencePath(name) {
  const dir = evidenceDir()
  const target = path.resolve(dir, name)
  if (!target.startsWith(dir + path.sep))
    fail(`evidence name must stay inside ${path.relative(REPO_ROOT, dir)}`)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  return target
}

async function scaledScreenshot(page, locator, flags, file) {
  const scale = Number(flags.scale)
  if (!(scale > 0)) fail('--scale needs a number, e.g. --scale 2')
  let clip
  if (locator) {
    const element = locator.first()
    await element.scrollIntoViewIfNeeded()
    const box = await element.boundingBox()
    if (!box) fail('the target has no box (hidden?)')
    const [scrollX, scrollY] = await page.evaluate(() => [scrollX, scrollY])
    clip = { ...box, x: box.x + scrollX, y: box.y + scrollY }
  } else {
    clip = await page.evaluate((full) => {
      const root = document.documentElement
      return full
        ? { x: 0, y: 0, width: root.scrollWidth, height: root.scrollHeight }
        : { x: scrollX, y: scrollY, width: innerWidth, height: innerHeight }
    }, Boolean(flags.full))
  }
  const session = await page.context().newCDPSession(page)
  const dpr = await page.evaluate(() => devicePixelRatio)
  const { data } = await session.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: true,
    clip: { ...clip, scale: scale / dpr },
  })
  fs.writeFileSync(file, Buffer.from(data, 'base64'))
}

async function shot(positional, flags) {
  const [source, name] = positional
  if (!source || !name)
    fail('shot needs <file.html|url> <name>, e.g. shot email.html welcome --width 700,375')
  const url = /^(https?|file):/.test(source)
    ? source
    : fs.existsSync(source)
      ? pathToFileURL(path.resolve(source)).href
      : fail(`no file ${source}`)
  const widths = String(flags.width ?? '700,375')
    .split(',')
    .map(Number)
  if (widths.some((width) => !(width > 0)))
    fail('--width takes pixel widths, e.g. --width 700,375')
  const browser = await chromium.launch({ executablePath: chromeExecutable() })
  try {
    for (const width of widths) {
      const page = await browser.newPage({
        viewport: { width, height: Number(flags.height ?? 900) },
        deviceScaleFactor: Number(flags.scale ?? 2),
      })
      await page.goto(url)
      await page
        .waitForLoadState('networkidle', { timeout: SETTLE_TIMEOUT_MS })
        .catch(() => {})
      const file = evidencePath(`${name.replace(/\.png$/, '')}-${width}.png`)
      await page.screenshot({ path: file, fullPage: Boolean(flags.full) })
      const [cssWidth, cssHeight] = await page.evaluate(() => [
        document.documentElement.scrollWidth,
        document.documentElement.scrollHeight,
      ])
      console.log(
        `saved ${file} (${cssWidth}x${cssHeight} css px${cssWidth > width ? `, wider than the ${width}px viewport` : ''})`,
      )
      await page.close()
    }
  } finally {
    await browser.close()
  }
}

function readLog(file) {
  const logPath = path.join(LOG_DIR, file)
  if (!fs.existsSync(logPath)) return []
  return fs
    .readFileSync(logPath, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
}

const NOT_PAINTING =
  'no animation frame in 3s: the display or machine is asleep, so click and screenshot will hang. Wake it and retry.'

async function paints(page) {
  return Promise.race([
    page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve(true)))),
    new Promise((resolve) => setTimeout(() => resolve(false), 3000)),
  ])
}

function spawnDevServer(devPort) {
  const devLog = fs.openSync(path.join(LOG_DIR, 'dev.log'), 'a')
  const devServer = spawn('/bin/sh', ['-c', DEV_CMD.replaceAll('{port}', String(devPort))], {
    cwd: REPO_ROOT,
    env: { ...process.env, PORT: String(devPort), BROWSER: 'none' },
    detached: true,
    stdio: ['ignore', devLog, devLog],
  })
  devServer.unref()
  return devServer.pid
}

function holdAwake(pid) {
  if (process.platform !== 'darwin' || !fs.existsSync('/usr/bin/caffeinate')) return null
  const caffeinate = spawn('/usr/bin/caffeinate', ['-dis', '-w', String(pid)], {
    detached: true,
    stdio: 'ignore',
  })
  caffeinate.unref()
  return caffeinate.pid
}

function blockHostArgs() {
  if (!BLOCK_HOSTS.length) return []
  return [
    `--host-resolver-rules=${BLOCK_HOSTS.map((host) => `MAP ${host} ~NOTFOUND`).join(', ')}`,
  ]
}

function spawnChrome(cdpPort, flags) {
  const chromeLog = fs.openSync(path.join(LOG_DIR, 'chrome.log'), 'a')
  const chromeArgs = [
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${PROFILE_DIR}`,
    `--window-size=${DESKTOP_VIEWPORT.join(',')}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-search-engine-choice-screen',
    '--autoplay-policy=no-user-gesture-required',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--disable-background-timer-throttling',
    ...blockHostArgs(),
    'about:blank',
  ]
  if (!flags.headed) chromeArgs.unshift('--headless=new')
  const chrome = spawn(chromeExecutable(), chromeArgs, {
    detached: true,
    stdio: ['ignore', chromeLog, chromeLog],
  })
  chrome.unref()
  return chrome
}

function refuseForeignPorts(ports) {
  for (const port of ports) {
    const owners = listenerPids(port)
    if (owners.length)
      fail(
        `port ${port} is held by pid ${owners.join(',')}, not by this checkout. ` +
          `Set VERIFY_PORT_OFFSET=<0-${PORT_RANGE - 1}> to pick other ports.`,
      )
  }
}

async function waitForCdp(cdpPort) {
  await waitFor(
    async () =>
      (await httpStatus(`http://127.0.0.1:${cdpPort}/json/version`, { timeoutMs: 2000 })).ok,
    30_000,
    `chromium cdp on ${cdpPort}`,
  )
}

async function launchRemote(flags) {
  const baseUrl = String(flags.url).replace(/\/$/, '')
  if (!/^https?:\/\//.test(baseUrl)) fail('launch --url needs an http(s) base URL')
  const { cdpPort } = derivePorts()
  refuseForeignPorts([cdpPort])

  fs.mkdirSync(LOG_DIR, { recursive: true })
  const chrome = spawnChrome(cdpPort, flags)
  const state = {
    repoRoot: REPO_ROOT,
    baseUrl,
    runId: new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19),
    cdpPort,
    chromePid: chrome.pid,
    caffeinatePid: holdAwake(chrome.pid),
    headed: Boolean(flags.headed),
    startedAt: new Date().toISOString(),
  }
  writeState(state)

  await waitForCdp(cdpPort)
  const { page } = await connect(state)
  if (!(await paints(page))) fail(`render: ${NOT_PAINTING} Chromium is still running.`)
  console.log(
    `ready (remote): ${baseUrl}  run=${state.runId}  cdp=${cdpPort}  chrome pid=${chrome.pid}  evidence=${evidenceDir(state)}`,
  )
}

async function launch(flags) {
  const existing = readState()
  const running =
    existing &&
    isAlive(existing.chromePid) &&
    (isRemote(existing) || isAlive(existing.devPid))
  if (running && isRemote(existing) !== Boolean(flags.url))
    fail(
      `a ${isRemote(existing) ? 'remote' : 'local'} instance is running on ${appOrigin(existing)}. Run cleanup first.`,
    )
  if (running) {
    console.log(`already running: ${appOrigin(existing)} (cdp ${existing.cdpPort}). Run doctor.`)
    return
  }
  if (existing) await cleanup({ quiet: true })
  if (flags.url) return launchRemote(flags)

  const { devPort, cdpPort } = derivePorts()
  refuseForeignPorts([devPort, cdpPort])

  chromeExecutable()
  fs.mkdirSync(LOG_DIR, { recursive: true })
  const devPid = spawnDevServer(devPort)
  const chrome = spawnChrome(cdpPort, flags)
  const state = {
    repoRoot: REPO_ROOT,
    devPort,
    cdpPort,
    devPid,
    devCommand: DEV_CMD.replaceAll('{port}', String(devPort)),
    chromePid: chrome.pid,
    caffeinatePid: holdAwake(devPid),
    headed: Boolean(flags.headed),
    startedAt: new Date().toISOString(),
  }
  writeState(state)

  await waitFor(
    async () => {
      if (!isAlive(state.devPid))
        throw new Error(`dev server exited before ${appOrigin(state)} answered`)
      return answers(await httpStatus(appUrl(state, READY_PATH), { timeoutMs: 30_000 }))
    },
    DEV_START_TIMEOUT_MS,
    `dev server on ${appOrigin(state)}`,
  ).catch(async (error) => {
    const devTail = fs
      .readFileSync(path.join(LOG_DIR, 'dev.log'), 'utf8')
      .trim()
      .split('\n')
      .slice(-15)
      .join('\n')
    await cleanup({ quiet: true })
    fail(`${error.message}. Last lines of the dev server log:\n${devTail}`)
  })
  await waitForCdp(cdpPort)
  const { page } = await connect(state)
  if (!(await paints(page)))
    fail(`render: ${NOT_PAINTING} The dev server and Chromium are still running.`)
  console.log(
    `ready: ${appOrigin(state)}  cdp=${cdpPort}  dev pid=${state.devPid}  chrome pid=${chrome.pid}`,
  )
}

async function doctor() {
  const results = []
  const report = (level, check, detail) => results.push({ level, check, detail })
  const git = (...args) => {
    try {
      return execFileSync('git', args, { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'ignore'] })
        .toString()
        .trim()
    } catch {
      return '?'
    }
  }
  const gitPath = path.join(REPO_ROOT, '.git')
  const kind = !fs.existsSync(gitPath)
    ? 'not a git checkout'
    : fs.statSync(gitPath).isFile()
      ? 'worktree'
      : 'main clone'
  report(
    'ok',
    'checkout',
    `${REPO_ROOT} (${kind}) ${git('branch', '--show-current')}@${git('rev-parse', '--short', 'HEAD')}`,
  )

  const state = readState()
  if (!state) {
    report('fail', 'instance', 'no .verify/state.json. Run launch.')
  } else if (isRemote(state)) {
    const site = await httpStatus(appUrl(state, READY_PATH), { timeoutMs: 30_000 })
    report(
      answers(site) ? 'ok' : 'fail',
      'site',
      `${appUrl(state, READY_PATH)} -> ${site.status ?? site.error}  run ${state.runId}`,
    )
  } else {
    const owners = listenerPids(state.devPort)
    const tree = [state.devPid, ...descendantPids(state.devPid)]
    const cwd = processCwd(state.devPid)
    if (!isAlive(state.devPid)) report('fail', 'dev server', `pid ${state.devPid} not running`)
    else if (!owners.some((pid) => tree.includes(pid)))
      report(
        'fail',
        'dev server',
        `port ${state.devPort} owned by ${owners.join(',') || 'nobody'}, expected pid ${state.devPid} or a child`,
      )
    else if (cwd !== REPO_ROOT)
      report('fail', 'dev server', `pid ${state.devPid} runs from ${cwd}, not this checkout`)
    else {
      const status = await httpStatus(appUrl(state, READY_PATH), { timeoutMs: 30_000 })
      report(
        answers(status) ? 'ok' : 'fail',
        'dev server',
        `${appUrl(state, READY_PATH)} -> ${status.status ?? status.error}`,
      )
    }
  }

  if (state) {
    const cdp = await httpStatus(`http://127.0.0.1:${state.cdpPort}/json/version`)
    if (!isAlive(state.chromePid) || !cdp.ok)
      report(
        'fail',
        'chromium',
        `pid ${state.chromePid} alive=${isAlive(state.chromePid)} cdp=${cdp.status ?? cdp.error}`,
      )
    else report('ok', 'chromium', `cdp ${state.cdpPort} ${state.headed ? 'headed' : 'headless'}`)

    if (process.platform === 'darwin')
      report(
        isAlive(state.caffeinatePid) ? 'ok' : 'warn',
        'awake',
        isAlive(state.caffeinatePid)
          ? `caffeinate pid ${state.caffeinatePid} keeps the Mac awake`
          : 'nothing holds the Mac awake; it can sleep mid-drive. Run cleanup and launch.',
      )
    if (BLOCK_HOSTS.length) report('info', 'blocked', BLOCK_HOSTS.join(', '))
  }

  if (state && isAlive(state.chromePid)) {
    try {
      const { page } = await connect(state)
      const painted = await paints(page)
      report(painted ? 'ok' : 'fail', 'render', painted ? 'page paints frames' : NOT_PAINTING)
      report('info', 'page', page.url())
    } catch (error) {
      report('fail', 'chromium', `cdp connect failed: ${error.message}`)
    }
  }

  for (const { level, check, detail } of results)
    console.log(`${level.toUpperCase().padEnd(4)}  ${check.padEnd(12)} ${detail}`)
  const failed = results.some((result) => result.level === 'fail')
  console.log(failed ? '\ndoctor: NOT READY' : '\ndoctor: ready')
  process.exit(failed ? 1 : 0)
}

function signalGroup(pid, name) {
  for (const target of [-pid, pid]) {
    try {
      process.kill(target, name)
      return
    } catch {
      continue
    }
  }
}

async function cleanup({ quiet } = {}) {
  const state = readState()
  if (!state) {
    if (!quiet) console.log('nothing to clean up')
    return
  }
  for (const [label, pid] of [
    ['chromium', state.chromePid],
    ['dev server', state.devPid],
    ['caffeinate', state.caffeinatePid],
  ]) {
    if (!isAlive(pid)) continue
    signalGroup(pid, 'SIGTERM')
    await waitFor(async () => !isAlive(pid), 10_000, `${label} pid ${pid} to exit`).catch(() =>
      signalGroup(pid, 'SIGKILL'),
    )
  }
  fs.rmSync(PROFILE_DIR, { recursive: true, force: true })
  fs.rmSync(LOG_DIR, { recursive: true, force: true })
  fs.rmSync(STATE_FILE, { force: true })
  if (!quiet) console.log(`stopped. evidence kept in ${evidenceDir(state)}`)
}

function serverErrorStreak() {
  let streak = 0
  for (const entry of readLog('network.ndjson').reverse()) {
    if (entry.status >= 500) streak++
    else break
  }
  return streak
}

function printLog(command, flags) {
  const file = `${command}.ndjson`
  if (flags.clear) {
    fs.rmSync(path.join(LOG_DIR, file), { force: true })
    console.log(`cleared ${file}`)
    return
  }
  let entries = readLog(file)
  if (command === 'console' && flags.errors)
    entries = entries.filter((entry) => ['error', 'pageerror'].includes(entry.type))
  if (command === 'network' && flags.failed)
    entries = entries.filter((entry) => entry.failure || entry.status >= 400)
  for (const entry of entries) {
    if (command === 'console') console.log(`${entry.at} ${entry.type.padEnd(9)} ${entry.text}`)
    else
      console.log(
        `${entry.at} ${entry.method.padEnd(6)} ${entry.status ?? entry.failure} ${entry.url}${entry.body ? `  ${entry.body}` : ''}` +
          (flags.bodies && entry.response
            ? `\n    -> ${flags.full ? entry.response : entry.response.slice(0, 1500)}`
            : ''),
      )
  }
  if (!entries.length) console.log(`(no ${command} entries)`)
}

async function main() {
  const [command, ...rest] = process.argv.slice(2)
  const { positional, flags } = parseArgs(rest)
  if (!command || ['help', '--help', '-h'].includes(command) || flags.help) {
    console.log(HELP)
    return
  }

  chromium = await loadChromium()

  if (command === 'launch') return launch(flags)
  if (command === 'doctor') return doctor()
  if (command === 'cleanup') return cleanup()
  if (command === 'shot') return shot(positional, flags)
  if (command === 'console' || command === 'network') return printLog(command, flags)
  if (command === 'info') {
    const { devPort, cdpPort } = derivePorts()
    const state = readState()
    console.log(
      JSON.stringify(
        {
          repoRoot: REPO_ROOT,
          devPort,
          cdpPort,
          devCommand: DEV_CMD.replaceAll('{port}', String(devPort)),
          appUrl: state ? appOrigin(state) : `http://localhost:${devPort}`,
          blockedHosts: BLOCK_HOSTS,
          evidenceDir: evidenceDir(state),
          running: Boolean(state),
        },
        null,
        2,
      ),
    )
    return
  }

  const state = requireState()
  const { page } = await connect(state)
  const timeout = flags.timeout ? Number(flags.timeout) : 15_000

  switch (command) {
    case 'goto': {
      const target = positional[0] ?? '/'
      const started = Date.now()
      await page.goto(/^https?:\/\//.test(target) ? target : appUrl(state, target))
      await settle(page, flags)
      console.log(`${page.url()}  (${Date.now() - started} ms to settle)`)
      break
    }
    case 'url':
      console.log(page.url())
      break
    case 'viewport': {
      const [width, height] =
        positional[0] === 'reset' ? DESKTOP_VIEWPORT : positional.map(Number)
      if (!width || !height) fail('viewport needs <width> <height> or reset, e.g. viewport 390 844')
      const session = await page.context().newCDPSession(page)
      await session.send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: width < 768 ? 2 : 1,
        mobile: width < 768,
      })
      await page.waitForTimeout(300)
      console.log(
        `viewport ${JSON.stringify(await page.evaluate(() => [innerWidth, innerHeight]))}`,
      )
      break
    }
    case 'click':
      await requireTarget(page, flags).click({ timeout })
      await settle(page, flags)
      console.log(`clicked -> ${page.url()}`)
      break
    case 'fill':
      if (positional[0] === undefined) fail('fill needs a value')
      await requireTarget(page, flags).fill(positional[0], { timeout })
      await settle(page, flags)
      console.log('filled')
      break
    case 'type':
      if (positional[0] === undefined) fail('type needs text')
      await page.keyboard.type(positional[0], { delay: 20 })
      await settle(page, flags)
      console.log('typed')
      break
    case 'press':
      if (!positional[0]) fail('press needs a key')
      await page.keyboard.press(positional[0])
      await settle(page, flags)
      console.log(`pressed ${positional[0]}`)
      break
    case 'wait':
      await requireTarget(page, flags)
        .first()
        .waitFor({ state: flags.state ?? 'visible', timeout })
      console.log(`${flags.state ?? 'visible'}`)
      break
    case 'wait-settle':
      await page.waitForLoadState('networkidle', { timeout })
      console.log('settled')
      break
    case 'text': {
      const texts = await requireTarget(page, flags).allInnerTexts()
      texts.forEach((text, index) => console.log(`[${index}] ${text}`))
      if (!texts.length) console.log('(no matches)')
      break
    }
    case 'count':
      console.log(await requireTarget(page, flags).count())
      break
    case 'snapshot': {
      const locator = locate(page, flags) ?? page.locator('body')
      const tree = await locator.first().ariaSnapshot({ timeout })
      if (flags.out) {
        const file = evidencePath(flags.out)
        fs.writeFileSync(file, tree)
        console.log(`saved ${file}`)
      } else console.log(tree)
      break
    }
    case 'screenshot': {
      const file = evidencePath(positional[0] ?? `screenshot-${Date.now()}.png`)
      const locator = locate(page, flags)
      if (flags.scale) await scaledScreenshot(page, locator, flags, file)
      else if (locator) await locator.first().screenshot({ path: file, timeout })
      else await page.screenshot({ path: file, fullPage: Boolean(flags.full) })
      console.log(`saved ${file}`)
      break
    }
    case 'eval': {
      if (!positional[0]) fail('eval needs an expression')
      console.log(JSON.stringify(await page.evaluate(positional[0]), null, 2))
      break
    }
    default:
      fail(`unknown command ${command}. Run with --help.`)
  }
}

main()
  .then(() => {
    reportPageProblems()
    if (isRemote() && serverErrorStreak() >= SERVER_ERROR_STREAK_LIMIT) {
      console.error(
        `STOP: the last ${SERVER_ERROR_STREAK_LIMIT} responses were 5xx. Stop driving this site and report it.`,
      )
      process.exit(3)
    }
    process.exit(0)
  })
  .catch((error) => {
    reportPageProblems()
    console.error(`error: ${error.message.split('\n')[0]}`)
    process.exit(1)
  })
