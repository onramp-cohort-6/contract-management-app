// Run with node --test, a running web app, and a locally available Playwright.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { test } from 'node:test'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PACTLY_PLAYWRIGHT ?? 'playwright')
const web = process.env.PACTLY_WEB_ORIGIN ?? 'http://127.0.0.1:52340'
const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://127.0.0.1:52341'

test(
  'expiration reaches sign-in when a queued access retry supersedes the detecting check',
  { timeout: 30_000 },
  async (t) => {
    const browser = await chromium.launch({
      executablePath: process.env.PACTLY_CHROMIUM,
    })
    t.after(() => browser.close())
    const page = await browser.newPage()
    page.setDefaultTimeout(8000)
    const organization = {
      id: randomUUID(),
      name: 'Expiration test',
      description: null,
      role: 'owner',
    }
    const user = {
      id: randomUUID(),
      name: 'Owner',
      email: 'owner@example.test',
    }
    const sessionId = randomUUID()
    const organizationFailure = Promise.withResolvers()
    const accessStarted = Promise.withResolvers()
    const releaseAccess = Promise.withResolvers()
    let denyOrganizations = false
    let expireSession = false
    let refreshes = 0
    await page.route(api + '/**', async (route) => {
      const path = new URL(route.request().url()).pathname
      const reply = (json, status = 200) =>
        route.fulfill({
          json,
          status,
          headers: {
            'Access-Control-Allow-Origin': web,
            'Access-Control-Allow-Credentials': 'true',
            'Access-Control-Allow-Headers': 'Content-Type, X-Pactly-CSRF',
          },
        })
      if (path === '/auth/me' && expireSession) {
        accessStarted.resolve()
        await releaseAccess.promise
        return reply({ error: 'Expired session' }, 401)
      }
      if (path === '/auth/refresh') {
        refreshes++
        return reply({ error: 'Expired session' }, 401)
      }
      if (path === '/organizations') {
        if (denyOrganizations) {
          await reply({ error: 'Unavailable' }, 503)
          organizationFailure.resolve()
          return
        }
        return reply({ organizations: [organization] })
      }
      if (path.endsWith('/members')) return reply({ members: [] })
      if (path.endsWith('/invitations'))
        return reply({ error: 'Forbidden' }, 403)
      return reply({ user, sessionId })
    })

    await page.goto(web + '/dashboard')
    await page.getByRole('heading', { name: organization.name }).waitFor()
    denyOrganizations = true
    await page
      .getByRole('link', { name: 'Members', exact: true })
      .first()
      .click()
    await organizationFailure.promise
    const retry = page.getByRole('button', { name: 'Retry access check' })
    await retry.waitFor()

    expireSession = true
    await page.evaluate(() => globalThis.dispatchEvent(new Event('focus')))
    await accessStarted.promise
    await retry.click()
    await page.waitForFunction(async (key) => {
      const locks = await navigator.locks.query()
      return locks.pending.some(({ name }) => name === key)
    }, 'pactly:session:' + api)
    releaseAccess.resolve()

    await page
      .getByRole('heading', { name: 'Welcome back', exact: true })
      .waitFor()
    await page
      .getByText('Your session expired. Sign in again to continue.')
      .waitFor()
    assert.equal(await retry.count(), 0)
    assert.equal(refreshes, 1)
  },
)
