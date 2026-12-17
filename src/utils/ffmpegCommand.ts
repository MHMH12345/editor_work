import type {
  MediaItem,
  OperationMode,
  QualityConfig,
  TrimConfig,
} from '../../shared/ffmpegTypes';

export interface FormatPresetMeta {
  id: string;
  label: string;
  ext: string;
  category: 'video' | 'audio' | 'image';
  audioOnly: boolean;
  defaultVideoCodec: string;
  defaultAudioCodec: string;
  supportedVideoCodecs: string[];
  supportedAudioCodecs: string[];
  supportsCopyFrom: string[];
}

export const POPULAR_FORMATS: FormatPresetMeta[] = [
  {
    id: 'mp4',
    label: `\u2066MP4\u2069 — الأكثر توافقاً`,
    ext: 'mp4',
    category: 'video',
    audioOnly: false,
    defaultVideoCodec: 'libx264',
    defaultAudioCodec: 'aac',
    supportedVideoCodecs: ['libx264', 'libx265', 'mpeg4'],
    supportedAudioCodecs: ['aac', 'libmp3lame', 'ac3', 'libopus'],
    supportsCopyFrom: ['h264', 'hevc', 'mpeg4', 'aac', 'mp3', 'ac3'],
  },
  {
    id: 'mkv',
    label: `\u2066MKV\u2069 — حاوية احترافية شاملة`,
    ext: 'mkv',
    category: 'video',
    audioOnly: false,
    defaultVideoCodec: 'libx264',
    defaultAudioCodec: 'aac',
    supportedVideoCodecs: ['libx264', 'libx265', 'libvpx-vp9', 'libaom-av1', 'mpeg4'],
    supportedAudioCodecs: ['aac', 'libopus', 'flac', 'libmp3lame', 'ac3', 'libvorbis'],
    supportsCopyFrom: ['h264', 'hevc', 'vp9', 'vp8', 'av1', 'mpeg4', 'aac', 'opus', 'flac', 'mp3', 'ac3', 'dts', 'vorbis'],
  },
  {
    id: 'webm',
    label: `\u2066WebM\u2069 — مخصص للويب`,
    ext: 'webm',
    category: 'video',
    audioOnly: false,
    defaultVideoCodec: 'libvpx-vp9',
    defaultAudioCodec: 'libopus',
    supportedVideoCodecs: ['libvpx-vp9', 'libvpx', 'libaom-av1'],
    supportedAudioCodecs: ['libopus', 'libvorbis'],
    supportsCopyFrom: ['vp8', 'vp9', 'av1', 'opus', 'vorbis'],
  },
  {
    id: 'mov',
    label: `\u2066MOV\u2069 — كويك تايم / آبل`,
    ext: 'mov',
    category: 'video',
    audioOnly: false,
    defaultVideoCodec: 'libx264',
    defaultAudioCodec: 'aac',
    supportedVideoCodecs: ['libx264', 'libx265', 'mpeg4'],
    supportedAudioCodecs: ['aac', 'pcm_s16le', 'libmp3lame'],
    supportsCopyFrom: ['h264', 'hevc', 'prores', 'aac', 'pcm_s16le', 'alac'],
  },
  {
    id: 'avi',
    label: `\u2066AVI\u2069 — صيغة كلاسيكية`,
    ext: 'avi',
    category: 'video',
    audioOnly: false,
    defaultVideoCodec: 'libxvid',
    defaultAudioCodec: 'libmp3lame',
    supportedVideoCodecs: ['libxvid', 'mpeg4', 'libx264'],
    supportedAudioCodecs: ['libmp3lame', 'pcm_s16le', 'ac3'],
    supportsCopyFrom: ['mpeg4', 'h264', 'mp3', 'pcm_s16le', 'ac3'],
  },
  {
    id: 'ts',
    label: `\u2066MPEG-TS\u2069 — للبث التلفزيوني`,
    ext: 'ts',
    category: 'video',
    audioOnly: false,
    defaultVideoCodec: 'libx264',
    defaultAudioCodec: 'aac',
    supportedVideoCodecs: ['libx264', 'libx265', 'mpeg2video'],
    supportedAudioCodecs: ['aac', 'libmp3lame', 'ac3'],
    supportsCopyFrom: ['h264', 'hevc', 'mpeg2video', 'aac', 'mp3', 'ac3'],
  },
  {
    id: 'flv',
    label: `\u2066FLV\u2069 — فيديو فلاش`,
    ext: 'flv',
    category: 'video',
    audioOnly: false,
    defaultVideoCodec: 'libx264',
    defaultAudioCodec: 'aac',
    supportedVideoCodecs: ['libx264', 'flv'],
    supportedAudioCodecs: ['aac', 'libmp3lame'],
    supportsCopyFrom: ['h264', 'aac', 'mp3'],
  },
  {
    id: 'gif',
    label: `\u2066GIF\u2069 — صورة متحركة عالية الجودة`,
    ext: 'gif',
    category: 'image',
    audioOnly: false,
    defaultVideoCodec: 'gif',
    defaultAudioCodec: 'none',
    supportedVideoCodecs: ['gif'],
    supportedAudioCodecs: [],
    supportsCopyFrom: [],
  },
  {
    id: 'webp',
    label: `\u2066WebP\u2069 — صورة متحركة مضغوطة`,
    ext: 'webp',
    category: 'image',
    audioOnly: false,
    defaultVideoCodec: 'libwebp',
    defaultAudioCodec: 'none',
    supportedVideoCodecs: ['libwebp'],
    supportedAudioCodecs: [],
    supportsCopyFrom: [],
  },
  {
    id: 'mp3',
    label: `\u2066MP3\u2069 — صوت مضغوط شائع`,
    ext: 'mp3',
    category: 'audio',
    audioOnly: true,
    defaultVideoCodec: 'none',
    defaultAudioCodec: 'libmp3lame',
    supportedVideoCodecs: [],
    supportedAudioCodecs: ['libmp3lame'],
    supportsCopyFrom: ['mp3'],
  },
  {
    id: 'aac',
    label: `\u2066M4A / AAC\u2069 — صوت عالي الكفاءة`,
    ext: 'm4a',
    category: 'audio',
    audioOnly: true,
    defaultVideoCodec: 'none',
    defaultAudioCodec: 'aac',
    supportedVideoCodecs: [],
    supportedAudioCodecs: ['aac'],
    supportsCopyFrom: ['aac'],
  },
  {
    id: 'flac',
    label: `\u2066FLAC\u2069 — صوت بدون فقدان للجودة`,
    ext: 'flac',
    category: 'audio',
    audioOnly: true,
    defaultVideoCodec: 'none',
    defaultAudioCodec: 'flac',
    supportedVideoCodecs: [],
    supportedAudioCodecs: ['flac'],
    supportsCopyFrom: ['flac'],
  },
  {
    id: 'wav',
    label: `\u2066WAV\u2069 — صوت خام غير مضغوط`,
    ext: 'wav',
    category: 'audio',
    audioOnly: true,
    defaultVideoCodec: 'none',
    defaultAudioCodec: 'pcm_s16le',
    supportedVideoCodecs: [],
    supportedAudioCodecs: ['pcm_s16le'],
    supportsCopyFrom: ['pcm_s16le'],
  },
  {
    id: 'opus',
    label: `\u2066OPUS\u2069 — صوت فائق الضغط`,
    ext: 'opus',
    category: 'audio',
    audioOnly: true,
    defaultVideoCodec: 'none',
    defaultAudioCodec: 'libopus',
    supportedVideoCodecs: [],
    supportedAudioCodecs: ['libopus'],
    supportsCopyFrom: ['opus'],
  },
  {
    id: 'ogg',
    label: `\u2066OGG Vorbis\u2069 — صوت مفتوح المصدر`,
    ext: 'ogg',
    category: 'audio',
    audioOnly: true,
    defaultVideoCodec: 'none',
    defaultAudioCodec: 'libvorbis',
    supportedVideoCodecs: [],
    supportedAudioCodecs: ['libvorbis', 'libopus'],
    supportsCopyFrom: ['vorbis', 'opus'],
  },
];

export function formatTimecode(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec < 0) {
    return '00:00:00.000';
  }
  const totalMs = Math.round(totalSec * 1000);
  const ms = totalMs % 1000;
  const totalWholeSec = Math.floor(totalMs / 1000);
  const secs = totalWholeSec % 60;
  const mins = Math.floor(totalWholeSec / 60) % 60;
  const hours = Math.floor(totalWholeSec / 3600);

  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

export function parseTimecode(input: string): number | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const val = Number(trimmed);
    return Number.isFinite(val) && val >= 0 ? val : null;
  }

  const parts = trimmed.split(':');
  if (parts.length < 2 || parts.length > 3) return null;

  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return null;

  if (parts.length === 2) {
    const [m, s] = nums;
    if (s >= 60) return null;
    return m * 60 + s;
  }

  const [h, m, s] = nums;
  if (m >= 60 || s >= 60) return null;
  return h * 3600 + m * 60 + s;
}

export function clampTrimRange(
  startSec: number,
  endSec: number,
  durationSec: number,
  minSpanSec = 0.1
): { startSec: number; endSec: number; valid: boolean } {
  const safeDuration = Math.max(0.1, durationSec);
  const clampedStart = Math.max(0, Math.min(startSec, safeDuration - minSpanSec));
  const clampedEnd = Math.max(clampedStart + minSpanSec, Math.min(endSec, safeDuration));
  return {
    startSec: Number(clampedStart.toFixed(3)),
    endSec: Number(clampedEnd.toFixed(3)),
    valid: clampedEnd > clampedStart && clampedEnd <= safeDuration + 0.001,
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, i);
  return `${value.toFixed(i === 0 ? 0 : value >= 100 ? 0 : 1)} ${units[i]}`;
}

export function getFormatMeta(formatId: string): FormatPresetMeta | undefined {
  return POPULAR_FORMATS.find((f) => f.id === formatId || f.ext === formatId);
}

export function canStreamCopyToContainer(
  media: Pick<MediaItem, 'videoCodec' | 'audioCodec' | 'hasVideo' | 'hasAudio'>,
  targetFormat: string
): boolean {
  const meta = getFormatMeta(targetFormat);
  if (!meta) return false;
  if (meta.category === 'image') return false;

  if (meta.audioOnly) {
    if (!media.hasAudio || !media.audioCodec) return false;
    return meta.supportsCopyFrom.includes(media.audioCodec.toLowerCase());
  }

  const videoOk =
    !media.hasVideo ||
    (media.videoCodec ? meta.supportsCopyFrom.includes(media.videoCodec.toLowerCase()) : false);
  const audioOk =
    !media.hasAudio ||
    (media.audioCodec ? meta.supportsCopyFrom.includes(media.audioCodec.toLowerCase()) : false);

  return videoOk && audioOk;
}

export function resolveOutputExtension(targetFormat: string, sourceFilename: string): string {
  const meta = getFormatMeta(targetFormat);
  if (meta) return meta.ext;
  if (targetFormat && targetFormat !== 'same') {
    return targetFormat.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'mp4';
  }
  const match = sourceFilename.match(/\.([a-zA-Z0-9]+)$/);
  return match ? match[1].toLowerCase() : 'mp4';
}

export function estimateOutputBytes(
  media: Pick<MediaItem, 'sizeBytes' | 'durationSec' | 'bitrate' | 'hasVideo' | 'hasAudio'>,
  trim: TrimConfig,
  quality: QualityConfig,
  mode: OperationMode
): number {
  const duration =
    trim.enabled && mode !== 'convert'
      ? Math.max(0.1, trim.endSec - trim.startSec)
      : Math.max(0.1, media.durationSec || 1);

  const ratio = media.durationSec > 0 ? duration / media.durationSec : 1;

  if (mode === 'trim' && trim.precision === 'lossless_copy') {
    return Math.max(1024, Math.round(media.sizeBytes * ratio));
  }

  if (quality.videoMode === 'copy' && (!media.hasVideo || quality.audioMode === 'copy')) {
    return Math.max(1024, Math.round(media.sizeBytes * ratio));
  }

  const meta = getFormatMeta(quality.targetFormat);
  const audioOnly = Boolean(meta?.audioOnly);

  let videoBps = 0;
  if (!audioOnly && media.hasVideo) {
    if (quality.videoMode === 'bitrate') {
      videoBps = quality.videoBitrateKbps * 1000;
    } else if (quality.videoMode === 'copy') {
      videoBps = Math.max(400_000, (media.bitrate || 2_000_000) * 0.85);
    } else {
      const resFactor =
        quality.resolution === '2160p'
          ? 2.8
          : quality.resolution === '720p'
            ? 0.55
            : quality.resolution === '480p'
              ? 0.3
              : quality.resolution === '360p'
                ? 0.18
                : 1.0;
      const crfDelta = 23 - quality.crf;
      const baseBps = 2_400_000 * resFactor;
      videoBps = Math.max(120_000, baseBps * Math.pow(1.12, crfDelta));
    }
  }

  let audioBps = 0;
  if (media.hasAudio && quality.audioMode !== 'mute') {
    if (quality.audioMode === 'copy') {
      audioBps = 192_000;
    } else if (quality.audioCodec === 'flac' || quality.audioCodec === 'pcm_s16le') {
      audioBps = quality.audioCodec === 'pcm_s16le' ? 1_411_000 : 850_000;
    } else {
      audioBps = quality.audioBitrateKbps * 1000;
    }
  }

  const totalBytes = ((videoBps + audioBps) / 8) * duration;
  return Math.max(2048, Math.round(totalBytes));
}

function resolutionHeight(res: QualityConfig['resolution']): number | null {
  switch (res) {
    case '2160p':
      return 2160;
    case '1080p':
      return 1080;
    case '720p':
      return 720;
    case '480p':
      return 480;
    case '360p':
      return 360;
    default:
      return null;
  }
}

export function buildFfmpegArgs(params: {
  inputPath: string;
  outputPath: string;
  media: Pick<MediaItem, 'hasVideo' | 'hasAudio' | 'durationSec' | 'videoCodec' | 'audioCodec'> &
    Partial<Pick<MediaItem, 'kind'>>;
  mode: OperationMode;
  trim: TrimConfig;
  quality: QualityConfig;
}): string[] {
  const { inputPath, outputPath, media, mode, trim, quality } = params;
  const args: string[] = ['-y', '-hide_banner', '-threads', '0'];

  const isTrimActive = (mode === 'trim' || mode === 'trim_convert') && trim.enabled;
  const isPureLosslessTrim = mode === 'trim' && trim.precision === 'lossless_copy';
  const meta = getFormatMeta(quality.targetFormat);
  const isAudioOnlyOutput = Boolean(meta?.audioOnly);
  const isAnimatedImage = quality.targetFormat === 'gif' || quality.targetFormat === 'webp';
  const isStillImage = media.kind === 'image';

  // A still image has no timeline to seek within. Trimming it keeps the source
  // image unchanged; exporting it into a video format loops it for the chosen span.
  if (isStillImage && mode === 'trim') {
    args.push('-i', inputPath, '-frames:v', '1', '-c:v', 'copy', outputPath);
    return args;
  }

  if (isTrimActive && trim.precision === 'lossless_copy' && !isStillImage) {
    args.push('-ss', formatTimecode(trim.startSec));
    args.push('-to', formatTimecode(trim.endSec));
  }

  if (isStillImage) args.push('-loop', '1');
  args.push('-i', inputPath);

  if (isTrimActive && trim.precision === 'frame_accurate' && !isStillImage) {
    args.push('-ss', formatTimecode(trim.startSec));
    args.push('-to', formatTimecode(trim.endSec));
  }

  if (isPureLosslessTrim) {
    args.push('-c', 'copy', '-avoid_negative_ts', 'make_zero');
    if (quality.faststart && outputPath.toLowerCase().endsWith('.mp4')) {
      args.push('-movflags', '+faststart');
    }
    args.push(outputPath);
    return args;
  }

  if (mode === 'trim' && trim.precision === 'frame_accurate') {
    const sourceExt = inputPath.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || '';
    const sourceFormat = getFormatMeta(sourceExt);

    if (media.hasVideo) {
      const videoCodec = sourceFormat?.defaultVideoCodec || 'libx264';
      if (videoCodec === 'gif') {
        args.push(
          '-vf',
          'fps=15,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse',
          '-loop',
          '0'
        );
      } else {
        args.push('-c:v', videoCodec);
        if (videoCodec === 'libx264' || videoCodec === 'libx265') {
          args.push('-crf', '16', '-preset', 'veryfast', '-pix_fmt', 'yuv420p');
        } else if (videoCodec === 'libvpx-vp9' || videoCodec === 'libvpx') {
          args.push('-crf', '24', '-b:v', '0', '-deadline', 'realtime');
        } else if (videoCodec === 'libaom-av1') {
          args.push('-crf', '28', '-b:v', '0', '-cpu-used', '8');
        } else {
          args.push('-q:v', '3');
        }
      }
    } else {
      args.push('-vn');
    }

    if (media.hasAudio) {
      const audioCodec = sourceFormat?.defaultAudioCodec && sourceFormat.defaultAudioCodec !== 'none'
        ? sourceFormat.defaultAudioCodec
        : 'aac';
      args.push('-c:a', audioCodec);
      if (audioCodec !== 'flac' && audioCodec !== 'pcm_s16le') {
        args.push('-b:a', '256k');
      }
    } else {
      args.push('-an');
    }
    if (outputPath.toLowerCase().endsWith('.mp4') || outputPath.toLowerCase().endsWith('.mov')) {
      args.push('-movflags', '+faststart');
    }
    args.push(outputPath);
    return args;
  }

  if (isStillImage) {
    const imageDuration = isTrimActive
      ? Math.max(0.1, trim.endSec - trim.startSec)
      : Math.max(0.1, media.durationSec || 1);
    args.push('-t', imageDuration.toFixed(3));
  }

  if (isAnimatedImage) {
    const targetFps = quality.fps === 'original' ? 15 : Math.min(30, quality.fps);
    const scaleH = resolutionHeight(quality.resolution) ?? 480;
    if (quality.targetFormat === 'gif') {
      args.push(
        '-vf',
        `fps=${targetFps},scale=-2:'min(${scaleH},ih)':flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`,
        '-loop',
        '0',
        outputPath
      );
    } else {
      args.push(
        '-c:v',
        'libwebp',
        '-vf',
        `fps=${targetFps},scale=-2:'min(${scaleH},ih)':flags=lanczos`,
        '-quality',
        String(Math.max(10, Math.min(100, Math.round((1 - quality.crf / 51) * 100)))),
        '-loop',
        '0',
        '-an',
        outputPath
      );
    }
    return args;
  }

  if (isAudioOnlyOutput || (!media.hasVideo && !isStillImage)) {
    args.push('-vn');
  } else {
    const effectiveVideoMode = quality.videoMode;
    const filters: string[] = [];
    const targetH = resolutionHeight(quality.resolution);
    if (targetH !== null) {
      filters.push(`scale=-2:${targetH}`);
    }
    if (quality.fps !== 'original') {
      filters.push(`fps=${quality.fps}`);
    }

    if (effectiveVideoMode === 'copy' && filters.length === 0) {
      args.push('-c:v', 'copy');
    } else {
      const codec = quality.videoCodec === 'copy' ? 'libx264' : quality.videoCodec;
      args.push('-c:v', codec);

      if (codec === 'libx264' || codec === 'libx265') {
        args.push('-preset', quality.preset, '-pix_fmt', 'yuv420p');
        if (effectiveVideoMode === 'bitrate') {
          args.push('-b:v', `${quality.videoBitrateKbps}k`);
        } else {
          args.push('-crf', String(quality.crf));
        }
      } else if (codec === 'libvpx-vp9' || codec === 'libvpx') {
        if (effectiveVideoMode === 'bitrate') {
          args.push('-b:v', `${quality.videoBitrateKbps}k`);
        } else {
          args.push('-crf', String(Math.min(63, quality.crf + 6)), '-b:v', '0');
        }
        args.push('-deadline', quality.preset === 'slow' ? 'best' : 'realtime');
      } else {
        args.push('-b:v', `${quality.videoBitrateKbps}k`);
      }

      if (filters.length > 0) {
        args.push('-vf', filters.join(','));
      }
    }
  }

  if (!media.hasAudio || quality.audioMode === 'mute') {
    args.push('-an');
  } else if (quality.audioMode === 'copy') {
    args.push('-c:a', 'copy');
  } else {
    const audioCodec = quality.audioCodec || meta?.defaultAudioCodec || 'aac';
    args.push('-c:a', audioCodec);
    if (audioCodec !== 'flac' && audioCodec !== 'pcm_s16le') {
      args.push('-b:a', `${quality.audioBitrateKbps}k`);
    }
    if (quality.audioSampleRate !== 'original') {
      args.push('-ar', String(quality.audioSampleRate));
    }
    if (quality.audioChannels !== 'original') {
      args.push('-ac', String(quality.audioChannels));
    }
  }

  if (isTrimActive && trim.precision === 'lossless_copy') {
    args.push('-avoid_negative_ts', 'make_zero');
  }

  if (quality.faststart && (quality.targetFormat === 'mp4' || quality.targetFormat === 'mov')) {
    args.push('-movflags', '+faststart');
  }

  args.push(outputPath);
  return args;
}

export function canFastMerge(
  items: Array<
    Pick<
      MediaItem,
      'hasVideo' | 'hasAudio' | 'videoCodec' | 'audioCodec' | 'width' | 'height' | 'fps'
    >
  >
): { compatible: boolean; reason?: string } {
  if (items.length < 2) {
    return { compatible: false, reason: 'أضف مقطعين على الأقل للدمج.' };
  }
  const first = items[0];
  for (let i = 1; i < items.length; i++) {
    const cur = items[i];
    if (cur.hasVideo !== first.hasVideo || cur.hasAudio !== first.hasAudio) {
      return {
        compatible: false,
        reason: 'اختلاف مسارات الصوت أو الفيديو بين المقاطع — يُنصح بالدمج الذكي الموحد.',
      };
    }
    if (
      cur.width !== first.width ||
      cur.height !== first.height ||
      (cur.videoCodec || '').toLowerCase() !== (first.videoCodec || '').toLowerCase() ||
      (cur.audioCodec || '').toLowerCase() !== (first.audioCodec || '').toLowerCase()
    ) {
      return {
        compatible: false,
        reason: 'اختلاف الدقة أو الترميز بين المقاطع — سيقوم الدمج الذكي بتوحيدها تلقائياً.',
      };
    }
    if (first.fps && cur.fps && Math.abs(first.fps - cur.fps) > 0.5) {
      return {
        compatible: false,
        reason: 'اختلاف معدل الإطارات بين المقاطع — يُنصح بالدمج الذكي الموحد.',
      };
    }
  }
  return { compatible: true };
}

export function buildFastMergeArgs(params: {
  concatListPath: string;
  outputPath: string;
  faststart?: boolean;
}): string[] {
  const args = [
    '-y',
    '-hide_banner',
    '-threads',
    '0',
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    params.concatListPath,
    '-c',
    'copy',
  ];
  const lower = params.outputPath.toLowerCase();
  if (params.faststart !== false && (lower.endsWith('.mp4') || lower.endsWith('.mov'))) {
    args.push('-movflags', '+faststart');
  }
  args.push(params.outputPath);
  return args;
}

export function buildUnifiedMergeArgs(params: {
  clips: Array<{ path: string; hasVideo: boolean; hasAudio: boolean; durationSec: number }>;
  outputPath: string;
  targetFormat: string;
  width: number;
  height: number;
  fps: number;
  crf: number;
  preset: 'ultrafast' | 'superfast' | 'veryfast' | 'faster' | 'fast' | 'medium' | 'slow';
  faststart?: boolean;
}): string[] {
  const { clips, outputPath, targetFormat, crf, preset } = params;
  const safeW = Math.max(2, Math.round(params.width / 2) * 2);
  const safeH = Math.max(2, Math.round(params.height / 2) * 2);
  const safeFps = Math.max(1, Math.round(params.fps));

  const args: string[] = ['-y', '-hide_banner', '-threads', '0'];
  for (const clip of clips) {
    args.push('-i', clip.path);
  }

  const filterParts: string[] = [];
  const concatInputs: string[] = [];

  clips.forEach((clip, idx) => {
    filterParts.push(
      `[${idx}:v]scale=${safeW}:${safeH}:force_original_aspect_ratio=decrease,pad=${safeW}:${safeH}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${safeFps},format=yuv420p[v${idx}]`
    );
    if (clip.hasAudio) {
      filterParts.push(`[${idx}:a]aresample=48000,aformat=channel_layouts=stereo[a${idx}]`);
    } else {
      const dur = Math.max(0.1, clip.durationSec || 1).toFixed(3);
      filterParts.push(`anullsrc=r=48000:cl=stereo:d=${dur}[a${idx}]`);
    }
    concatInputs.push(`[v${idx}][a${idx}]`);
  });

  filterParts.push(`${concatInputs.join('')}concat=n=${clips.length}:v=1:a=1[outv][outa]`);

  args.push('-filter_complex', filterParts.join(';'));
  args.push('-map', '[outv]', '-map', '[outa]');

  if (targetFormat === 'webm') {
    args.push(
      '-c:v',
      'libvpx-vp9',
      '-crf',
      String(Math.min(63, crf + 6)),
      '-b:v',
      '0',
      '-deadline',
      preset === 'slow' ? 'best' : 'realtime',
      '-c:a',
      'libopus',
      '-b:a',
      '192k'
    );
  } else {
    args.push(
      '-c:v',
      'libx264',
      '-preset',
      preset,
      '-crf',
      String(crf),
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '192k'
    );
  }

  if (params.faststart !== false && (targetFormat === 'mp4' || targetFormat === 'mov')) {
    args.push('-movflags', '+faststart');
  }

  args.push(outputPath);
  return args;
}

export function formatCommandPreview(args: string[]): string {
  return `ffmpeg ${args.map((a) => (a.includes(' ') ? `"${a}"` : a)).join(' ')}`;
}

export function parseFfmpegProgressLine(
  line: string,
  totalDurationSec: number
): { currentTimeSec: number; progress: number; speed: string; fps: number } | null {
  const timeMatch = line.match(/time=(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
  if (!timeMatch) return null;

  const hours = Number(timeMatch[1]);
  const mins = Number(timeMatch[2]);
  const secs = Number(timeMatch[3]);
  const currentTimeSec = hours * 3600 + mins * 60 + secs;

  const speedMatch = line.match(/speed=\s*([\d.]+x)/);
  const fpsMatch = line.match(/fps=\s*([\d.]+)/);

  const safeTotal = Math.max(0.1, totalDurationSec);
  const progress = Math.max(0, Math.min(99, Math.round((currentTimeSec / safeTotal) * 100)));

  return {
    currentTimeSec,
    progress,
    speed: speedMatch ? speedMatch[1] : '1.0x',
    fps: fpsMatch ? Number(fpsMatch[1]) : 0,
  };
}
