// Local fallback for browsers that decode WebP but cannot export it from canvas.
// @jsquash/webp 1.5.0, jSquash commit da47a2be3b302beb5a5ae164a2ab7aa21a041d90.
// Based on the encoder settings in packages/webp/meta.ts (Copyright 2020 Google Inc.).
// Apache-2.0 and libwebp notices are included alongside this worker.
import init from './webp_enc.js';

self.onmessage = async ({data: image}) => {
  try {
    const encoder = await init();
    const result = encoder.encode(image.data, image.width, image.height, {
      quality: 88, target_size: 0, target_PSNR: 0, method: 4, sns_strength: 50,
      filter_strength: 60, filter_sharpness: 0, filter_type: 1, partitions: 0,
      segments: 4, pass: 1, show_compressed: 0, preprocessing: 0, autofilter: 0,
      partition_limit: 0, alpha_compression: 1, alpha_filtering: 1, alpha_quality: 100,
      lossless: 0, exact: 0, image_hint: 0, emulate_jpeg_size: 0, thread_level: 0,
      low_memory: 1, near_lossless: 100, use_delta_palette: 0, use_sharp_yuv: 0
    });
    self.postMessage(result?.length ? new Blob([result], {type: 'image/webp'}) : null);
  } catch {
    self.postMessage(null);
  }
};
