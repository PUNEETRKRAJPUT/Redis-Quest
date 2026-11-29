// Reference: seal in the app, before Redis. The contact is encrypted with AES-256-GCM under a key from the vault, and
// Redis stores only the envelope v1.<kid>.<iv>.<tag>.<ciphertext>. The Redis key name is the associated data, so an
// envelope copied to another user's key refuses to open. Reads take the kid from the envelope and ask the vault for
// that key, not for today's active one: that is what will let the key change later without breaking old contacts.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const OWNER = 'app';

function seal(text, kid, secret, keyName) {
  const iv = randomBytes(12); // fresh every time: reusing an IV with the same key breaks GCM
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

export async function saveContact({ redis, db }, collegeId, userId, contact) {
  const keyName = `contact:${collegeId}:${userId}`;
  const { rows } = await db.query("SELECT kid, secret FROM vault.keys WHERE owner = $1 AND state = 'active'", [OWNER]);
  if (rows.length !== 1) throw new Error(`the vault has no active key for ${OWNER}`);
  await redis.set(keyName, seal(JSON.stringify(contact), rows[0].kid, rows[0].secret, keyName));
  return rows[0].kid;
}

export async function readContact({ redis, db }, collegeId, userId) {
  const keyName = `contact:${collegeId}:${userId}`;
  const envelope = await redis.get(keyName);
  if (envelope === null) return null;
  const kid = envelope.split('.')[1];
  const { rows } = await db.query(
    "SELECT secret FROM vault.keys WHERE owner = $1 AND kid = $2 AND state <> 'revoked'",
    [OWNER, kid],
  );
  if (rows.length !== 1) throw new Error(`the vault will not open ${kid} for ${OWNER}`);
  return JSON.parse(open(envelope, rows[0].secret, keyName));
}

export default saveContact;
