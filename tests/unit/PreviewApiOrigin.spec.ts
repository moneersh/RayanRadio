import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isPublicApiPreview, resolveStaffApiOrigin, STAFF_CMS_ORIGIN } from '../../src/services/publicApiOrigin';
import { fetchRadioStatus, resolveRadioStatusOrigin, RADIO_STATUS_ORIGIN } from '../../src/features/radio/services/radio-status';
import { fetchNewsroomAnnouncement } from '../../src/features/news/services/newsroomAnnouncement';

const markerName = 'rayan-preview-api';
const clearMarkers = () => document.head.querySelectorAll(`meta[name="${markerName}"]`).forEach(marker => marker.remove());
const addMarker = (content = 'same-origin') => {
  const marker = document.createElement('meta');
  marker.name = markerName;
  marker.content = content;
  document.head.append(marker);
  return marker;
};

beforeEach(clearMarkers);
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  clearMarkers();
});

describe.each([
  { name: 'staff CMS', resolve: resolveStaffApiOrigin, origin: STAFF_CMS_ORIGIN },
  { name: 'radio status', resolve: resolveRadioStatusOrigin, origin: RADIO_STATUS_ORIGIN },
])('$name preview origin routing', ({ resolve, origin }) => {
  it('keeps deployed production and existing development defaults without a preview marker', () => {
    expect(resolve(undefined, false)).toBe(origin);
    expect(resolve('', false)).toBe(origin);
    expect(resolve(undefined, true)).toBe('');
    expect(resolve(origin, false)).toBe(origin);
    expect(resolve('https://custom-cms.example/', false)).toBe('https://custom-cms.example');
  });

  it.each([undefined, '', '  ', 'https://admin.rayanfm.net', 'https://admin.rayanfm.net/'])('routes official configuration %s through the marked preview origin', configured => {
    addMarker();
    expect(resolve(configured, false)).toBe('');
  });

  it('retains an explicit custom backend and the existing loopback development override', () => {
    addMarker();
    expect(resolve('https://custom-cms.example/', false)).toBe('https://custom-cms.example');
    expect(resolve('https://admin.rayanfm.net.example/', false)).toBe('https://admin.rayanfm.net.example');
    expect(resolve('https://admin.rayanfm.net:8443/', false)).toBe('https://admin.rayanfm.net:8443');
    expect(resolve('http://127.0.0.1:8789/', true)).toBe('http://127.0.0.1:8789');
    expect(resolve('http://127.0.0.1:8789/', false)).toBeNull();
  });

  it('does not let the preview marker bypass backend URL validation', () => {
    addMarker();
    for (const configured of [
      'javascript:alert(1)', 'http://admin.rayanfm.net', '//admin.rayanfm.net',
      'https://user:secret@admin.rayanfm.net', 'https://admin.rayanfm.net/api/radio/status',
      'https://admin.rayanfm.net?token=secret', 'https://admin.rayanfm.net#fragment',
      'https://admin.rayanfm.net\\api', 'https://admin.rayanfm.net\n/api',
    ]) expect(resolve(configured, false)).toBeNull();
  });

  it('requires the exact marker value and stops routing locally when that marker is removed', () => {
    const marker = addMarker('enabled');
    expect(resolve(undefined, false)).toBe(origin);
    marker.content = 'same-origin';
    expect(resolve(undefined, false)).toBe('');
    marker.remove();
    expect(resolve(undefined, false)).toBe(origin);
  });
});

describe('preview public reads', () => {
  it('does not infer preview mode from localhost or the test document alone', () => {
    expect(isPublicApiPreview()).toBe(false);
    addMarker();
    expect(isPublicApiPreview()).toBe(true);
  });

  it('retains production origins when rendered without a browser document', () => {
    vi.stubGlobal('document', undefined);
    expect(isPublicApiPreview()).toBe(false);
    expect(resolveStaffApiOrigin(undefined, false)).toBe(STAFF_CMS_ORIGIN);
    expect(resolveRadioStatusOrigin(undefined, false)).toBe(RADIO_STATUS_ORIGIN);
  });

  it('requests radio status from the same origin without credentials in a marked production preview', async () => {
    addMarker();
    const status = {
      station: 'Rayan FM', online: true, currentListeners: 12, currentSong: 'Live programme',
      activeSource: null, updatedAt: new Date().toISOString(), stale: false,
    };
    const fetcher = vi.fn(async () => Response.json(status));
    vi.stubGlobal('fetch', fetcher);
    await expect(fetchRadioStatus(undefined, { baseUrl: RADIO_STATUS_ORIGIN, development: false })).resolves.toMatchObject(status);
    expect(fetcher).toHaveBeenCalledWith('/api/radio/status', expect.objectContaining({
      method: 'GET', credentials: 'omit', cache: 'no-store', headers: { Accept: 'application/json' },
    }));
  });

  it('requests the newsroom projection from the same origin even when its official backend is configured', async () => {
    addMarker();
    vi.stubEnv('VITE_NEWS_API_BASE_URL', STAFF_CMS_ORIGIN);
    const announcement = { announcementAr: '', announcementEn: 'Live programme', announcementEnabled: true, liveNow: true, expiresAt: null };
    const fetcher = vi.fn(async () => Response.json(announcement));
    vi.stubGlobal('fetch', fetcher);
    const signal = new AbortController().signal;
    await expect(fetchNewsroomAnnouncement(signal)).resolves.toEqual(announcement);
    expect(fetcher).toHaveBeenCalledWith('/api/public/newsroom', expect.objectContaining({
      signal, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
    }));
  });
});
