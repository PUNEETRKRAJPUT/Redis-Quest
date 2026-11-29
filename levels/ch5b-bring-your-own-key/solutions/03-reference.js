// Reference: rotation without downtime. Writes already use the active key and reads go by the envelope's kid, so old
// and new envelopes live side by side; this sweep moves what is left. SCAN walks only this college's contacts, a page
// at a time. Each envelope still on an old kid is opened with that key, sealed with the active one, and written back
// with SET ... IFEQ <the envelope read>: if the student saved a new number in between, Redis writes nothing and the new
// number (already sealed with the active key) stays. Envelopes already on the active key are skipped, so a second run
// writes nothing. One vault query for the active key, one per old kid met.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

function seal(text, kid, secret, keyName) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(secret, 'base64'), iv);
  cipher.setAAD(Buffer.from(keyName));
  const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', kid, iv.toString('base64url'), tag.toString('base64url'), body.toString('base64url')].join('.');
}

function open(envelope, secret, keyName) {
  const [version, , iv, tag, body] = envelope.split('.');
  if (version !== 'v1') throw new Error(`not an envelope this code knows: ${version}`);
  const decipher = createDecipheriv('aes-256-gcm', Buffer.from(secret, 'base64'), Buffer.from(iv, 'base64url'));
  decipher.setAAD(Buffer.from(keyName));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]).toString('utf8');
}

async function activeKey(db, owner) {
  const { rows } = await db.query("SELECT kid, secret FROM vault.keys WHERE owner = $1 AND state = 'active'", [owner]);
  if (rows.length !== 1) throw new Error(`the vault has no active key for ${owner}`);
  return rows[0];
}

async function keyFor(db, owner, kid) {
  const { rows } = await db.query(
    "SELECT secret FROM vault.keys WHERE owner = $1 AND kid = $2 AND state <> 'revoked'",
    [owner, kid],
  );
  if (rows.length !== 1) throw new Error(`the vault will not open ${kid} for ${owner}`);
  return rows[0].secret;
}

export async function saveContact({ redis, db }, collegeId, userId, contact) {
  const keyName = `contact:${collegeId}:${userId}`;
  const { kid, secret } = await activeKey(db, collegeId);
  await redis.set(keyName, seal(JSON.stringify(contact), kid, secret, keyName));
  return kid;
}

export async function readContact({ redis, db }, collegeId, userId) {
  const keyName = `contact:${collegeId}:${userId}`;
  const envelope = await redis.get(keyName);
  if (envelope === null) return null;
  return JSON.parse(open(envelope, await keyFor(db, collegeId, envelope.split('.')[1]), keyName));
}

export async function rotateKeys({ redis, db }, collegeId) {
  const active = await activeKey(db, collegeId);
  const oldSecrets = new Map();
  let resealed = 0;
  let cursor = '0';
  do {
    const page = await redis.scan(cursor, { MATCH: `contact:${collegeId}:*`, COUNT: 100 });
    cursor = String(page.cursor);
    for (const keyName of page.keys) {
      const envelope = await redis.get(keyName);
      if (envelope === null || !envelope.startsWith('v1.')) continue; // gone, or not sealed by this code
      const kid = envelope.split('.')[1];
      if (kid === active.kid) continue; // already on the active key (SCAN may also hand us a key twice)
      if (!oldSecrets.has(kid)) oldSecrets.set(kid, await keyFor(db, collegeId, kid));
      const next = seal(open(envelope, oldSecrets.get(kid), keyName), active.kid, active.secret, keyName);
      const reply = await redis.sendCommand(['SET', keyName, next, 'IFEQ', envelope]);
      if (reply === 'OK') resealed += 1; // null: someone saved a new value meanwhile, sealed with the active key
    }
  } while (cursor !== '0');
  return resealed;
}

export default rotateKeys;
