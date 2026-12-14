import { createHash } from 'node:crypto';
import { z } from 'zod';
import { inspectHomesImportJson } from '../../shared/dist/import/homes-import-json.js';

export const homePartnerResolutionMaxBytes = 128 * 1024;
const maxSlots = 2000;
const partnerId = z.number().int().positive().max(2147483647);
const sourceRef = z.strictObject({ legacyOid: z.string().regex(/^[a-f0-9]{24}$/), slot: z.union([z.literal(1), z.literal(2)]) });
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const v1 = z.strictObject({
  version: z.literal(1),
  sourceSha256: digest,
  provenance: z.string().trim().min(1).max(200).regex(/^[^\p{Cc}\p{Cf}\p{Cs}]+$/u),
  identityGroups: z.array(z.strictObject({
    members: z.array(sourceRef).min(1).max(maxSlots), existingPartnerId: partnerId.optional(),
  })).max(maxSlots),
  nameClassifications: z.array(sourceRef.extend({ secondComponent: z.literal('lastName') })).max(maxSlots),
  distinct: z.array(z.strictObject({
    member: sourceRef, from: z.union([sourceRef, z.strictObject({ existingPartnerId: partnerId })]),
  })).max(maxSlots).optional(),
});
const schema = z.discriminatedUnion('version', [v1, v1.extend({
  version: z.literal(2),
  provenance: z.literal('project-owner-approved'),
  previousResolutionSha256: digest,
  ownerReviewSha256: digest,
})]);

export function sourceSlotKey({ legacyOid, slot }) {
  return `${legacyOid}/${slot}`;
}

export function existingPartnerKey(id) {
  return `partner:${id}`;
}

export function partnerPairKey(left, right) {
  return left < right ? `${left}|${right}` : `${right}|${left}`;
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

export function readHomePartnerResolutions(sourceBytes, resolutionBytes, { requireV2 = false } = {}) {
  const sourceSha256 = sha256(sourceBytes);
  const input = { sourceSha256, resolutionSha256: null, groups: new Map(), claimed: new Map(),
    surnameClassifications: new Set(), distinct: new Map() };
  if (resolutionBytes == null) return requireV2 ? { ...input, problem: 'INVALID_RESOLUTION_INPUT' } : input;
  if (!(typeof resolutionBytes === 'string' || ArrayBuffer.isView(resolutionBytes)) ||
      Buffer.byteLength(resolutionBytes) > homePartnerResolutionMaxBytes) return { ...input, problem: 'INVALID_RESOLUTION_INPUT' };
  let value;
  try {
    const text = typeof resolutionBytes === 'string' ? resolutionBytes : new TextDecoder('utf-8', { fatal: true }).decode(resolutionBytes);
    if (inspectHomesImportJson(text, 10)) return { ...input, problem: 'INVALID_RESOLUTION_INPUT' };
    value = schema.safeParse(JSON.parse(text));
  } catch {
    return { ...input, problem: 'INVALID_RESOLUTION_INPUT' };
  }
  if (!value.success || (requireV2 && value.data.version !== 2)) return { ...input, problem: 'INVALID_RESOLUTION_INPUT' };
  if (value.data.sourceSha256 !== sourceSha256) return { ...input, problem: 'RESOLUTION_SOURCE_MISMATCH' };
  input.resolutionSha256 = sha256(resolutionBytes);

  const existingTargets = new Set();
  for (const group of value.data.identityGroups) {
    const members = group.members.map(sourceSlotKey).sort();
    if ((members.length < 2 && !group.existingPartnerId) || new Set(members).size !== members.length ||
        members.some(member => input.claimed.has(member)) || existingTargets.has(group.existingPartnerId)) {
      return { ...input, problem: 'OVERLAPPING_RESOLUTIONS' };
    }
    if (group.existingPartnerId) existingTargets.add(group.existingPartnerId);
    input.groups.set(members[0], { members, existingPartnerId: group.existingPartnerId });
    for (const member of members) input.claimed.set(member, members[0]);
  }
  for (const classification of value.data.nameClassifications) {
    const key = sourceSlotKey(classification);
    if (input.surnameClassifications.has(key)) return { ...input, problem: 'OVERLAPPING_RESOLUTIONS' };
    input.surnameClassifications.add(key);
  }
  for (const { member, from } of value.data.distinct ?? []) {
    const left = sourceSlotKey(member);
    const right = 'existingPartnerId' in from ? existingPartnerKey(from.existingPartnerId) : sourceSlotKey(from);
    const pair = partnerPairKey(left, right);
    const claimed = input.groups.get(input.claimed.get(left));
    if (left === right || input.distinct.has(pair) || claimed?.members.includes(right) ||
        (claimed?.existingPartnerId && existingPartnerKey(claimed.existingPartnerId) === right)) {
      return { ...input, problem: 'OVERLAPPING_RESOLUTIONS' };
    }
    input.distinct.set(pair, { left, right });
  }
  return input;
}
