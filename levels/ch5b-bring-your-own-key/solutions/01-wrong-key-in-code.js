// Wrong: real encryption with a key written into the code. That key is in git, on every laptop and in every image,
// and it is not the vault's: the contact the migration sealed with app-k1 does not open with it. Calling it "app-k1"
// in the envelope does not make it so.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const KEY = createHash('sha256').update('our hostel wifi password').digest();

function seal(text, keyName) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', KEY, iv);
  cipher.setAAD(Buffer.from(keyName));
  const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return ['v1', 'app-k1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), body.toString('base64url')].join('.');
}

function open(envelope, keyName) {
  const [, , iv, tag, body] = envelope.split('.');
  const decipher = createDecipheriv('aes-256-gcm', KEY, Buffer.from(iv, 'base64url'));
  decipher.setAAD(Buffer.from(keyName));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]).toString('utf8');
}

export async function saveContact({ redis }, collegeId, userId, contact) {
  const keyName = `contact:${collegeId}:${userId}`;
  await redis.set(keyName, seal(JSON.stringify(contact), keyName));
  return 'app-k1';
}

export async function readContact({ redis }, collegeId, userId) {
  const keyName = `contact:${collegeId}:${userId}`;
  const envelope = await redis.get(keyName);
  return envelope === null ? null : JSON.parse(open(envelope, keyName));
}

export default saveContact;
