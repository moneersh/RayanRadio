import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { preparePublishingImage } from '../src/publishing-media';

const context = { fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn() };
let width: number, height: number, decodeFailure: boolean, dimensions: { width: number; height: number } | undefined;
const createObjectURL = vi.fn(() => 'blob:publication-test');
const revokeObjectURL = vi.fn();
beforeEach(() => {
  width = 2000; height = 2000; decodeFailure = false;
  vi.stubGlobal('Image', class {
    src = '';
    get naturalWidth() { return width; }
    get naturalHeight() { return height; }
    async decode() { if (decodeFailure) throw new Error('invalid image'); }
  });
  vi.stubGlobal('URL', class extends URL { static createObjectURL = createObjectURL; static revokeObjectURL = revokeObjectURL; });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) { dimensions = { width: this.width, height: this.height }; return context as unknown as CanvasRenderingContext2D; });
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => callback(new Blob(['prepared-image'], { type: 'image/jpeg' })));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.clearAllMocks(); dimensions = undefined; });

describe('publishing media preparation', () => {
  it('creates an actual JPEG, resizes without cropping and releases its local URL', async () => {
    const result = await preparePublishingImage(new File(['source'], 'source.png', { type: 'image/png' }));
    expect(result.type).toBe('image/jpeg');
    expect(result.name).toBe('rayan-publication.jpg');
    expect(dimensions?.width).toBe(1440); expect(dimensions?.height).toBe(1440);
    expect(context.fillRect).toHaveBeenCalledWith(0, 0, 1440, 1440);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:publication-test');
  });
  it('rejects portrait and narrow source images instead of publishing a silently cropped preview', async () => {
    const file = new File(['source'], 'source.jpg', { type: 'image/jpeg' });
    for (const [nextWidth, nextHeight] of [[200, 200], [1000, 2000], [2000, 500]]) {
      width = nextWidth; height = nextHeight;
      await expect(preparePublishingImage(file)).rejects.toThrow('aspect ratio');
    }
    expect(revokeObjectURL).toHaveBeenCalledTimes(3);
    expect(context.drawImage).not.toHaveBeenCalled();
  });
  it('bounds format, source size, failed decoding and stored output', async () => {
    await expect(preparePublishingImage(new File(['x'], 'video.mp4', { type: 'video/mp4' }))).rejects.toThrow('JPEG');
    const large = new File(['x'], 'large.jpg', { type: 'image/jpeg' });
    Object.defineProperty(large, 'size', { value: 21 * 1024 * 1024 });
    await expect(preparePublishingImage(large)).rejects.toThrow('20 MB');
    expect(createObjectURL).not.toHaveBeenCalled();
    const valid = new File(['x'], 'valid.jpg', { type: 'image/jpeg' });
    decodeFailure = true;
    await expect(preparePublishingImage(valid)).rejects.toThrow('could not be opened');
    decodeFailure = false;
    vi.mocked(HTMLCanvasElement.prototype.toBlob).mockImplementation(callback => callback(new Blob([new Uint8Array(800 * 1024)], { type: 'image/jpeg' })));
    await expect(preparePublishingImage(valid)).rejects.toThrow('still too large');
    expect(revokeObjectURL).toHaveBeenCalledTimes(2);
  });
});
