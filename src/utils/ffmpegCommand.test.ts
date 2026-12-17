import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFastMergeArgs,
  buildFfmpegArgs,
  buildUnifiedMergeArgs,
  canFastMerge,
  canStreamCopyToContainer,
  clampTrimRange,
  estimateOutputBytes,
  formatTimecode,
  parseFfmpegProgressLine,
  parseTimecode,
  resolveOutputExtension,
} from './ffmpegCommand';
import type { QualityConfig, TrimConfig } from '../../shared/ffmpegTypes';

const baseQuality: QualityConfig = {
  targetFormat: 'mp4',
  videoMode: 'crf',
  videoCodec: 'libx264',
  crf: 20,
  videoBitrateKbps: 2500,
  preset: 'veryfast',
  resolution: 'original',
  fps: 'original',
  audioMode: 'encode',
  audioCodec: 'aac',
  audioBitrateKbps: 192,
  audioSampleRate: 'original',
  audioChannels: 'original',
  faststart: true,
};

test('formatTimecode and parseTimecode round-trip accurately', () => {
  assert.equal(formatTimecode(0), '00:00:00.000');
  assert.equal(formatTimecode(3661.25), '01:01:01.250');
  assert.equal(parseTimecode('01:01:01.250'), 3661.25);
  assert.equal(parseTimecode('02:30.5'), 150.5);
  assert.equal(parseTimecode('14.75'), 14.75);
  assert.equal(parseTimecode('invalid'), null);
  assert.equal(parseTimecode('00:75:00'), null);
});

test('clampTrimRange keeps start < end inside duration bounds', () => {
  const r1 = clampTrimRange(-2, 15, 10);
  assert.equal(r1.startSec, 0);
  assert.equal(r1.endSec, 10);
  assert.equal(r1.valid, true);

  const r2 = clampTrimRange(8, 8, 10, 0.5);
  assert.equal(r2.startSec, 8);
  assert.equal(r2.endSec, 8.5);
});

test('buildFfmpegArgs generates lossless stream copy command for lossless trim', () => {
  const trim: TrimConfig = {
    enabled: true,
    startSec: 1.5,
    endSec: 4.5,
    precision: 'lossless_copy',
  };
  const args = buildFfmpegArgs({
    inputPath: '/tmp/in.mkv',
    outputPath: '/tmp/out.mkv',
    media: {
      hasVideo: true,
      hasAudio: true,
      durationSec: 10,
      videoCodec: 'h264',
      audioCodec: 'aac',
    },
    mode: 'trim',
    trim,
    quality: { ...baseQuality, targetFormat: 'mkv' },
  });

  assert.ok(args.includes('-c'));
  assert.ok(args.includes('copy'));
  assert.ok(args.includes('-avoid_negative_ts'));
  assert.ok(args.indexOf('-ss') < args.indexOf('-i'));
});

test('buildFfmpegArgs applies CRF, resolution scale, and audio controls on convert', () => {
  const trim: TrimConfig = {
    enabled: false,
    startSec: 0,
    endSec: 10,
    precision: 'lossless_copy',
  };
  const args = buildFfmpegArgs({
    inputPath: '/tmp/in.mkv',
    outputPath: '/tmp/out.mp4',
    media: {
      hasVideo: true,
      hasAudio: true,
      durationSec: 10,
      videoCodec: 'h264',
      audioCodec: 'aac',
    },
    mode: 'convert',
    trim,
    quality: {
      ...baseQuality,
      crf: 18,
      resolution: '720p',
      fps: 30,
      audioBitrateKbps: 128,
    },
  });

  assert.ok(args.includes('-crf'));
  assert.equal(args[args.indexOf('-crf') + 1], '18');
  assert.ok(args.includes('-vf'));
  assert.ok(args[args.indexOf('-vf') + 1].includes('scale=-2:720'));
  assert.ok(args[args.indexOf('-vf') + 1].includes('fps=30'));
  assert.ok(args.includes('-movflags'));
});

test('frame-accurate audio trims keep codecs compatible with the original container', () => {
  const baseTrim: TrimConfig = {
    enabled: true,
    startSec: 1,
    endSec: 4,
    precision: 'frame_accurate',
  };

  const flacArgs = buildFfmpegArgs({
    inputPath: '/tmp/source.flac',
    outputPath: '/tmp/trimmed.flac',
    media: {
      hasVideo: false,
      hasAudio: true,
      durationSec: 10,
      videoCodec: undefined,
      audioCodec: 'flac',
    },
    mode: 'trim',
    trim: baseTrim,
    quality: baseQuality,
  });
  assert.equal(flacArgs[flacArgs.indexOf('-c:a') + 1], 'flac');
  assert.ok(!flacArgs.includes('aac'));

  const wavArgs = buildFfmpegArgs({
    inputPath: '/tmp/source.wav',
    outputPath: '/tmp/trimmed.wav',
    media: {
      hasVideo: false,
      hasAudio: true,
      durationSec: 10,
      videoCodec: undefined,
      audioCodec: 'pcm_s16le',
    },
    mode: 'trim',
    trim: baseTrim,
    quality: baseQuality,
  });
  assert.equal(wavArgs[wavArgs.indexOf('-c:a') + 1], 'pcm_s16le');
});

test('frame-accurate video trims choose codecs suitable for AVI and animated GIF', () => {
  const trim: TrimConfig = {
    enabled: true,
    startSec: 1,
    endSec: 4,
    precision: 'frame_accurate',
  };
  const aviArgs = buildFfmpegArgs({
    inputPath: '/tmp/source.avi',
    outputPath: '/tmp/trimmed.avi',
    media: {
      hasVideo: true,
      hasAudio: true,
      durationSec: 10,
      videoCodec: 'mpeg4',
      audioCodec: 'mp3',
    },
    mode: 'trim',
    trim,
    quality: baseQuality,
  });
  assert.equal(aviArgs[aviArgs.indexOf('-c:v') + 1], 'libxvid');
  assert.equal(aviArgs[aviArgs.indexOf('-c:a') + 1], 'libmp3lame');

  const gifArgs = buildFfmpegArgs({
    inputPath: '/tmp/source.gif',
    outputPath: '/tmp/trimmed.gif',
    media: {
      hasVideo: true,
      hasAudio: false,
      durationSec: 10,
      videoCodec: 'gif',
      audioCodec: undefined,
    },
    mode: 'trim',
    trim,
    quality: baseQuality,
  });
  const filter = gifArgs[gifArgs.indexOf('-vf') + 1];
  assert.ok(filter.includes('palettegen'));
  assert.ok(gifArgs.includes('-loop'));
});

test('still images convert to timed video without creating an empty output', () => {
  const args = buildFfmpegArgs({
    inputPath: '/tmp/still.png',
    outputPath: '/tmp/still.mp4',
    media: {
      kind: 'image',
      hasVideo: false,
      hasAudio: false,
      durationSec: 5,
      videoCodec: 'png',
      audioCodec: undefined,
    },
    mode: 'trim_convert',
    trim: {
      enabled: true,
      startSec: 1,
      endSec: 3,
      precision: 'lossless_copy',
    },
    quality: baseQuality,
  });

  assert.ok(args.indexOf('-loop') < args.indexOf('-i'));
  assert.equal(args[args.indexOf('-t') + 1], '2.000');
  assert.ok(args.includes('-c:v'));
  assert.ok(!args.includes('-vn'));
  assert.ok(args.includes('-an'));
});

test('still-image trim preserves a single image instead of stripping all streams', () => {
  const args = buildFfmpegArgs({
    inputPath: '/tmp/still.png',
    outputPath: '/tmp/still_trimmed.png',
    media: {
      kind: 'image',
      hasVideo: false,
      hasAudio: false,
      durationSec: 5,
      videoCodec: 'png',
      audioCodec: undefined,
    },
    mode: 'trim',
    trim: {
      enabled: true,
      startSec: 1,
      endSec: 3,
      precision: 'frame_accurate',
    },
    quality: baseQuality,
  });

  assert.ok(args.includes('-frames:v'));
  assert.ok(args.includes('1'));
  assert.ok(args.includes('-c:v'));
  assert.ok(args.includes('copy'));
  assert.ok(!args.includes('-vn'));
});

test('canStreamCopyToContainer detects compatible MKV to MP4 copy', () => {
  assert.equal(
    canStreamCopyToContainer(
      { hasVideo: true, hasAudio: true, videoCodec: 'h264', audioCodec: 'aac' },
      'mp4'
    ),
    true
  );
  assert.equal(
    canStreamCopyToContainer(
      { hasVideo: true, hasAudio: true, videoCodec: 'h264', audioCodec: 'aac' },
      'webm'
    ),
    false
  );
});

test('estimateOutputBytes scales proportionally on lossless trim', () => {
  const est = estimateOutputBytes(
    { sizeBytes: 10_000_000, durationSec: 10, bitrate: 8_000_000, hasVideo: true, hasAudio: true },
    { enabled: true, startSec: 2, endSec: 7, precision: 'lossless_copy' },
    baseQuality,
    'trim'
  );
  assert.equal(est, 5_000_000);
});

test('parseFfmpegProgressLine parses real FFmpeg stderr output', () => {
  const parsed = parseFfmpegProgressLine(
    'frame=  120 fps= 60.5 q=28.0 size=     512kB time=00:00:04.00 bitrate=1048.6kbits/s speed=4.25x',
    8
  );
  assert.deepEqual(parsed, {
    currentTimeSec: 4,
    progress: 50,
    speed: '4.25x',
    fps: 60.5,
  });
});

test('resolveOutputExtension falls back safely', () => {
  assert.equal(resolveOutputExtension('aac', 'clip.mkv'), 'm4a');
  assert.equal(resolveOutputExtension('same', 'clip.webm'), 'webm');
});

test('canFastMerge detects compatible vs mismatched clips', () => {
  const compatible = canFastMerge([
    { hasVideo: true, hasAudio: true, videoCodec: 'h264', audioCodec: 'aac', width: 1280, height: 720, fps: 30 },
    { hasVideo: true, hasAudio: true, videoCodec: 'h264', audioCodec: 'aac', width: 1280, height: 720, fps: 30 },
  ]);
  assert.equal(compatible.compatible, true);

  const mismatched = canFastMerge([
    { hasVideo: true, hasAudio: true, videoCodec: 'h264', audioCodec: 'aac', width: 1280, height: 720, fps: 30 },
    { hasVideo: true, hasAudio: true, videoCodec: 'hevc', audioCodec: 'aac', width: 1920, height: 1080, fps: 24 },
  ]);
  assert.equal(mismatched.compatible, false);
});

test('buildFastMergeArgs and buildUnifiedMergeArgs generate valid FFmpeg commands', () => {
  const fastArgs = buildFastMergeArgs({
    concatListPath: '/tmp/concat.txt',
    outputPath: '/tmp/merged.mp4',
  });
  assert.ok(fastArgs.includes('-f'));
  assert.ok(fastArgs.includes('concat'));
  assert.ok(fastArgs.includes('copy'));

  const unifiedArgs = buildUnifiedMergeArgs({
    clips: [
      { path: '/tmp/a.mp4', hasVideo: true, hasAudio: true, durationSec: 5 },
      { path: '/tmp/b.mkv', hasVideo: true, hasAudio: false, durationSec: 4 },
    ],
    outputPath: '/tmp/merged_u.mp4',
    targetFormat: 'mp4',
    width: 1280,
    height: 720,
    fps: 30,
    crf: 20,
    preset: 'veryfast',
  });
  const fcIdx = unifiedArgs.indexOf('-filter_complex');
  assert.ok(fcIdx !== -1);
  assert.ok(unifiedArgs[fcIdx + 1].includes('concat=n=2:v=1:a=1[outv][outa]'));
  assert.ok(unifiedArgs[fcIdx + 1].includes('anullsrc='));
});
