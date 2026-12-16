import { describe, expect, it } from 'vitest';
import { parseStaffData } from '../../src/features/staff/services/staffApi';
import seed from '../../deployment/cms/seed/staff.json';

const fixture = () => JSON.parse(JSON.stringify(seed));

describe('published staff profile dates', () => {
  it('retains real member timestamps without inventing them for older feeds', () => {
    const data = fixture();
    data.members[0].createdAt = '2026-01-01T12:00:00.000Z';
    data.members[0].updatedAt = '2026-02-01T12:00:00.000Z';
    const members = parseStaffData(data).members;
    expect(members[0]).toMatchObject({ createdAt: data.members[0].createdAt, updatedAt: data.members[0].updatedAt });
    expect(members[1]).not.toHaveProperty('createdAt');
    expect(members[1]).not.toHaveProperty('updatedAt');
  });

  it.each(['createdAt', 'updatedAt'])('rejects an invalid %s before publishing a registry snapshot', field => {
    const data = fixture();
    data.members[0][field] = 'not a date';
    expect(() => parseStaffData(data)).toThrow('invalid_staff_response');
  });

  it('rejects identifiers that cannot be represented as a single stable public profile path', () => {
    const data = fixture();
    data.members[0].id = '../another-profile';
    expect(() => parseStaffData(data)).toThrow('invalid_staff_response');
  });
});
