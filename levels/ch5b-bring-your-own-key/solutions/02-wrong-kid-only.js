// Wrong: the read asks the vault for the envelope's kid and nothing else. The kid is plain text that anyone with write
// access to Redis can choose: Mukul seals a contact with Gomti's key, names c-06-k1, stores it under Sahyadri, and
// this code fetches Gomti's key and serves the forgery as a Sahyadri contact.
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

export async function saveContact({ redis, db }, collegeId, userId, contact) {
  const keyName = `contact:${collegeId}:${userId}`;
  const { rows } = await db.query("SELECT kid, secret FROM vault.keys WHERE owner = $1 AND state = 'active'", [collegeId]);
  if (rows.length !== 1) throw new Error(`the vault has no active key for ${collegeId}`);
  await redis.set(keyName, seal(JSON.stringify(contact), rows[0].kid, rows[0].secret, keyName));
  return rows[0].kid;
}

export async function readContact({ redis, db }, collegeId, userId) {
  const keyName = `contact:${collegeId}:${userId}`;
  const envelope = await redis.get(keyName);
  if (envelope === null) return null;
  const kid = envelope.split('.')[1];
  const { rows } = await db.query(
    "SELECT secret FROM vault.keys WHERE kid = $1 AND state <> 'revoked'",
    [kid],
  );
  if (rows.length !== 1) throw new Error(`the vault will not open ${kid} for ${collegeId}`);
  return JSON.parse(open(envelope, rows[0].secret, keyName));
}

export default saveContact;
