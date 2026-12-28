import { describe, expect, it } from 'vitest';
import { isLocalPublicApiPage } from '../../src/services/publicApiOrigin';

describe('public API access on local production previews', () => {
  it.each(['localhost', '127.0.0.1', '[::1]', '10.0.0.20', '172.16.0.5', '172.31.0.5', '192.168.12.138'])('recognizes %s', host => {
    expect(isLocalPublicApiPage(new URL(`http://${host}:4174/live/`))).toBe(true);
  });

  it.each(['rayanfm.net', 'www.rayanfm.net', 'preview.example.com', '172.32.0.5', '192.169.1.5', '192.168.1.5.example.com'])('does not classify %s as local', host => {
    expect(isLocalPublicApiPage(new URL(`https://${host}/live/`))).toBe(false);
  });

});
