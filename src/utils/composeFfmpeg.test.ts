import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildComposeArgs,
  computeComposeDimensions,
  computeComposeDurationSec,
  computeOverlayMotionCoords,
} from './composeFfmpeg';

test('computeComposeDimensions returns even presets for horizontal and vertical video', () => {
  assert.deepEqual(computeComposeDimensions('1080p'), { width: 1920, height: 1080 });
  assert.deepEqual(computeComposeDimensions('720p'), { width: 1280, height: 720 });
  assert.deepEqual(computeComposeDimensions('vertical_1080'), { width: 1080, height: 1920 });
});

test('computeComposeDurationSec computes max end timestamp across all 4 tracks', () => {
  const dur = computeComposeDurationSec({
    v1Clips: [{ startSec: 0, durationSec: 4 }, { startSec: 4, durationSec: 5 }],
    v2Overlays: [{ startSec: 2, durationSec: 3 }],
    textClips: [{ startSec: 1, durationSec: 2 }],
    a1Clips: [{ startSec: 0, durationSec: 12.5 }],
  });
  assert.equal(dur, 12.5);
});

test('computeOverlayMotionCoords emits animated expressions for slide_lr and float', () => {
  const slide = computeOverlayMotionCoords({
    xPct: 50,
    yPct: 50,
    canvasW: 1280,
    canvasH: 720,
    startSec: 1,
    durationSec: 4,
    motion: 'slide_lr',
  });
  assert.ok(slide.xExpr.includes('640-w/2'));
  assert.ok(slide.xExpr.includes('*(t-1.000)/4.000'));

  const float = computeOverlayMotionCoords({
    xPct: 25,
    yPct: 75,
    canvasW: 1280,
    canvasH: 720,
    startSec: 0,
    durationSec: 3,
    motion: 'float',
  });
  assert.ok(float.yExpr.includes('sin((t-0.000)*3.5)'));
});

test('buildComposeArgs builds complete filter_complex combining audio, multiple images, GIF, and text PNG', () => {
  const { args, totalDurationSec } = buildComposeArgs({
    v1Clips: [
      { id: 'v1a', mediaId: 'img1', path: '/tmp/img1.png', kind: 'image', hasAudio: false, startSec: 0, durationSec: 4, sourceOffsetSec: 0, volume: 1 },
      { id: 'v1b', mediaId: 'img2', path: '/tmp/img2.jpg', kind: 'image', hasAudio: false, startSec: 4, durationSec: 4, sourceOffsetSec: 0, volume: 1 },
    ],
    v2Overlays: [
      { id: 'ov1', mediaId: 'gif1', path: '/tmp/sticker.gif', kind: 'gif', startSec: 1, durationSec: 5, xPct: 70, yPct: 30, wPct: 20, motion: 'bounce' },
    ],
    textLayers: [
      { id: 'txt1', pngPath: '/tmp/txt1.png', startSec: 0.5, durationSec: 6 },
    ],
    a1Clips: [
      { id: 'a1', mediaId: 'aud1', path: '/tmp/bgm.mp3', startSec: 0, durationSec: 8, sourceOffsetSec: 0, volume: 0.9 },
    ],
    outputPath: '/tmp/composed.mp4',
    targetFormat: 'mp4',
    width: 1280,
    height: 720,
    fps: 30,
    crf: 20,
    preset: 'veryfast',
  });

  assert.equal(totalDurationSec, 8);
  assert.ok(args.includes('-ignore_loop'));
  const fc = args[args.indexOf('-filter_complex') + 1];
  assert.ok(fc.includes('color=c=black:s=1280x720'));
  assert.ok(fc.includes("enable='between(t,0.000,4.000)'"));
  assert.ok(fc.includes("enable='between(t,4.000,8.000)'"));
  assert.ok(fc.includes('amix=inputs=2:duration=longest'));
  assert.ok(fc.includes('atrim=duration=8.000[outa]'));
  assert.ok(args.includes('-movflags'));
});
