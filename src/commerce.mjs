import { createHash, randomUUID } from 'node:crypto'
import { asDataStore } from './data-store.mjs'
import { HttpError } from './http-error.mjs'

export { transaction } from './database.mjs'

const ISO_NOW = () => new Date().toISOString()
const PUBLIC_PRODUCTS = 'p.active = TRUE AND m.verified = TRUE'
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const PRICES = {
  featured: 'p.featured DESC',
  'price-low': 'p.retail_price_cents ASC',
  'price-asc': 'p.retail_price_cents ASC',
  'price-high': 'p.retail_price_cents DESC',
  'price-desc': 'p.retail_price_cents DESC',
  rating: 'p.rating DESC',
  name: 'lower(p.title) ASC',
}
const PRODUCT_SELECT = `
  SELECT p.*, m.name AS manufacturer_name, m.country, m.verified
  FROM products AS p
  JOIN manufacturers AS m ON p.manufacturer_id = m.id
`
const POOL_SELECT = `
  SELECT po.*, p.group_price_cents, p.quantity_available, p.image_url,
         m.name AS manufacturer_name, m.country
  FROM pools AS po
  JOIN products AS p ON po.product_id = p.id
  JOIN manufacturers AS m ON p.manufacturer_id = m.id
  WHERE ${PUBLIC_PRODUCTS}
`

export function recordEvent(db, type, aggregateId, payload, occurredAt = ISO_NOW()) {
  if (db.dialect === 'postgres') {
    return db.prepare('SELECT wss.record_outbox_event(?, ?, ?::jsonb)')
      .get(type, aggregateId, JSON.stringify(payload))
  }
  return db.prepare(`
    INSERT INTO event_outbox (id, event_type, aggregate_id, payload, occurred_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(randomUUID(), type, aggregateId, JSON.stringify(payload), occurredAt)
}

function safeInteger(value) {
  const number = Number(value)
  if (!Number.isSafeInteger(number)) throw new HttpError(500, 'The commerce value exceeds the supported range.')
  return number
}

export function allocateCommission(subtotalCents, commissionBps = 800) {
  if (!Number.isSafeInteger(subtotalCents) || subtotalCents < 0) {
    throw new RangeError('Subtotal must be a nonnegative integer in cents.')
  }
  if (!Number.isInteger(commissionBps) || commissionBps < 0 || commissionBps > 10000) {
    throw new RangeError('Commission must be between 0 and 10000 basis points.')
  }
  const commission = (BigInt(subtotalCents) * BigInt(commissionBps) + 5000n) / 10000n
  const shares = [
    { key: 'platformCents', weight: 50n },
    { key: 'cashbackCents', weight: 30n },
    { key: 'affiliateCents', weight: 10n },
    { key: 'communityCents', weight: 10n },
  ].map(({ key, weight }) => ({
    key,
    amount: commission * weight / 100n,
    remainder: commission * weight % 100n,
  }))
  let centsLeft = commission - shares.reduce((sum, share) => sum + share.amount, 0n)
  // Rank fractional remainders, with ties in the order listed in the proposal.
  shares.sort((left, right) => Number(right.remainder - left.remainder))
  for (const share of shares) {
    if (centsLeft === 0n) break
    share.amount += 1n
    centsLeft -= 1n
  }
  return {
    commissionCents: Number(commission),
    ...Object.fromEntries(shares.map(({ key, amount }) => [key, Number(amount)])),
  }
}

function toProduct(p) {
  return {
    id: p.id,
    sku: p.sku,
    title: p.title,
    description: p.description,
    category: p.category,
    manufacturerId: p.manufacturer_id,
    manufacturer: p.manufacturer_name,
    country: p.country,
    image: p.image_url,
    priceCents: p.retail_price_cents,
    wholesaleCents: p.wholesale_price_cents,
    wholesaleMin: p.wholesale_min,
    groupCents: p.group_price_cents,
    stock: p.quantity_available,
    rating: p.rating,
    verified: Boolean(p.verified),
    featured: Boolean(p.featured),
  }
}

function toPool(p) {
  return {
    id: p.id,
    productId: p.product_id,
    title: p.title,
    description: p.description,
    priceCents: p.group_price_cents,
    target: p.target_quantity,
    current: p.committed_quantity,
    status: p.status,
    endsAt: p.ends_at,
    stock: p.quantity_available,
    image: p.image_url,
    manufacturer: p.manufacturer_name,
    country: p.country,
  }
}

function toItem(item) {
  return {
    productId: item.product_id,
    manufacturerId: item.manufacturer_id,
    title: item.product_title,
    quantity: item.quantity,
    unitPriceCents: item.unit_price_cents,
    priceTier: item.price_tier,
    subtotalCents: item.subtotal_cents,
  }
}

function toShipment(shipment) {
  if (!shipment) return null
  return {
    id: shipment.id,
    freightPartnerId: shipment.freight_partner_id,
    regionCode: shipment.region_code,
    carrier: shipment.carrier,
    trackingNumber: shipment.tracking_number,
    status: shipment.status,
    estimatedDelivery: shipment.estimated_delivery,
    updatedAt: shipment.updated_at,
  }
}

function requiredText(value, label, limit) {
  const normalized = typeof value === 'string' ? value.trim() : ''
  if (!normalized || normalized.length > limit || /[\x00-\x1f\x7f]/u.test(normalized)) {
    throw new HttpError(400, `${label} must have 1 to ${limit} characters.`, 'INVALID_CHECKOUT')
  }
  return normalized
}

function normalizeCheckout(body, postgres) {
  if (!Array.isArray(body?.items) || body.items.length < 1 || body.items.length > 50) {
    throw new HttpError(400, 'Choose between 1 and 50 products.', 'INVALID_CART')
  }
  const lines = new Map()
  for (const item of body.items) {
    let productId = requiredText(item?.productId, 'Product ID', 128)
    let poolId = item.poolId == null ? null : requiredText(item.poolId, 'Pool ID', 128)
    if (postgres) {
      if (!UUID.test(productId)) throw new HttpError(404, 'A product in your cart is unavailable.', 'PRODUCT_NOT_FOUND')
      if (poolId !== null && !UUID.test(poolId)) throw new HttpError(404, 'Community pool not found.', 'POOL_NOT_FOUND')
      productId = productId.toLowerCase()
      poolId = poolId?.toLowerCase() ?? null
    }
    const quantity = item.quantity
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10000) {
      throw new HttpError(400, 'Each quantity must be between 1 and 10000.', 'INVALID_CART')
    }
    const previous = lines.get(productId)
    if (previous) {
      if (previous.poolId !== poolId || previous.quantity + quantity > 10000) {
        throw new HttpError(400, 'Choose a single price tier and up to 10000 units per product.', 'INVALID_CART')
      }
      previous.quantity += quantity
    } else {
      lines.set(productId, { productId, quantity, poolId })
    }
  }
  const items = [...lines.values()].sort((a, b) => a.productId.localeCompare(b.productId))
  if (items.length > 1 && items.some(item => item.poolId)) {
    throw new HttpError(400, 'Community pool orders require a separate checkout.', 'INVALID_CART')
  }
  const shipping = {
    name: requiredText(body.shipping?.name, 'Name', 120),
    address: requiredText(body.shipping?.address, 'Address', 200),
    city: requiredText(body.shipping?.city, 'City', 100),
    postalCode: requiredText(body.shipping?.postalCode, 'Postal code', 30),
    country: requiredText(body.shipping?.country, 'Country', 100),
  }
  const referralCode = body.referralCode
    ? requiredText(body.referralCode, 'Referral code', 80).toUpperCase()
    : null
  const idempotencyKey = requiredText(body.idempotencyKey, 'Checkout reference', 128)
  const requestHash = createHash('sha256').update(JSON.stringify({ items, shipping, referralCode })).digest('hex')
  return { items, shipping, referralCode, idempotencyKey, requestHash }
}

export function createCommerce(database, { commissionBps = 800 } = {}) {
  const db = asDataStore(database)
  const postgres = db.dialect === 'postgres'
  const productSortTie = postgres ? 'p.created_at, p.id' : 'p.rowid'
  const orderSortTie = postgres ? 'id DESC' : 'rowid DESC'
  allocateCommission(0, commissionBps)

  async function expirePools(now = ISO_NOW()) {
    const deadline = postgres ? 'ends_at <= ?' : 'julianday(ends_at) <= julianday(?)'
    const expired = `SELECT id FROM pools WHERE status = 'OPEN' AND ${deadline}`
    if (!(await db.prepare(`${expired} LIMIT 1`).get(now))) return 0
    return db.transaction(async () => {
      const overdue = await db.prepare(expired).all(now)
      for (const { id } of overdue) {
        const orders = await db.prepare("SELECT id FROM orders WHERE pool_id = ? AND status = 'PENDING'").all(id)
        let restoredQuantity = 0
        for (const order of orders) {
          const items = await db.prepare('SELECT product_id, quantity FROM order_items WHERE order_id = ?').all(order.id)
          for (const item of items) {
            await db.prepare('UPDATE products SET quantity_available = quantity_available + ? WHERE id = ?')
              .run(item.quantity, item.product_id)
            restoredQuantity += item.quantity
          }
          await db.prepare("UPDATE orders SET status = 'CANCELLED', updated_at = ? WHERE id = ?").run(now, order.id)
          await recordEvent(db, 'order.cancelled', order.id, { orderId: order.id, reason: 'POOL_EXPIRED' }, now)
        }
        await db.prepare("UPDATE pools SET status = 'EXPIRED', committed_quantity = committed_quantity - ? WHERE id = ?")
          .run(restoredQuantity, id)
        await recordEvent(db, 'pool.expired', id, { poolId: id, cancelledOrders: orders.length }, now)
      }
      return overdue.length
    })
  }

  async function hydrateOrder(row) {
    const items = await db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY product_title').all(row.id)
    const shipment = await db.prepare('SELECT * FROM shipments WHERE order_id = ?').get(row.id)
    return {
      id: row.id,
      status: row.status,
      poolId: row.pool_id,
      currency: row.currency,
      subtotalCents: row.subtotal_cents,
      commissionBps: row.commission_bps,
      commissionCents: row.commission_cents,
      platformCents: row.platform_cents,
      cashbackCents: row.cashback_cents,
      affiliateCents: row.affiliate_cents,
      communityCents: row.community_cents,
      shipping: {
        name: row.shipping_name,
        address: row.shipping_address,
        city: row.shipping_city,
        postalCode: row.shipping_postal_code,
        country: row.shipping_country,
      },
      items: items.map(toItem),
      shipment: toShipment(shipment),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  async function order(userId, id) {
    await expirePools()
    const row = postgres && !UUID.test(id)
      ? null : await db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(id, userId)
    if (!row) throw new HttpError(404, 'Order not found.', 'ORDER_NOT_FOUND')
    return hydrateOrder(row)
  }

  async function checkout(userId, body) {
    const request = normalizeCheckout(body, postgres)
    const now = ISO_NOW()
    await expirePools(now)
    return db.transaction(async () => {
      const existing = await db.prepare('SELECT * FROM orders WHERE user_id = ? AND idempotency_key = ?')
        .get(userId, request.idempotencyKey)
      if (existing) {
        if (existing.request_hash !== request.requestHash) {
          throw new HttpError(409, 'This checkout reference already belongs to another cart.', 'CHECKOUT_CONFLICT')
        }
        return hydrateOrder(existing)
      }

      if (request.referralCode) {
        const referrer = await db.prepare('SELECT referrer_id AS id FROM affiliate_codes WHERE code = ?').get(request.referralCode)
        if (!referrer || referrer.id === userId) {
          throw new HttpError(422, 'Enter a referral code from another account.', 'INVALID_REFERRAL')
        }
      }

      const poolId = request.items[0].poolId
      const pool = poolId ? await db.prepare('SELECT * FROM pools WHERE id = ?').get(poolId) : null
      if (poolId && (!pool || pool.product_id !== request.items[0].productId)) {
        throw new HttpError(404, 'Community pool not found.', 'POOL_NOT_FOUND')
      }
      if (pool && (pool.status !== 'OPEN' || new Date(pool.ends_at).valueOf() <= Date.now())) {
        throw new HttpError(409, 'This community pool has closed.', 'POOL_CLOSED')
      }
      if (pool && request.items[0].quantity > pool.target_quantity - pool.committed_quantity) {
        throw new HttpError(409, 'Choose fewer units to match the remaining pool target.', 'POOL_CAPACITY')
      }
      const getProduct = db.prepare(`${PRODUCT_SELECT} WHERE p.id = ? AND ${PUBLIC_PRODUCTS}`)
      const reserve = db.prepare(`
        UPDATE products SET quantity_available = quantity_available - ?
        WHERE id = ? AND quantity_available >= ?
      `)
      const lines = []
      for (const item of request.items) {
        const product = await getProduct.get(item.productId)
        if (!product) throw new HttpError(404, 'A product in your cart is unavailable.', 'PRODUCT_NOT_FOUND')
        const reserved = await reserve.run(item.quantity, product.id, item.quantity)
        if (reserved.changes !== 1) {
          throw new HttpError(409, `Only ${product.quantity_available} units of ${product.title} are available.`, 'OUT_OF_STOCK')
        }
        let priceTier = 'RETAIL'
        let unitPriceCents = product.retail_price_cents
        if (pool) {
          priceTier = 'GROUP'
          unitPriceCents = product.group_price_cents
        } else if (item.quantity >= product.wholesale_min) {
          priceTier = 'WHOLESALE'
          unitPriceCents = product.wholesale_price_cents
        }
        await recordEvent(db, 'inventory.reserved', product.id, { productId: product.id, quantity: item.quantity }, now)
        lines.push({ product, quantity: item.quantity, unitPriceCents, priceTier })
      }
      const subtotalCents = lines.reduce((sum, line) => sum + line.unitPriceCents * line.quantity, 0)
      const allocation = allocateCommission(subtotalCents, commissionBps)
      const id = randomUUID()
      const status = pool ? 'PENDING' : 'PAID'
      await db.prepare(`
        INSERT INTO orders (
          id, user_id, pool_id, status, subtotal_cents, commission_bps, commission_cents,
          platform_cents, cashback_cents, affiliate_cents, community_cents, shipping_name,
          shipping_address, shipping_city, shipping_postal_code, shipping_country, referral_code,
          idempotency_key, request_hash, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, userId, poolId, status, subtotalCents, commissionBps, allocation.commissionCents,
        allocation.platformCents, allocation.cashbackCents, allocation.affiliateCents, allocation.communityCents,
        request.shipping.name, request.shipping.address, request.shipping.city, request.shipping.postalCode,
        request.shipping.country, request.referralCode, request.idempotencyKey, request.requestHash, now, now)
      const addLine = db.prepare(`
        INSERT INTO order_items (
          order_id, product_id, manufacturer_id, product_title, quantity,
          unit_price_cents, unit_cost_cents, price_tier
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      for (const { product, quantity, unitPriceCents, priceTier } of lines) {
        await addLine.run(id, product.id, product.manufacturer_id, product.title, quantity,
          unitPriceCents, product.unit_cost_cents, priceTier)
      }
      await recordEvent(db, 'order.created', id, { orderId: id, status, poolId }, now)
      if (pool) {
        const current = pool.committed_quantity + lines[0].quantity
        const funded = current === pool.target_quantity
        await db.prepare('UPDATE pools SET committed_quantity = ?, status = ? WHERE id = ?')
          .run(current, funded ? 'FUNDED' : 'OPEN', poolId)
        await recordEvent(db, 'pool.joined', poolId, { poolId, quantity: lines[0].quantity, current }, now)
        if (funded) {
          const pending = await db.prepare("SELECT id FROM orders WHERE pool_id = ? AND status = 'PENDING'").all(poolId)
          await db.prepare("UPDATE orders SET status = 'PAID', updated_at = ? WHERE pool_id = ? AND status = 'PENDING'")
            .run(now, poolId)
          await recordEvent(db, 'pool.funded', poolId, { poolId, current }, now)
          for (const { id: pendingId } of pending) {
            await recordEvent(db, 'order.paid', pendingId, { orderId: pendingId }, now)
          }
        }
      } else {
        await recordEvent(db, 'order.paid', id, { orderId: id }, now)
      }
      return hydrateOrder(await db.prepare('SELECT * FROM orders WHERE id = ?').get(id))
    })
  }

  async function catalog({ q, category, sort } = {}) {
    if ([q, category].some(value => typeof value === 'string' && value.includes('\0'))) {
      throw new HttpError(400, 'Enter a valid catalog search.', 'INVALID_SEARCH')
    }
    await expirePools()
    const where = [PUBLIC_PRODUCTS]
    const params = []
    if (typeof q === 'string' && q.trim()) {
      const pattern = `%${q.trim().slice(0, 120).replace(/[!%_]/g, '!$&')}%`
      where.push(`(lower(p.title) LIKE lower(?) ESCAPE '!' OR lower(p.description) LIKE lower(?) ESCAPE '!'
        OR lower(p.sku) LIKE lower(?) ESCAPE '!' OR lower(p.category) LIKE lower(?) ESCAPE '!'
        OR lower(m.name) LIKE lower(?) ESCAPE '!' OR lower(m.country) LIKE lower(?) ESCAPE '!')`)
      params.push(pattern, pattern, pattern, pattern, pattern, pattern)
    }
    if (typeof category === 'string' && category.trim() && category.trim().toLowerCase() !== 'all') {
      where.push('lower(p.category) = lower(?)')
      params.push(category.trim())
    }
    const orderBy = Object.hasOwn(PRICES, sort) ? PRICES[sort] : PRICES.featured
    const rows = await db.prepare(`${PRODUCT_SELECT} WHERE ${where.join(' AND ')}
      ORDER BY ${orderBy}, ${productSortTie}`).all(...params)
    return rows.map(toProduct)
  }

  async function product(id) {
    await expirePools()
    const row = postgres && !UUID.test(id)
      ? null : await db.prepare(`${PRODUCT_SELECT} WHERE p.id = ? AND ${PUBLIC_PRODUCTS}`).get(id)
    if (!row) throw new HttpError(404, 'Product not found.', 'PRODUCT_NOT_FOUND')
    return toProduct(row)
  }

  async function pools() {
    await expirePools()
    const rows = await db.prepare(`${POOL_SELECT}
      ORDER BY CASE po.status WHEN 'OPEN' THEN 1 WHEN 'FUNDED' THEN 2 ELSE 3 END, po.ends_at`).all()
    return rows.map(toPool)
  }

  async function createPool(actor, body) {
    const productId = requiredText(body.productId, 'Product ID', 128)
    const title = requiredText(body.title, 'Pool title', 120)
    const description = requiredText(body.description, 'Pool description', 600)
    const target = body.targetQuantity
    if (!Number.isInteger(target) || target < 2 || target > 10000) {
      throw new HttpError(422, 'Set a pool target between 2 and 10000 units.')
    }
    const endsAt = new Date(body.endsAt)
    const now = Date.now()
    if (!Number.isFinite(endsAt.valueOf()) || endsAt.valueOf() <= now || endsAt.valueOf() > now + 90 * 86400000) {
      throw new HttpError(422, 'Choose a close date within the next 90 days.')
    }
    if (actor.role !== 'MANUFACTURER' || (postgres && !UUID.test(productId))) {
      throw new HttpError(404, 'Product not found.')
    }
    await expirePools()
    return db.transaction(async () => {
      const product = await db.prepare(`${PRODUCT_SELECT} WHERE p.id = ? AND ${PUBLIC_PRODUCTS} AND m.id = ?`)
        .get(productId, actor.manufacturerId)
      if (!product) throw new HttpError(404, 'Product not found.')
      if (product.quantity_available < target) throw new HttpError(409, 'The pool target exceeds available stock.')
      if (product.group_price_cents >= product.retail_price_cents) throw new HttpError(422, 'Set a group price below the retail price first.')
      if (await db.prepare("SELECT 1 FROM pools WHERE product_id = ? AND status = 'OPEN'").get(productId)) {
        throw new HttpError(409, 'An open pool already exists for this product.')
      }
      const id = randomUUID()
      await db.prepare('INSERT INTO pools(id,product_id,title,description,target_quantity,ends_at) VALUES (?,?,?,?,?,?)')
        .run(id, productId, title, description, target, endsAt.toISOString())
      await recordEvent(db, 'pool.created', id, { poolId: id, productId: product.id, target })
      return toPool(await db.prepare(`${POOL_SELECT} AND po.id = ?`).get(id))
    })
  }

  async function orders(userId) {
    await expirePools()
    const rows = await db.prepare(`SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC, ${orderSortTie}`)
      .all(userId)
    return Promise.all(rows.map(hydrateOrder))
  }

  async function wallet(userId) {
    await expirePools()
    const rows = await db.prepare(`
      SELECT id AS "orderId", cashback_cents AS "amountCents", status, created_at AS "createdAt"
      FROM orders WHERE user_id = ? AND cashback_cents > 0 ORDER BY created_at DESC, ${orderSortTie}
    `).all(userId)
    const entries = rows.map(row => ({
      ...row,
      status: row.status === 'PENDING' ? 'PENDING' : row.status === 'CANCELLED' ? 'VOID' : 'AVAILABLE',
    }))
    return {
      currency: 'USD',
      availableCents: safeInteger(entries.filter(row => row.status === 'AVAILABLE')
        .reduce((sum, row) => sum + BigInt(row.amountCents), 0n)),
      pendingCents: safeInteger(entries.filter(row => row.status === 'PENDING')
        .reduce((sum, row) => sum + BigInt(row.amountCents), 0n)),
      entries,
    }
  }

  async function categories() {
    const rows = await db.prepare(`SELECT DISTINCT p.category FROM products p
      JOIN manufacturers m ON m.id = p.manufacturer_id WHERE ${PUBLIC_PRODUCTS}
      ORDER BY p.category`).all()
    return rows.map(row => row.category)
  }

  return { catalog, categories, product, pools, createPool, checkout, orders, order, wallet, expirePools }
}
