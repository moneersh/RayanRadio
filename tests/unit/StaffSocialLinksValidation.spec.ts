import { describe, expect, it } from 'vitest';
import { emptyStaffSocialLinks, normalizeStaffSocialLink, type StaffSocialPlatform } from '../../src/features/staff/utils/staffSocialLinks';
import { parseStaffData } from '../../src/features/staff/services/staffApi';
import seed from '../../deployment/cms/seed/staff.json';

describe('shared staff social-link validation', () => {
  it('accepts trimmed profile URLs, Facebook numeric profiles, and supported YouTube destinations', () => {
    expect(normalizeStaffSocialLink('github', '  https://github.com/moneersh  ')).toBe('https://github.com/moneersh');
    expect(normalizeStaffSocialLink('facebook', 'https://www.facebook.com/profile.php?id=12345')).toBe('https://www.facebook.com/profile.php?id=12345');
    for (const value of ['https://youtu.be/abcdefghijk', 'https://www.youtube.com/watch?v=abcdefghijk', 'https://youtube.com/playlist?list=PLrayanEpisodes', 'https://youtube.com/@RayanFMRadio/videos']) {
      expect(normalizeStaffSocialLink('youtube', value)).toBe(value);
    }
    expect(normalizeStaffSocialLink('youtube', '   ')).toBe('');
  });

  const invalid: [StaffSocialPlatform, unknown][] = [
    ['facebook', 'javascript:alert(1)'],
    ['facebook', 'https://www.facebook.com/l.php?u=https://attacker.example'],
    ['facebook', 'https://www.facebook.com/profile.php'],
    ['instagram', 'https://instagram.com.attacker.example/name'],
    ['instagram', 'https://www.instagram.com/accounts/login/'],
    ['instagram', 'https://www.instagram.com/name/%00'],
    ['linkedin', 'http://www.linkedin.com/in/name'],
    ['linkedin', 'https://user:password@www.linkedin.com/in/name'],
    ['github', 'https://github.com:8443/name'],
    ['github', 'https://github.com/login?return_to=https://attacker.example'],
    ['github', 'https://github.com/name/repository'],
    ['github', 'https://github.com/name\\other'],
    ['youtube', 'https://www.youtube.com/watch?v=invalid'],
    ['youtube', 'https://youtu.be/abcdefghijk/extra'],
    ['youtube', 'https://www.youtube.com/redirect?q=https://attacker.example'],
    ['youtube', null],
  ];
  it.each(invalid)('rejects an unsafe or unrelated %s destination: %s', (platform, value) => {
    expect(normalizeStaffSocialLink(platform, value)).toBeNull();
  });

  it('bounds the stored URL after Unicode handles are encoded', () => {
    expect(normalizeStaffSocialLink('youtube', 'https://youtube.com/@ريان')).toBe('https://youtube.com/@%D8%B1%D9%8A%D8%A7%D9%86');
    expect(normalizeStaffSocialLink('youtube', `https://youtube.com/@${'ن'.repeat(600)}`)).toBeNull();
  });

  it('keeps older public rosters compatible and normalizes partial published social settings', () => {
    expect(parseStaffData(seed).members[0].socialLinks).toEqual(emptyStaffSocialLinks());
    const published = {
      ...seed,
      members: seed.members.map((member, index) => index === 0 ? { ...member, socialLinks: { github: ' https://github.com/moneersh ' } } : member),
    };
    expect(parseStaffData(published).members[0].socialLinks).toEqual({ ...emptyStaffSocialLinks(), github: 'https://github.com/moneersh' });
    const unsafe = { ...published, members: published.members.map(member => ({ ...member, socialLinks: { youtube: 'javascript:alert(1)' } })) };
    expect(() => parseStaffData(unsafe)).toThrow('invalid_staff_response');
  });
});
