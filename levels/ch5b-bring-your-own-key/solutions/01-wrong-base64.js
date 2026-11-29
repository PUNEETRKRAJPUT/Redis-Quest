// Wrong: base64 looks scrambled and is not encryption. Anyone with a copy runs one decode and reads the number; there
// is no key involved at all. Shaped like an envelope, it still holds the contact in a reversible spelling.
export async function saveContact({ redis }, collegeId, userId, contact) {
  const body = Buffer.from(JSON.stringify(contact)).toString('base64url');
  await redis.set(`contact:${collegeId}:${userId}`, `v1.app-k1.AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA.${body}`);
  return 'app-k1';
}

export async function readContact({ redis }, collegeId, userId) {
  const raw = await redis.get(`contact:${collegeId}:${userId}`);
  if (raw === null) return null;
  return JSON.parse(Buffer.from(raw.split('.')[4], 'base64url').toString('utf8'));
}

export default saveContact;
