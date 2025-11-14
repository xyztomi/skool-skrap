const { readFile } = require('fs/promises')

const sameSiteChromeMap = {
  strict: 'Strict',
  lax: 'Lax',
  none: 'None',
  no_restriction: 'None'
}

const sameSiteFirefoxMap = {
  lax: 'Lax',
  strict: 'Strict',
  no_restriction: 'None'
}

const normalizeChromeCookie = rawCookie => {
  if (!rawCookie.name || !rawCookie.value) {
    return null
  }

  const normalized = {
    name: rawCookie.name,
    value: rawCookie.value,
    path: rawCookie.path || '/',
    httpOnly: Boolean(rawCookie.httpOnly),
    secure: Boolean(rawCookie.secure)
  }

  if (rawCookie.domain) {
    normalized.domain = rawCookie.domain
  } else if (rawCookie.url) {
    try {
      normalized.url = new URL(rawCookie.url).toString()
    } catch (err) {
      return null
    }
  }

  const expires = rawCookie.expires ?? rawCookie.expirationDate
  const numericExpires = typeof expires === 'string' ? Number.parseFloat(expires) : expires
  if (typeof numericExpires === 'number' && Number.isFinite(numericExpires)) {
    normalized.expires = Math.trunc(numericExpires)
  }

  if (rawCookie.sameSite) {
    const mapped = sameSiteChromeMap[String(rawCookie.sameSite).toLowerCase()]
    if (mapped) {
      normalized.sameSite = mapped
    }
  }

  return normalized
}

const mapFirefoxCookieToPuppeteer = rawCookie => {
  const rawHost = rawCookie['Host raw'] || ''

  const strippedHost = rawHost
    .replace(/^https?:\/\//i, '')
    .replace(/\/$/, '')
    .replace(/^\./, '')
    .trim()

  if (!rawCookie['Name raw'] || !rawCookie['Content raw'] || !strippedHost) {
    return null
  }

  const expires = Number.parseFloat(rawCookie['Expires raw'])

  return {
    name: rawCookie['Name raw'],
    value: rawCookie['Content raw'],
    domain: strippedHost,
    path: rawCookie['Path raw'] || '/',
    httpOnly: rawCookie['HTTP only raw'] === 'true',
    secure:
      rawCookie['Send for raw'] === 'true' || /encrypted/i.test(rawCookie['Send for'] || ''),
    sameSite: sameSiteFirefoxMap[rawCookie['SameSite raw']] || undefined,
    expires: Number.isFinite(expires) ? Math.trunc(expires) : undefined
  }
}

const loadCookiesFromFile = async (filePath = 'cookie.json') => {
  const raw = await readFile(filePath, 'utf-8')
  const parsed = JSON.parse(raw)

  const cookies = parsed
    .map(entry => normalizeChromeCookie(entry) || mapFirefoxCookieToPuppeteer(entry))
    .filter(Boolean)

  if (cookies.length === 0) {
    throw new Error(`${filePath} did not contain any usable cookies`)
  }

  return cookies
}

module.exports = {
  loadCookiesFromFile
}
