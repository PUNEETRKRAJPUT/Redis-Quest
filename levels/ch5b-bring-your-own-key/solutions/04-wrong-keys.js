// Wrong: the right 251 keys, found with KEYS contact:<college>:*: one command that walks the whole keyspace while every
// other client waits. INFO commandstats shows cmdstat_keys.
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

export async function readContact({ redis, db }, collegeId, userId) {
  const keyName = `contact:${collegeId}:${userId}`;
  const envelope = await redis.get(keyName);
  if (envelope === null) return null;
  return JSON.parse(open(envelope, await keyFor(db, collegeId, envelope.split('.')[1]), keyName));
}

export async function forgetCollege({ redis }, collegeId) {
  let removed = 0;
  const keys = await redis.keys(`contact:${collegeId}:*`);
  if (keys.length > 0) removed += await redis.unlink(keys);
  return removed;
}

export default forgetCollege;
