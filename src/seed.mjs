import { randomBytes, scryptSync } from 'node:crypto';
import { transaction } from './database.mjs';

const factories = [
  ['loom-form', 'Loom & Form', 'Vietnam'],
  ['kinetic-audio', 'Kinetic Audio Works', 'China'],
  ['kiln-and-clay', 'Kiln & Clay Studio', 'Thailand'],
  ['fieldwork-canvas', 'Fieldwork Canvas', 'Philippines']
];

const products = [
  ['linen-throw', 'loom-form', 'LF-100', 'Sapa Linen Throw', 'A textured linen throw with woven olive stripes, finished with a hand-twisted fringe. Made in Da Nang.', 'Home & Living', 'throw', 1800, 4400, 3600, 5, 3200, 82, 4.9],
  ['orbit-speaker', 'kinetic-audio', 'KA-210', 'Orbit Portable Speaker', 'A compact fabric-grille speaker with a carry loop, USB-C charging and Bluetooth connectivity. Assembled in Shenzhen.', 'Electronics', 'speaker', 2520, 6900, 5600, 5, 4900, 61, 4.8],
  ['ceramic-cups', 'kiln-and-clay', 'KC-300', 'Dune Ceramic Cup Set', 'Two hand-glazed stoneware cups and matching saucers. Fired in small batches in Chiang Mai.', 'Kitchen & Dining', 'cups', 1230, 3200, 2600, 6, 2400, 44, 4.9],
  ['canvas-pack', 'fieldwork-canvas', 'FC-410', 'Rover Canvas Daypack', 'A waxed canvas roll-top bag with a padded sleeve and adjustable straps. Cut and sewn in Cebu.', 'Bags & Travel', 'pack', 1950, 5800, 4800, 4, 4200, 47, 4.7],
  ['woven-market-tote', 'fieldwork-canvas', 'FC-411', 'Woven Market Tote', 'A sturdy everyday tote with reinforced handles and a roomy cotton-lined interior.', 'Bags & Travel', 'pack', 780, 2400, 1950, 5, 1800, 68, 4.6],
  ['coastal-crossbody', 'fieldwork-canvas', 'FC-412', 'Coastal Crossbody Bag', 'A lightweight canvas crossbody with an adjustable strap and secure inner pocket.', 'Bags & Travel', 'pack', 920, 2900, 2350, 5, 2100, 54, 4.7],
  ['weekender-pouch', 'fieldwork-canvas', 'FC-413', 'Canvas Weekender Pouch', 'A compact zip pouch for travel essentials, cut from durable reclaimed canvas.', 'Bags & Travel', 'pack', 460, 1500, 1200, 6, 1050, 91, 4.5],
  ['clay-serving-bowl', 'kiln-and-clay', 'KC-301', 'Sandstone Serving Bowl', 'A hand-thrown stoneware bowl with a soft sand glaze, made for shared meals.', 'Kitchen & Dining', 'cups', 980, 2800, 2250, 4, 2050, 38, 4.8],
  ['tea-cup-pair', 'kiln-and-clay', 'KC-302', 'Palm Tea Cup Pair', 'Two small, hand-glazed cups with a comfortable shape for tea or espresso.', 'Kitchen & Dining', 'cups', 690, 2100, 1700, 6, 1550, 72, 4.7],
  ['ceramic-oil-bottle', 'kiln-and-clay', 'KC-303', 'Olive Oil Pourer', 'A glazed ceramic bottle with a fitted pour spout for oils and dressings.', 'Kitchen & Dining', 'cups', 840, 2600, 2100, 4, 1900, 35, 4.6],
  ['stoneware-planter', 'kiln-and-clay', 'KC-304', 'Riverstone Planter', 'A small-batch stoneware planter with a drainage hole and matching saucer.', 'Home & Living', 'cups', 760, 2300, 1850, 5, 1650, 42, 4.8],
  ['indigo-cushion-cover', 'loom-form', 'LF-101', 'Indigo Loom Cushion Cover', 'A handwoven cotton cushion cover with a deep indigo geometric pattern.', 'Home & Living', 'throw', 920, 2900, 2350, 5, 2100, 48, 4.8],
  ['bamboo-table-runner', 'loom-form', 'LF-102', 'Bamboo Table Runner', 'A natural-fiber table runner with a subtle striped weave and finished edges.', 'Home & Living', 'throw', 680, 2200, 1750, 5, 1550, 57, 4.6],
  ['soft-knit-scarf', 'loom-form', 'LF-103', 'Soft Knit Scarf', 'A breathable cotton scarf in a muted earth tone, woven in small batches.', 'Clothing & Accessories', 'throw', 740, 2400, 1950, 5, 1750, 63, 4.7],
  ['woven-wall-hanging', 'loom-form', 'LF-104', 'Desert Weave Wall Hanging', 'A textured wall accent made with natural cotton yarn and wooden dowel.', 'Home & Living', 'throw', 1100, 3400, 2750, 3, 2450, 21, 4.9],
  ['pocket-bluetooth-speaker', 'kinetic-audio', 'KA-211', 'Pocket Bluetooth Speaker', 'A compact wireless speaker with a woven grille and USB-C charging.', 'Electronics', 'speaker', 1780, 5200, 4200, 4, 3800, 46, 4.6],
  ['studio-headphones', 'kinetic-audio', 'KA-212', 'Studio Wireless Headphones', 'Comfortable over-ear headphones with cushioned cups and fold-flat hinges.', 'Electronics', 'speaker', 2850, 7900, 6400, 3, 5700, 29, 4.8],
  ['desk-lamp', 'kinetic-audio', 'KA-213', 'Arc USB Desk Lamp', 'A dimmable task lamp with a compact base and warm adjustable light.', 'Home & Living', 'speaker', 1240, 3600, 2900, 4, 2600, 33, 4.5],
  ['portable-charger', 'kinetic-audio', 'KA-214', 'Trail Portable Charger', 'A slim USB-C power bank designed for a day out or a daily commute.', 'Electronics', 'speaker', 1480, 4300, 3500, 4, 3150, 52, 4.6],
  ['woven-coaster-set', 'fieldwork-canvas', 'FC-414', 'Woven Coaster Set', 'A set of four tightly woven coasters made from leftover cotton canvas.', 'Kitchen & Dining', 'pack', 250, 850, 680, 8, 620, 104, 4.5],
  ['linen-apron', 'loom-form', 'LF-105', 'Everyday Linen Apron', 'A cross-back linen apron with deep pockets and adjustable ties.', 'Kitchen & Dining', 'throw', 1050, 3200, 2600, 4, 2350, 37, 4.8],
  ['travel-mug', 'kiln-and-clay', 'KC-305', 'Clay Travel Mug', 'A handmade stoneware travel mug with a snug cork sleeve and lid.', 'Kitchen & Dining', 'cups', 880, 2700, 2200, 4, 1950, 31, 4.7],
  ['folding-laptop-stand', 'kinetic-audio', 'KA-215', 'Foldaway Laptop Stand', 'A lightweight adjustable stand that folds flat for work on the move.', 'Electronics', 'speaker', 1350, 3900, 3150, 4, 2800, 41, 4.6],
  ['woven-bath-mat', 'loom-form', 'LF-106', 'Woven Bath Mat', 'A thick cotton bath mat with a low-profile weave and soft natural finish.', 'Home & Living', 'throw', 890, 2700, 2200, 4, 1950, 34, 4.7]
];

const additionalProducts = [
  ['stoneware-incense-holder', 'kiln-and-clay', 'KC-306', 'Stoneware Incense Holder', 'A small hand-glazed holder with a shallow ash-catching dish.', 'Home & Living', 'cups', 380, 1200, 950, 6, 850, 56, 4.6],
  ['linen-napkin-set', 'loom-form', 'LF-107', 'Linen Napkin Set', 'A set of four soft linen napkins with a simple stitched edge.', 'Kitchen & Dining', 'throw', 620, 1900, 1550, 5, 1400, 45, 4.8],
  ['weekend-wash-bag', 'fieldwork-canvas', 'FC-415', 'Weekend Wash Bag', 'A compact lined canvas wash bag with a water-resistant interior pocket.', 'Bags & Travel', 'pack', 720, 2200, 1800, 5, 1600, 39, 4.6],
  ['clip-on-reading-light', 'kinetic-audio', 'KA-216', 'Clip-on Reading Light', 'A rechargeable reading light with three brightness settings and a flexible neck.', 'Electronics', 'speaker', 540, 1700, 1350, 6, 1200, 74, 4.5],
  ['wireless-keyboard', 'kinetic-audio', 'KA-217', 'Compact Wireless Keyboard', 'A low-profile wireless keyboard sized for a tidy desk or travel bag.', 'Electronics', 'speaker', 1620, 4700, 3800, 4, 3450, 26, 4.7],
  ['ceramic-butter-dish', 'kiln-and-clay', 'KC-307', 'Glazed Butter Dish', 'A lidded stoneware butter dish with a softly speckled cream glaze.', 'Kitchen & Dining', 'cups', 710, 2200, 1800, 4, 1600, 28, 4.8]
];

export function seedDemo(db, { localTestAccount } = {}) {
  const localTestAccounts = [
    { id: 'local-test-shopper', email: process.env.WSS_LOCAL_TEST_EMAIL ?? 'shopper@local.test',
      password: process.env.WSS_LOCAL_TEST_PASSWORD ?? 'local-demo-shopper-password-2026',
      name: 'Local Test Shopper', role: 'CONSUMER' },
    { id: 'local-test-seller', email: process.env.WSS_LOCAL_SELLER_EMAIL ?? 'seller@local.test',
      password: process.env.WSS_LOCAL_SELLER_PASSWORD ?? 'local-demo-seller-password-2026',
      name: 'Local Test Manufacturer', role: 'MANUFACTURER', manufacturerId: 'loom-form' },
    { id: 'local-test-freight', email: process.env.WSS_LOCAL_FREIGHT_EMAIL ?? 'freight@local.test',
      password: process.env.WSS_LOCAL_FREIGHT_PASSWORD ?? 'local-demo-freight-password-2026',
      name: 'Local Test Freight', role: 'FREIGHT_PARTNER', freightPartnerId: 'local-test-carrier' },
    { id: 'local-test-admin', email: process.env.WSS_LOCAL_ADMIN_EMAIL ?? 'admin@local.test',
      password: process.env.WSS_LOCAL_ADMIN_PASSWORD ?? 'local-demo-admin-password-2026',
      name: 'Local Test Administrator', role: 'ADMIN' }
  ];
  if (localTestAccount) Object.assign(localTestAccounts[0], {
    email: localTestAccount.localTestEmail, password: localTestAccount.localTestPassword
  });
  for (const account of localTestAccounts) {
    account.email = typeof account.email === 'string' ? account.email.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(account.email)
      || typeof account.password !== 'string' || account.password.length < 15 || account.password.length > 128) {
      throw new Error(`Set a valid email and a 15–128 character password for ${account.id}.`);
    }
    if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(account.id)) {
      const salt = randomBytes(16);
      account.passwordHash = `scrypt-v2:${salt.toString('hex')}:${scryptSync(account.password, salt, 64,
        { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }).toString('hex')}`;
    }
  }
  transaction(db, () => {
    db.prepare('CREATE TABLE IF NOT EXISTS demo_seed (version INTEGER PRIMARY KEY) STRICT').run();
    if (!db.prepare('SELECT 1 FROM demo_seed WHERE version = 1').get()) {
    const factory = db.prepare(`INSERT INTO manufacturers(id,name,country,verified)
      VALUES (?,?,?,1) ON CONFLICT(id) DO NOTHING`);
    for (const row of factories) factory.run(...row);
    const product = db.prepare(`INSERT INTO products(id,manufacturer_id,sku,title,description,category,image_url,
      unit_cost_cents,retail_price_cents,wholesale_price_cents,wholesale_min,group_price_cents,
      quantity_available,rating,featured,active) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,1)
      ON CONFLICT(id) DO NOTHING`);
    for (const [id, manufacturer, sku, title, description, category, image, ...rest] of products) {
      product.run(id, manufacturer, sku, title, description, category, `/images/${image}.jpg`, ...rest);
    }
    const pool = db.prepare(`INSERT INTO pools(id,product_id,title,description,target_quantity,committed_quantity,ends_at)
      VALUES (?,?,?,?,?,0,?) ON CONFLICT(id) DO NOTHING`);
    const deadline = days => new Date(Date.now() + days * 86400000).toISOString();
    pool.run('linen-circle', 'linen-throw', 'Linen for the long weekend', 'Buy together to unlock the community price on the Sapa Linen Throw.', 12, deadline(6));
    pool.run('orbit-circle', 'orbit-speaker', 'Sounds like a good deal', 'Join the Orbit pool to save on a factory-direct portable speaker.', 18, deadline(9));
    pool.run('dune-circle', 'ceramic-cups', 'A better coffee break', 'Pool your order for a pair of cups from Kiln & Clay Studio.', 10, deadline(12));

    const user = db.prepare(`INSERT INTO users(id,email,name,password_hash,role,manufacturer_id,freight_partner_id)
      VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING`);
    const demoPassword = () => `${randomBytes(16).toString('hex')}:${randomBytes(64).toString('hex')}`;
    user.run('demo-consumer', 'shopper@demo.invalid', 'Demo Shopper', demoPassword(), 'CONSUMER', null, null);
    user.run('demo-manufacturer', 'seller@demo.invalid', 'Loom & Form', demoPassword(), 'MANUFACTURER', 'loom-form', null);
    user.run('demo-freight', 'freight@demo.invalid', 'Demo Freight', demoPassword(), 'FREIGHT_PARTNER', null, 'demo-carrier');
    user.run('demo-admin', 'admin@demo.invalid', 'Demo Administrator', demoPassword(), 'ADMIN', null, null);
    db.prepare('INSERT INTO demo_seed(version) VALUES (1)').run();
    }
    if (!db.prepare('SELECT 1 FROM demo_seed WHERE version = 2').get()) {
      const factory = db.prepare(`INSERT INTO manufacturers(id,name,country,verified)
        VALUES (?,?,?,1) ON CONFLICT(id) DO NOTHING`);
      for (const row of factories) factory.run(...row);
      const product = db.prepare(`INSERT INTO products(id,manufacturer_id,sku,title,description,category,image_url,
        unit_cost_cents,retail_price_cents,wholesale_price_cents,wholesale_min,group_price_cents,
        quantity_available,rating,featured,active) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,1)
        ON CONFLICT(id) DO NOTHING`);
      for (const [id, manufacturer, sku, title, description, category, image, ...rest] of products) {
        product.run(id, manufacturer, sku, title, description, category, `/images/${image}.jpg`, ...rest);
      }
      db.prepare('INSERT INTO demo_seed(version) VALUES (2)').run();
    }
    if (!db.prepare('SELECT 1 FROM demo_seed WHERE version = 3').get()) {
      const product = db.prepare(`INSERT INTO products(id,manufacturer_id,sku,title,description,category,image_url,
        unit_cost_cents,retail_price_cents,wholesale_price_cents,wholesale_min,group_price_cents,
        quantity_available,rating,featured,active) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,1)
        ON CONFLICT(id) DO NOTHING`);
      for (const [id, manufacturer, sku, title, description, category, image, ...rest] of additionalProducts) {
        product.run(id, manufacturer, sku, title, description, category, `/images/${image}.jpg`, ...rest);
      }
      db.prepare('INSERT INTO demo_seed(version) VALUES (3)').run();
    }
    const localUser = db.prepare(`INSERT INTO users(id,email,name,password_hash,role,manufacturer_id,freight_partner_id)
      VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING`);
    for (const account of localTestAccounts) {
      if (account.passwordHash) localUser.run(account.id, account.email, account.name, account.passwordHash,
        account.role, account.manufacturerId ?? null, account.freightPartnerId ?? null);
    }
  });
}
