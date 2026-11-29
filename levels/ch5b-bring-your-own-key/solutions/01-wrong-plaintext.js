// Wrong: the app as it was. The JSON goes into Redis as it is, so GET, the replica and every copy of dump.rdb show the
// phone number. It round-trips perfectly, which is exactly why nobody noticed. It also cannot open a sealed contact.
export async function saveContact({ redis }, collegeId, userId, contact) {
  await redis.set(`contact:${collegeId}:${userId}`, JSON.stringify(contact));
  return 'app-k1';
}

export async function readContact({ redis }, collegeId, userId) {
  const raw = await redis.get(`contact:${collegeId}:${userId}`);
  return raw === null ? null : JSON.parse(raw);
}

export default saveContact;
