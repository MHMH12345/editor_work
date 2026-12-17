import express from 'express';
import { createServer as createViteServer } from 'vite';
import multer from 'multer';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import type {
  CapabilitiesResponse,
  CodecCapability,
  ComposeRequestPayload,
  ConversionJob,
  EncodingSpeedPreset,
  FormatCapability,
  MediaItem,
  MediaKind,
  MediaStreamInfo,
  MergeMode,
  MergeResolution,
  OperationMode,
  QualityConfig,
  SystemFontInfo,
  TrimConfig,
} from './shared/ffmpegTypes';
import {
  buildFastMergeArgs,
  buildFfmpegArgs,
  buildUnifiedMergeArgs,
  clampTrimRange,
  formatCommandPreview,
  formatTimecode,
  getFormatMeta,
  parseFfmpegProgressLine,
  resolveOutputExtension,
} from './src/utils/ffmpegCommand';
import {
  buildComposeArgs,
  computeComposeDimensions,
  type ResolvedAudioInput,
  type ResolvedOverlayInput,
  type ResolvedTextLayerInput,
  type ResolvedVisualInput,
} from './src/utils/composeFfmpeg';

const execFileAsync = promisify(execFile);

const ROOT_DIR = process.cwd();
const STORAGE_DIR = path.join(ROOT_DIR, 'storage');
const UPLOADS_DIR = path.join(STORAGE_DIR, 'uploads');
const SAMPLES_DIR = path.join(STORAGE_DIR, 'samples');
const OUTPUTS_DIR = path.join(STORAGE_DIR, 'outputs');
const CACHE_DIR = path.join(STORAGE_DIR, 'cache');
const THUMBS_DIR = path.join(STORAGE_DIR, 'thumbs');

for (const dir of [STORAGE_DIR, UPLOADS_DIR, SAMPLES_DIR, OUTPUTS_DIR, CACHE_DIR, THUMBS_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

function resolveBinary(name: 'ffmpeg' | 'ffprobe'): string {
  const envOverride = name === 'ffmpeg' ? process.env.FFMPEG_PATH : process.env.FFPROBE_PATH;
  if (envOverride && fs.existsSync(envOverride)) {
    return envOverride;
  }

  const exeNames = process.platform === 'win32' ? [`${name}.exe`, name] : [name, `${name}.exe`];
  const candidateDirs = [
    path.join(ROOT_DIR, 'ffmpeg'),
    path.join(ROOT_DIR, 'ffmpeg', 'bin'),
    path.join(ROOT_DIR, 'bin'),
  ];

  for (const dir of candidateDirs) {
    for (const exe of exeNames) {
      const fullPath = path.join(dir, exe);
      if (fs.existsSync(fullPath)) {
        return fullPath;
      }
    }
  }

  return name;
}

const FFMPEG_BIN = resolveBinary('ffmpeg');
const FFPROBE_BIN = resolveBinary('ffprobe');

const mediaStore = new Map<string, { item: MediaItem; filePath: string }>();
const jobsStore = new Map<string, ConversionJob>();
const activeProcesses = new Map<string, ChildProcess>();
const previewBuildPromises = new Map<string, Promise<string>>();

function cleanupMediaArtifacts(mediaId: string): void {
  const cleanup = () => {
    for (const filename of [
      `${mediaId}.mp4`,
      `${mediaId}.m4a`,
      `${mediaId}.mp4.tmp.mp4`,
      `${mediaId}.m4a.tmp.m4a`,
    ]) {
      fs.rm(path.join(CACHE_DIR, filename), { force: true }, () => {});
    }
    fs.rm(path.join(THUMBS_DIR, mediaId), { recursive: true, force: true }, () => {});
  };

  const pendingPreview = previewBuildPromises.get(mediaId);
  previewBuildPromises.delete(mediaId);
  if (pendingPreview) {
    void pendingPreview.then(cleanup, cleanup);
  } else {
    cleanup();
  }
}
let cachedCapabilities: CapabilitiesResponse | null = null;
let cachedFonts: SystemFontInfo[] | null = null;

function parseFraction(rateStr?: string): number | undefined {
  if (!rateStr || rateStr === '0/0') return undefined;
  const parts = rateStr.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return Number((num / den).toFixed(2));
    }
  }
  const val = Number(rateStr);
  return Number.isFinite(val) && val > 0 ? Number(val.toFixed(2)) : undefined;
}

function isBrowserNativePlayable(
  ext: string,
  videoCodec?: string,
  audioCodec?: string,
  hasVideo?: boolean
): boolean {
  const cleanExt = ext.toLowerCase().replace('.', '');
  const v = (videoCodec || '').toLowerCase();
  const a = (audioCodec || '').toLowerCase();

  if (!hasVideo) {
    return ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus', 'webm'].includes(cleanExt);
  }

  if (cleanExt === 'mp4' || cleanExt === 'm4v') {
    const vOk = !v || v === 'h264' || v === 'vp9' || v === 'av1';
    const aOk = !a || a === 'aac' || a === 'mp3' || a === 'opus' || a === 'flac';
    return vOk && aOk;
  }

  if (cleanExt === 'webm') {
    const vOk = !v || v === 'vp8' || v === 'vp9' || v === 'av1';
    const aOk = !a || a === 'opus' || a === 'vorbis';
    return vOk && aOk;
  }

  return false;
}

async function probeMedia(
  filePath: string,
  id: string,
  originalName: string,
  isSample = false
): Promise<MediaItem> {
  const stat = fs.statSync(filePath);
  const { stdout } = await execFileAsync(FFPROBE_BIN, [
    '-v',
    'quiet',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    filePath,
  ]);

  const parsed = JSON.parse(stdout) as {
    format?: {
      duration?: string;
      format_name?: string;
      format_long_name?: string;
      bit_rate?: string;
    };
    streams?: Array<{
      index: number;
      codec_type?: string;
      codec_name?: string;
      codec_long_name?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
      avg_frame_rate?: string;
      bit_rate?: string;
      sample_rate?: string;
      channels?: number;
      channel_layout?: string;
      pix_fmt?: string;
      duration?: string;
      duration_ts?: string | number;
      time_base?: string;
      tags?: { language?: string };
    }>;
  };

  const streams: MediaStreamInfo[] = (parsed.streams || []).map((s) => ({
    index: s.index,
    codecType: (s.codec_type as MediaStreamInfo['codecType']) || 'data',
    codecName: s.codec_name || 'unknown',
    codecLongName: s.codec_long_name,
    width: s.width,
    height: s.height,
    fps: parseFraction(s.avg_frame_rate) || parseFraction(s.r_frame_rate),
    bitrate: s.bit_rate ? Number(s.bit_rate) : undefined,
    sampleRate: s.sample_rate ? Number(s.sample_rate) : undefined,
    channels: s.channels,
    channelLayout: s.channel_layout,
    pixelFormat: s.pix_fmt,
    language: s.tags?.language,
  }));

  const ext = (path.extname(originalName) || path.extname(filePath)).toLowerCase();
  const formatNameStr = (parsed.format?.format_name || ext.replace('.', '')).toLowerCase();
  const isStaticImageExt = ['.png', '.jpg', '.jpeg', '.bmp', '.webp'].includes(ext);
  const isGifExt = ext === '.gif' || formatNameStr === 'gif';
  const anyVisualStream = streams.find((s) => s.codecType === 'video');
  const videoStream =
    isStaticImageExt || isGifExt
      ? anyVisualStream
      : streams.find((s) => s.codecType === 'video' && s.codecName !== 'mjpeg' && s.codecName !== 'png');
  const audioStream = streams.find((s) => s.codecType === 'audio');

  const kind: MediaKind = isGifExt
    ? 'gif'
    : isStaticImageExt
      ? 'image'
      : videoStream
        ? 'video'
        : audioStream
          ? 'audio'
          : 'image';

  const hasVideo = kind === 'video' || kind === 'gif';
  const hasAudio = Boolean(audioStream) && kind !== 'image' && kind !== 'gif';

  const formatDurationSec = Number(parsed.format?.duration || 0);
  const streamDurationSec = Math.max(0, ...(parsed.streams || []).map((stream) => {
    const directDuration = Number(stream.duration || 0);
    if (Number.isFinite(directDuration) && directDuration > 0) return directDuration;

    const ticks = Number(stream.duration_ts);
    const [timeBaseNumerator, timeBaseDenominator] = (stream.time_base || '').split('/').map(Number);
    if (
      Number.isFinite(ticks) && ticks > 0
      && Number.isFinite(timeBaseNumerator) && timeBaseNumerator > 0
      && Number.isFinite(timeBaseDenominator) && timeBaseDenominator > 0
    ) {
      return (ticks * timeBaseNumerator) / timeBaseDenominator;
    }
    return 0;
  }));
  const safeFormatDurationSec = Number.isFinite(formatDurationSec) && formatDurationSec > 0
    ? formatDurationSec
    : 0;
  // Some containers report an incomplete format duration while individual
  // streams carry a longer, valid duration. Preserve the actual latest stream end.
  let durationSec = Math.max(safeFormatDurationSec, streamDurationSec);
  if (kind === 'image') durationSec = 5;
  if (kind === 'gif' && durationSec <= 0) durationSec = 3;
  const bitrate = Number(parsed.format?.bit_rate || 0) || 0;

  const nativePlayable =
    kind === 'image' || kind === 'gif'
      ? true
      : isBrowserNativePlayable(ext, videoStream?.codecName, audioStream?.codecName, hasVideo);

  return {
    id,
    filename: path.basename(filePath),
    originalName,
    sizeBytes: stat.size,
    durationSec: Number(durationSec.toFixed(3)),
    formatName: parsed.format?.format_name || ext.replace('.', ''),
    formatLongName: parsed.format?.format_long_name || ext.replace('.', '').toUpperCase(),
    bitrate,
    kind,
    hasVideo,
    hasAudio,
    width: videoStream?.width,
    height: videoStream?.height,
    fps: kind === 'image' ? undefined : videoStream?.fps,
    videoCodec: videoStream?.codecName,
    audioCodec: audioStream?.codecName,
    nativePlayable,
    streams,
    createdAt: new Date().toISOString(),
    isSample,
  };
}

async function ensureSampleMedia(): Promise<void> {
  const samples: Array<{
    id: string;
    filename: string;
    displayName: string;
    args: string[];
  }> = [
    {
      id: 'sample-mp4-hd',
      filename: 'studio_demo_720p.mp4',
      displayName: 'studio_demo_720p.mp4',
      args: [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=1280x720:rate=30:duration=8',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:sample_rate=48000:duration=8',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-crf',
        '20',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-movflags',
        '+faststart',
      ],
    },
    {
      id: 'sample-mkv-cinema',
      filename: 'cinema_master.mkv',
      displayName: 'cinema_master.mkv',
      args: [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'smptebars=size=1280x720:rate=24:duration=6',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=528:sample_rate=48000:duration=6',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-crf',
        '19',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
      ],
    },
    {
      id: 'sample-flac-audio',
      filename: 'master_soundtrack.flac',
      displayName: 'master_soundtrack.flac',
      args: [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=330:sample_rate=48000:duration=10',
        '-c:a',
        'flac',
      ],
    },
    {
      id: 'sample-backdrop-png',
      filename: 'studio_backdrop.png',
      displayName: 'studio_backdrop.png',
      args: [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'mandelbrot=size=1280x720',
        '-frames:v',
        '1',
      ],
    },
    {
      id: 'sample-scene2-png',
      filename: 'studio_scene_2.png',
      displayName: 'studio_scene_2.png',
      args: [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'yuvtestsrc=size=1280x720',
        '-frames:v',
        '1',
      ],
    },
    {
      id: 'sample-sticker-gif',
      filename: 'spark_sticker.gif',
      displayName: 'spark_sticker.gif',
      args: [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=200x200:rate=12:duration=3',
        '-vf',
        'fps=12,scale=200:200,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse',
        '-loop',
        '0',
      ],
    },
  ];

  for (const s of samples) {
    const outPath = path.join(SAMPLES_DIR, s.filename);
    if (!fs.existsSync(outPath)) {
      try {
        await execFileAsync(FFMPEG_BIN, [...s.args, outPath]);
      } catch (err) {
        console.error(`Failed generating sample ${s.filename}:`, err);
        continue;
      }
    }
    try {
      const item = await probeMedia(outPath, s.id, s.displayName, true);
      mediaStore.set(s.id, { item, filePath: outPath });
    } catch (err) {
      console.error(`Failed probing sample ${s.filename}:`, err);
    }
  }
}

async function getCapabilities(): Promise<CapabilitiesResponse> {
  if (cachedCapabilities) return cachedCapabilities;

  const [verOut, fmtOut, codecOut] = await Promise.all([
    execFileAsync(FFMPEG_BIN, ['-version']),
    execFileAsync(FFMPEG_BIN, ['-hide_banner', '-formats']),
    execFileAsync(FFMPEG_BIN, ['-hide_banner', '-codecs']),
  ]);

  const ffmpegVersion = verOut.stdout.split('\n')[0]?.trim() || 'FFmpeg';

  const formats: FormatCapability[] = [];
  let inFormats = false;
  for (const line of fmtOut.stdout.split('\n')) {
    if (line.trim().startsWith('--')) {
      inFormats = true;
      continue;
    }
    if (!inFormats) continue;
    const match = line.match(/^\s*([D\s])([E\s])\s+(\S+)\s+(.*)$/);
    if (match) {
      formats.push({
        demuxing: match[1] === 'D',
        muxing: match[2] === 'E',
        name: match[3].trim(),
        description: match[4].trim(),
      });
    }
  }

  const codecs: CodecCapability[] = [];
  let inCodecs = false;
  for (const line of codecOut.stdout.split('\n')) {
    if (line.trim().startsWith('-------')) {
      inCodecs = true;
      continue;
    }
    if (!inCodecs) continue;
    const match = line.match(/^\s*([D.])([E.])([VAS])([I.])([L.])([S.])\s+(\S+)\s+(.*)$/);
    if (match) {
      const typeChar = match[3];
      codecs.push({
        decoding: match[1] === 'D',
        encoding: match[2] === 'E',
        type: typeChar === 'V' ? 'video' : typeChar === 'A' ? 'audio' : 'subtitle',
        name: match[7].trim(),
        description: match[8].trim(),
      });
    }
  }

  cachedCapabilities = { ffmpegVersion, formats, codecs };
  return cachedCapabilities;
}

function streamFileWithRanges(
  req: express.Request,
  res: express.Response,
  filePath: string,
  contentType: string
): void {
  const stat = fs.statSync(filePath);
  const total = stat.size;
  const range = req.headers.range;

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/i.exec(range.trim());
    if (!match || (!match[1] && !match[2]) || total <= 0) {
      res.status(416).set('Content-Range', `bytes */${total}`).end();
      return;
    }

    let start: number;
    let end: number;
    if (!match[1]) {
      const suffixLength = Number(match[2]);
      if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
        res.status(416).set('Content-Range', `bytes */${total}`).end();
        return;
      }
      start = Math.max(0, total - suffixLength);
      end = total - 1;
    } else {
      start = Number(match[1]);
      end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
    }

    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      start >= total ||
      end < start
    ) {
      res.status(416).set('Content-Range', `bytes */${total}`).end();
      return;
    }

    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': contentType,
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Length': total,
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
  });
  fs.createReadStream(filePath).pipe(res);
}

function guessMimeType(filename: string, kind: MediaItem['kind']): string {
  const ext = path.extname(filename).toLowerCase();
  const map: Record<string, string> = {
    '.mp4': 'video/mp4',
    '.m4v': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.mkv': 'video/x-matroska',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.ogg': 'audio/ogg',
    '.opus': 'audio/opus',
    '.flac': 'audio/flac',
    '.m4a': 'audio/mp4',
    '.aac': 'audio/aac',
    '.gif': 'image/gif',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.bmp': 'image/bmp',
    '.webp': 'image/webp',
  };
  return map[ext] || (kind === 'audio' ? 'audio/mpeg' : kind === 'image' ? 'image/png' : 'video/mp4');
}

async function ensurePlayablePreview(entry: { item: MediaItem; filePath: string }): Promise<{
  streamPath: string;
  mimeType: string;
}> {
  const { item, filePath } = entry;
  if (item.nativePlayable) {
    return { streamPath: filePath, mimeType: guessMimeType(filePath, item.kind) };
  }

  const cachedExt = item.kind === 'audio' ? '.m4a' : '.mp4';
  const cachedPath = path.join(CACHE_DIR, `${item.id}${cachedExt}`);
  if (fs.existsSync(cachedPath) && fs.statSync(cachedPath).size > 0) {
    return {
      streamPath: cachedPath,
      mimeType: item.kind === 'audio' ? 'audio/mp4' : 'video/mp4',
    };
  }

  const existing = previewBuildPromises.get(item.id);
  if (existing) {
    const resolved = await existing;
    return {
      streamPath: resolved,
      mimeType: item.kind === 'audio' ? 'audio/mp4' : 'video/mp4',
    };
  }

  const tempPath = `${cachedPath}.tmp${cachedExt}`;
  const buildPromise = (async () => {
    const args: string[] = ['-y', '-hide_banner', '-i', filePath];

    if (item.kind === 'audio') {
      args.push('-vn', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', tempPath);
    } else {
      const canCopyV = item.videoCodec === 'h264';
      const canCopyA = item.audioCodec === 'aac' || item.audioCodec === 'mp3';
      if (canCopyV) {
        args.push('-c:v', 'copy');
      } else {
        args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '22', '-pix_fmt', 'yuv420p');
      }
      if (item.hasAudio) {
        args.push(...(canCopyA ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '160k']));
      } else {
        args.push('-an');
      }
      args.push('-movflags', '+faststart', tempPath);
    }

    await execFileAsync(FFMPEG_BIN, args);
    fs.renameSync(tempPath, cachedPath);
    previewBuildPromises.delete(item.id);
    return cachedPath;
  })().catch((err) => {
    previewBuildPromises.delete(item.id);
    fs.rm(tempPath, { force: true }, () => {});
    throw err;
  });

  previewBuildPromises.set(item.id, buildPromise);
  const resolved = await buildPromise;
  return {
    streamPath: resolved,
    mimeType: item.kind === 'audio' ? 'audio/mp4' : 'video/mp4',
  };
}

async function generateFilmstripFrames(
  entry: { item: MediaItem; filePath: string },
  count = 10
): Promise<string[]> {
  if (!entry.item.hasVideo || entry.item.durationSec <= 0) return [];

  const folder = path.join(THUMBS_DIR, entry.item.id);
  fs.mkdirSync(folder, { recursive: true });

  const existing = fs
    .readdirSync(folder)
    .filter((f) => f.startsWith('frame_') && f.endsWith('.jpg'))
    .sort();
  if (existing.length >= Math.min(count, 12)) {
    return existing.map((f) => `/api/media/${entry.item.id}/frame/${f}`);
  }

  const dur = Math.max(0.5, entry.item.durationSec);
  const fps = Math.max(0.1, count / dur);

  await execFileAsync(FFMPEG_BIN, [
    '-y',
    '-hide_banner',
    '-i',
    entry.filePath,
    '-vf',
    `fps=${fps.toFixed(4)},scale=192:-2`,
    '-frames:v',
    String(count),
    '-q:v',
    '4',
    path.join(folder, 'frame_%02d.jpg'),
  ]);

  const files = fs
    .readdirSync(folder)
    .filter((f) => f.endsWith('.jpg'))
    .sort();
  return files.map((f) => `/api/media/${entry.item.id}/frame/${f}`);
}

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || '';
    const safeId = crypto.randomUUID();
    cb(null, `${safeId}${ext}`);
  },
});

const upload = multer({
  storage: uploadStorage,
  limits: { fileSize: 1024 * 1024 * 1024 },
});

async function getSystemFonts(): Promise<SystemFontInfo[]> {
  if (cachedFonts) return cachedFonts;
  const fontsMap = new Map<string, SystemFontInfo>();
  const builtins = [
    'IBM Plex Sans Arabic',
    'Tahoma',
    'Segoe UI',
    'Arial',
    'Cairo',
    'Times New Roman',
    'Simplified Arabic',
    'Traditional Arabic',
    'Courier New',
    'Impact',
    'Georgia',
    'Verdana',
  ];
  for (const f of builtins) {
    fontsMap.set(f.toLowerCase(), { family: f, source: 'builtin' });
  }

  try {
    if (process.platform === 'win32') {
      const winDirs = [
        path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts'),
        process.env.LOCALAPPDATA
          ? path.join(process.env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts')
          : '',
      ].filter(Boolean);

      for (const dir of winDirs) {
        if (!fs.existsSync(dir)) continue;
        for (const file of fs.readdirSync(dir)) {
          if (!/\.(ttf|otf|ttc)$/i.test(file)) continue;
          const rawName = path
            .basename(file, path.extname(file))
            .replace(/[-_](Regular|Bold|Italic|Light|Medium|SemiBold|Black)$/i, '')
            .replace(/([a-z])([A-Z])/g, '$1 $2')
            .trim();
          if (rawName.length >= 2 && !fontsMap.has(rawName.toLowerCase())) {
            fontsMap.set(rawName.toLowerCase(), { family: rawName, source: 'windows' });
          }
        }
      }
    } else {
      const { stdout } = await execFileAsync('fc-list', [':', 'family']).catch(() => ({
        stdout: '',
      }));
      for (const line of stdout.split('\n')) {
        const primary = line.split(',')[0]?.trim();
        if (primary && primary.length >= 2 && !fontsMap.has(primary.toLowerCase())) {
          fontsMap.set(primary.toLowerCase(), { family: primary, source: 'system' });
        }
      }
    }
  } catch {
    // Built-in defaults already populated
  }

  cachedFonts = Array.from(fontsMap.values());
  return cachedFonts;
}

function removePartialOutput(filePath: string): void {
  for (const target of [filePath, `${filePath}.complete.json`, `${filePath}.complete.json.tmp`]) {
    try {
      if (fs.existsSync(target)) fs.unlinkSync(target);
    } catch (err) {
      console.error('Could not remove incomplete output:', target, (err as Error).message);
    }
  }
}

async function finalizeOutputJob(
  job: ConversionJob,
  jobId: string,
  outputPath: string,
  outputFilename: string
): Promise<void> {
  try {
    const outStat = fs.statSync(outputPath);
    if (!outStat.isFile() || outStat.size <= 0) {
      throw new Error('ملف التصدير فارغ أو غير صالح.');
    }

    const outMediaId = `out-${jobId}`;
    const outItem = await probeMedia(outputPath, outMediaId, outputFilename, false);
    if (job.status === 'cancelled') {
      removePartialOutput(outputPath);
      return;
    }

    // Persist an atomic completion marker only after FFprobe validates the
    // finished output. It distinguishes completed renders from files left by
    // a power loss or a terminated FFmpeg process.
    const completedAt = new Date().toISOString();
    const markerPath = `${outputPath}.complete.json`;
    const markerTempPath = `${markerPath}.tmp`;
    fs.writeFileSync(markerTempPath, JSON.stringify({
      version: 1,
      jobId,
      outputFilename,
      sizeBytes: outStat.size,
      durationSec: outItem.durationSec,
      completedAt,
    }), 'utf8');
    fs.renameSync(markerTempPath, markerPath);

    // Publish the media item before reporting completion. The client refreshes
    // its library as soon as it sees a completed job.
    mediaStore.set(outMediaId, { item: outItem, filePath: outputPath });
    job.outputSizeBytes = outStat.size;
    job.completedAt = completedAt;
    job.progress = 100;
    job.status = 'completed';
  } catch (err) {
    if (job.status === 'cancelled') {
      removePartialOutput(outputPath);
      return;
    }
    removePartialOutput(outputPath);
    job.status = 'failed';
    job.errorMessage = `تعذر التحقق من الملف الناتج: ${(err as Error).message}`;
  }
}

async function restoreUploadedMedia() {
  // Files created before this marker are legacy outputs. New outputs must have
  // a completion sidecar or they are treated as interrupted renders.
  const completionCutoffPath = path.join(OUTPUTS_DIR, '.framepro-completion-v1');
  if (!fs.existsSync(completionCutoffPath)) {
    fs.writeFileSync(completionCutoffPath, new Date().toISOString(), 'utf8');
  }
  const legacyOutputCutoffMs = fs.statSync(completionCutoffPath).mtimeMs;

  const files = fs.readdirSync(UPLOADS_DIR).filter((name) => !name.endsWith('.json'));
  for (const filename of files) {
    const filePath = path.join(UPLOADS_DIR, filename);
    if (!fs.statSync(filePath).isFile()) continue;
    const id = path.basename(filename, path.extname(filename));
    const metadataPath = path.join(UPLOADS_DIR, id + '.json');
    let originalName = filename;
    try {
      if (fs.existsSync(metadataPath)) {
        const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8')) as { originalName?: string };
        if (metadata.originalName) originalName = metadata.originalName;
      }
      const item = await probeMedia(filePath, id, originalName, false);
      mediaStore.set(id, { item, filePath });
    } catch (err) {
      console.error('Could not restore uploaded media "' + filename + '":', (err as Error).message);
    }
  }

  // Completed exports are kept outside uploads; restore them so the media library
  // does not appear to lose rendered files after a server restart.
  const outputFiles = fs.readdirSync(OUTPUTS_DIR).filter((name) => {
    const filePath = path.join(OUTPUTS_DIR, name);
    return fs.statSync(filePath).isFile()
      && !name.startsWith('.')
      && !name.endsWith('.tmp')
      && !name.endsWith('.complete.json');
  });
  for (const filename of outputFiles) {
    const filePath = path.join(OUTPUTS_DIR, filename);
    const baseName = path.basename(filename, path.extname(filename));
    const jobId = baseName.match(/([a-f0-9]{8})$/i)?.[1];
    const id = jobId ? 'out-' + jobId : 'out-' + baseName;
    try {
      const stat = fs.statSync(filePath);
      const markerPath = `${filePath}.complete.json`;
      if (fs.existsSync(markerPath)) {
        const marker = JSON.parse(fs.readFileSync(markerPath, 'utf8')) as {
          version?: number;
          outputFilename?: string;
          sizeBytes?: number;
          durationSec?: number;
        };
        if (marker.version !== 1 || marker.outputFilename !== filename || marker.sizeBytes !== stat.size) {
          throw new Error('بيانات اكتمال التصدير لا تطابق الملف الموجود.');
        }
        const item = await probeMedia(filePath, id, filename, false);
        if (Number.isFinite(marker.durationSec) && Math.abs(item.durationSec - Number(marker.durationSec)) > 0.1) {
          throw new Error('مدة الملف الناتج لا تطابق مدة التصدير المسجلة.');
        }
        mediaStore.set(id, { item, filePath });
      } else if (stat.mtimeMs >= legacyOutputCutoffMs) {
        throw new Error('ملف ناتج بدون علامة اكتمال؛ ربما توقفت عملية التصدير قبل انتهائها.');
      } else {
        const item = await probeMedia(filePath, id, filename, false);
        mediaStore.set(id, { item, filePath });
      }
    } catch (err) {
      console.error('Could not restore output "' + filename + '":', (err as Error).message);
      removePartialOutput(filePath);
    }
  }
}

async function startServer() {
  await restoreUploadedMedia();
  getCapabilities().catch((err) => console.error('Capabilities warm error:', err));
  getSystemFonts().catch((err) => console.error('Fonts warm error:', err));

  const app = express();
  app.use(express.json({ limit: '30mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/fonts', async (_req, res) => {
    const fonts = await getSystemFonts();
    res.json({ fonts });
  });

  app.get('/api/capabilities', async (_req, res) => {
    try {
      const caps = await getCapabilities();
      res.json(caps);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/media', (_req, res) => {
    const items = Array.from(mediaStore.values())
      .map((v) => v.item)
      .sort((a, b) => {
        if (Boolean(a.isSample) !== Boolean(b.isSample)) {
          return a.isSample ? 1 : -1;
        }
        if (a.kind !== b.kind) {
          return a.kind === 'video' ? -1 : 1;
        }
        return b.createdAt.localeCompare(a.createdAt);
      });
    res.json({ items });
  });

  app.post('/api/media/upload', upload.single('file'), async (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'لم يتم إرفاق أي ملف للرفع.' });
      return;
    }

    const id = path.basename(req.file.filename, path.extname(req.file.filename));
    const originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');

    try {
      const item = await probeMedia(req.file.path, id, originalName, false);
      fs.writeFileSync(path.join(UPLOADS_DIR, `${id}.json`), JSON.stringify({ originalName }), 'utf8');
      mediaStore.set(id, { item, filePath: req.file.path });
      res.status(201).json({ item });
    } catch (err) {
      fs.unlink(req.file.path, () => {});
      res.status(422).json({
        error: `تعذر قراءة الملف بواسطة FFprobe. تأكد من أنه ملف وسائط صالح. (${(err as Error).message})`,
      });
    }
  });

  app.delete('/api/media/:id', async (req, res) => {
    const entry = mediaStore.get(req.params.id);
    if (!entry) {
      res.status(404).json({ error: 'الملف غير موجود.' });
      return;
    }

    try {
      const pendingPreview = previewBuildPromises.get(req.params.id);
      if (pendingPreview) await pendingPreview.catch(() => {});

      if (!entry.item.isSample) {
        await fs.promises.rm(entry.filePath, { force: true });
        await fs.promises.rm(`${entry.filePath}.complete.json`, { force: true });
        await fs.promises.rm(`${entry.filePath}.complete.json.tmp`, { force: true });
        await fs.promises.rm(path.join(UPLOADS_DIR, `${entry.item.id}.json`), { force: true });
      }

      mediaStore.delete(req.params.id);
      cleanupMediaArtifacts(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: `تعذر حذف الملف من القرص: ${(err as Error).message}` });
    }
  });

  app.get('/api/media/:id/stream', async (req, res) => {
    const entry = mediaStore.get(req.params.id);
    if (!entry || !fs.existsSync(entry.filePath)) {
      res.status(404).json({ error: 'الملف غير موجود.' });
      return;
    }

    try {
      const { streamPath, mimeType } = await ensurePlayablePreview(entry);
      streamFileWithRanges(req, res, streamPath, mimeType);
    } catch (err) {
      res.status(500).json({ error: `تعذر تجهيز بث المعاينة: ${(err as Error).message}` });
    }
  });

  app.get('/api/media/:id/filmstrip', async (req, res) => {
    const entry = mediaStore.get(req.params.id);
    if (!entry) {
      res.status(404).json({ frames: [] });
      return;
    }

    try {
      const frames = await generateFilmstripFrames(entry, 16);
      res.json({ frames });
    } catch (err) {
      res.json({ frames: [], error: (err as Error).message });
    }
  });

  app.get('/api/media/:id/frame-at', async (req, res) => {
    const entry = mediaStore.get(req.params.id);
    if (!entry || !fs.existsSync(entry.filePath) || !entry.item.hasVideo) {
      res.status(404).end();
      return;
    }

    const rawT = Number(req.query.t);
    const fps = entry.item.fps && entry.item.fps > 0 ? entry.item.fps : 24;
    const eofMargin = Math.max(0.12, 2.5 / fps);
    const dur = entry.item.durationSec || 1;
    const maxT = Math.max(0, dur - eofMargin);
    const safeT = Number.isFinite(rawT) ? Math.max(0, Math.min(maxT, rawT)) : 0;
    const msKey = Math.round(safeT * 1000);

    const folder = path.join(THUMBS_DIR, entry.item.id);
    fs.mkdirSync(folder, { recursive: true });
    const framePath = path.join(folder, `at_${msKey}.jpg`);

    try {
      if (!fs.existsSync(framePath)) {
        await execFileAsync(FFMPEG_BIN, [
          '-y',
          '-hide_banner',
          '-ss',
          formatTimecode(safeT),
          '-i',
          entry.filePath,
          '-frames:v',
          '1',
          '-vf',
          'scale=320:-2',
          '-q:v',
          '3',
          framePath,
        ]);

        if (!fs.existsSync(framePath)) {
          await execFileAsync(FFMPEG_BIN, [
            '-y',
            '-hide_banner',
            '-sseof',
            '-0.25',
            '-i',
            entry.filePath,
            '-frames:v',
            '1',
            '-vf',
            'scale=320:-2',
            '-q:v',
            '3',
            framePath,
          ]);
        }
      }
      if (!fs.existsSync(framePath)) {
        res.status(404).end();
        return;
      }
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.sendFile(framePath);
    } catch {
      res.status(500).end();
    }
  });

  app.get('/api/media/:id/frame/:frameName', (req, res) => {
    const safeId = path.basename(req.params.id);
    if (safeId !== req.params.id || !mediaStore.has(safeId)) {
      res.status(404).end();
      return;
    }
    const safeFrame = path.basename(req.params.frameName);
    const framePath = path.join(THUMBS_DIR, safeId, safeFrame);
    if (!fs.existsSync(framePath)) {
      res.status(404).end();
      return;
    }
    res.sendFile(framePath);
  });

  app.get('/api/jobs', (_req, res) => {
    const jobs = Array.from(jobsStore.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    res.json({ jobs });
  });

  app.post('/api/jobs', (req, res) => {
    const { mediaId, mode, trim, quality } = req.body as {
      mediaId?: string;
      mode?: OperationMode;
      trim?: TrimConfig;
      quality?: QualityConfig;
    };

    if (!mediaId || !mode || !trim || !quality) {
      res.status(400).json({ error: 'بيانات مهمة التحويل غير مكتملة.' });
      return;
    }

    const entry = mediaStore.get(mediaId);
    if (!entry || !fs.existsSync(entry.filePath)) {
      res.status(404).json({ error: 'الملف المصدر غير موجود.' });
      return;
    }

    const outputMeta = getFormatMeta(quality.targetFormat);
    if (mode !== 'trim' && outputMeta?.audioOnly && !entry.item.hasAudio) {
      res.status(400).json({ error: 'الملف المصدر لا يحتوي على مسار صوتي يمكن تصديره.' });
      return;
    }
    if (mode !== 'trim' && outputMeta?.category === 'image' && entry.item.kind === 'audio') {
      res.status(400).json({ error: 'لا يمكن إنشاء صورة متحركة من ملف صوتي فقط.' });
      return;
    }

    const clampedTrim = clampTrimRange(trim.startSec, trim.endSec, entry.item.durationSec, 0.05);
    const safeTrim: TrimConfig = {
      ...trim,
      startSec: clampedTrim.startSec,
      endSec: clampedTrim.endSec,
    };

    const jobId = crypto.randomUUID().slice(0, 8);
    const baseName = path
      .basename(entry.item.originalName, path.extname(entry.item.originalName))
      .replace(/[^a-zA-Z0-9_-]/g, '_');
    const ext =
      mode === 'trim'
        ? resolveOutputExtension('same', entry.item.originalName)
        : resolveOutputExtension(quality.targetFormat, entry.item.originalName);
    const suffix = mode === 'trim' ? 'trimmed' : mode === 'trim_convert' ? 'cut_converted' : 'converted';
    const outputFilename = `${baseName}_${suffix}_${jobId}.${ext}`;
    const outputPath = path.join(OUTPUTS_DIR, outputFilename);

    const args = buildFfmpegArgs({
      inputPath: entry.filePath,
      outputPath,
      media: entry.item,
      mode,
      trim: safeTrim,
      quality,
    });

    const totalDurationSec =
      safeTrim.enabled && mode !== 'convert'
        ? Math.max(0.1, safeTrim.endSec - safeTrim.startSec)
        : Math.max(0.1, entry.item.durationSec || 1);

    const job: ConversionJob = {
      id: jobId,
      mediaId,
      sourceName: entry.item.originalName,
      outputFilename,
      targetFormat: ext,
      mode,
      status: 'running',
      progress: 0,
      speed: '0x',
      fps: 0,
      currentTimeSec: 0,
      totalDurationSec,
      sourceSizeBytes: entry.item.sizeBytes,
      commandPreview: formatCommandPreview(args),
      createdAt: new Date().toISOString(),
    };

    jobsStore.set(jobId, job);

    const child = spawn(FFMPEG_BIN, args);
    activeProcesses.set(jobId, child);
    child.on('error', (err) => {
      activeProcesses.delete(jobId);
      removePartialOutput(outputPath);
      job.status = 'failed';
      job.errorMessage = `تعذر تشغيل FFmpeg: ${err.message}`;
    });

    let stderrTail = '';
    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString();
      stderrTail = (stderrTail + text).slice(-2500);
      const lines = text.split(/[\r\n]+/);
      for (const line of lines) {
        const parsed = parseFfmpegProgressLine(line, totalDurationSec);
        if (parsed) {
          job.currentTimeSec = parsed.currentTimeSec;
          job.progress = parsed.progress;
          job.speed = parsed.speed;
          job.fps = parsed.fps;
        }
      }
    });

    child.on('close', (code) => {
      activeProcesses.delete(jobId);
      if (job.status === 'failed') return;
      if (job.status === 'cancelled') {
        removePartialOutput(outputPath);
        return;
      }

      if (code === 0 && fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0) {
        void finalizeOutputJob(job, jobId, outputPath, outputFilename);
      } else {
        removePartialOutput(outputPath);
        job.status = 'failed';
        job.errorMessage = stderrTail.split('\n').filter(Boolean).slice(-3).join(' | ') || 'فشلت عملية FFmpeg.';
      }
    });

    res.status(201).json({ job });
  });

  app.post('/api/merge', (req, res) => {
    const {
      mediaIds,
      mergeMode = 'reencode_unified',
      targetFormat = 'mp4',
      resolution = 'first',
      crf = 20,
      preset = 'veryfast',
    } = req.body as {
      mediaIds?: string[];
      mergeMode?: MergeMode;
      targetFormat?: string;
      resolution?: MergeResolution;
      crf?: number;
      preset?: EncodingSpeedPreset;
    };

    if (!Array.isArray(mediaIds) || mediaIds.length < 2) {
      res.status(400).json({ error: 'اختر مقطعي فيديو على الأقل لإجراء الدمج.' });
      return;
    }

    const entries: Array<{ item: MediaItem; filePath: string }> = [];
    for (const id of mediaIds) {
      const entry = mediaStore.get(id);
      if (!entry || !fs.existsSync(entry.filePath)) {
        res.status(404).json({ error: 'أحد المقاطع المختارة للدمج غير موجود.' });
        return;
      }
      if (!entry.item.hasVideo) {
        res.status(400).json({ error: `الملف ${entry.item.originalName} لا يحتوي على مسار فيديو.` });
        return;
      }
      entries.push(entry);
    }

    const jobId = crypto.randomUUID().slice(0, 8);
    const safeExt = resolveOutputExtension(
      mergeMode === 'fast_copy' ? 'same' : targetFormat,
      entries[0].item.originalName
    );
    const outputFilename = `merged_videos_${jobId}.${safeExt}`;
    const outputPath = path.join(OUTPUTS_DIR, outputFilename);

    let concatListPath: string | null = null;
    let args: string[];

    if (mergeMode === 'fast_copy') {
      concatListPath = path.join(CACHE_DIR, `concat_${jobId}.txt`);
      const lines = entries.map((e) => {
        const normalized = e.filePath.replace(/\\/g, '/').replace(/'/g, "'\\''");
        return `file '${normalized}'`;
      });
      fs.writeFileSync(concatListPath, lines.join('\n'), 'utf8');
      args = buildFastMergeArgs({
        concatListPath,
        outputPath,
        faststart: true,
      });
    } else {
      const first = entries[0].item;
      const baseW = first.width || 1280;
      const baseH = first.height || 720;
      const aspect = baseH > 0 ? baseW / baseH : 16 / 9;

      const targetH =
        resolution === '1080p'
          ? 1080
          : resolution === '720p'
            ? 720
            : resolution === '480p'
              ? 480
              : baseH;
      const targetW = resolution === 'first' ? baseW : Math.round(targetH * aspect);
      const targetFps = first.fps && first.fps > 0 ? Math.min(60, Math.round(first.fps)) : 30;
      const safeCrf = Math.max(0, Math.min(45, Number(crf) || 20));

      args = buildUnifiedMergeArgs({
        clips: entries.map((e) => ({
          path: e.filePath,
          hasVideo: e.item.hasVideo,
          hasAudio: e.item.hasAudio,
          durationSec: e.item.durationSec,
        })),
        outputPath,
        targetFormat: safeExt,
        width: targetW,
        height: targetH,
        fps: targetFps,
        crf: safeCrf,
        preset,
        faststart: true,
      });
    }

    const totalDurationSec = Math.max(
      0.1,
      entries.reduce((sum, e) => sum + (e.item.durationSec || 0), 0)
    );
    const totalSourceBytes = entries.reduce((sum, e) => sum + e.item.sizeBytes, 0);

    const job: ConversionJob = {
      id: jobId,
      mediaId: entries[0].item.id,
      sourceName: `دمج ${entries.length} مقاطع فيديو`,
      outputFilename,
      targetFormat: safeExt,
      mode: 'merge',
      status: 'running',
      progress: 0,
      speed: '0x',
      fps: 0,
      currentTimeSec: 0,
      totalDurationSec,
      sourceSizeBytes: totalSourceBytes,
      commandPreview: formatCommandPreview(args),
      createdAt: new Date().toISOString(),
    };

    jobsStore.set(jobId, job);

    const child = spawn(FFMPEG_BIN, args);
    activeProcesses.set(jobId, child);
    child.on('error', (err) => {
      activeProcesses.delete(jobId);
      if (concatListPath && fs.existsSync(concatListPath)) fs.unlink(concatListPath, () => {});
      removePartialOutput(outputPath);
      job.status = 'failed';
      job.errorMessage = `تعذر تشغيل FFmpeg: ${err.message}`;
    });

    let stderrTail = '';
    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString();
      stderrTail = (stderrTail + text).slice(-2500);
      const lines = text.split(/[\r\n]+/);
      for (const line of lines) {
        const parsed = parseFfmpegProgressLine(line, totalDurationSec);
        if (parsed) {
          job.currentTimeSec = parsed.currentTimeSec;
          job.progress = parsed.progress;
          job.speed = parsed.speed;
          job.fps = parsed.fps;
        }
      }
    });

    child.on('close', (code) => {
      activeProcesses.delete(jobId);
      if (concatListPath && fs.existsSync(concatListPath)) {
        fs.unlink(concatListPath, () => {});
      }
      if (job.status === 'failed') return;
      if (job.status === 'cancelled') {
        removePartialOutput(outputPath);
        return;
      }

      if (code === 0 && fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0) {
        void finalizeOutputJob(job, jobId, outputPath, outputFilename);
      } else {
        removePartialOutput(outputPath);
        job.status = 'failed';
        job.errorMessage = stderrTail.split('\n').filter(Boolean).slice(-3).join(' | ') || 'فشلت عملية دمج الفيديو.';
      }
    });

    res.status(201).json({ job });
  });

  app.post('/api/compose', (req, res) => {
    const payload = req.body as Partial<ComposeRequestPayload>;
    const v1Clips = Array.isArray(payload.v1Clips) ? payload.v1Clips : [];
    const v2Overlays = Array.isArray(payload.v2Overlays) ? payload.v2Overlays : [];
    const textClips = Array.isArray(payload.textClips) ? payload.textClips : [];
    const a1Clips = Array.isArray(payload.a1Clips) ? payload.a1Clips : [];

    if (
      v1Clips.length === 0 &&
      v2Overlays.length === 0 &&
      textClips.length === 0 &&
      a1Clips.length === 0
    ) {
      res.status(400).json({ error: 'أضف عنصراً واحداً على الأقل إلى الشريط الزمني قبل التصدير.' });
      return;
    }

    const resolvedV1: ResolvedVisualInput[] = [];
    for (const c of v1Clips) {
      const entry = mediaStore.get(c.mediaId);
      if (!entry || !fs.existsSync(entry.filePath)) {
        res.status(404).json({ error: 'أحد عناصر الفيديو أو الصور في المسار V1 غير موجود.' });
        return;
      }
      resolvedV1.push({
        ...c,
        path: entry.filePath,
        kind: entry.item.kind,
        hasAudio: entry.item.hasAudio,
      });
    }

    const resolvedV2: ResolvedOverlayInput[] = [];
    for (const ov of v2Overlays) {
      const entry = mediaStore.get(ov.mediaId);
      if (!entry || !fs.existsSync(entry.filePath)) {
        res.status(404).json({ error: 'أحد الملصقات أو صور GIF في المسار V2 غير موجود.' });
        return;
      }
      resolvedV2.push({
        ...ov,
        path: entry.filePath,
        kind: entry.item.kind,
      });
    }

    const resolvedA1: ResolvedAudioInput[] = [];
    for (const a of a1Clips) {
      const entry = mediaStore.get(a.mediaId);
      if (!entry || !fs.existsSync(entry.filePath)) {
        res.status(404).json({ error: 'أحد الملفات الصوتية في المسار A1 غير موجود.' });
        return;
      }
      resolvedA1.push({
        ...a,
        path: entry.filePath,
      });
    }

    const jobId = crypto.randomUUID().slice(0, 8);
    const tempPngPaths: string[] = [];
    const resolvedTexts: ResolvedTextLayerInput[] = [];

    for (let i = 0; i < textClips.length; i++) {
      const txt = textClips[i];
      if (!txt.pngDataUrl || !txt.pngDataUrl.startsWith('data:image/png;base64,')) continue;
      const b64 = txt.pngDataUrl.slice('data:image/png;base64,'.length);
      const pngPath = path.join(CACHE_DIR, `txt_${jobId}_${i}.png`);
      fs.writeFileSync(pngPath, Buffer.from(b64, 'base64'));
      tempPngPaths.push(pngPath);
      resolvedTexts.push({
        id: txt.id,
        pngPath,
        startSec: txt.startSec,
        durationSec: txt.durationSec,
        fadeInSec: txt.fadeInSec ?? 0,
        fadeOutSec: txt.fadeOutSec ?? 0,
      });
    }

    const resolution = payload.resolution || '720p';
    const presetDimensions = computeComposeDimensions(resolution);
    const width = Math.max(2, Math.min(7680, Math.round(Number(payload.canvasWidth) || presetDimensions.width)));
    const height = Math.max(2, Math.min(7680, Math.round(Number(payload.canvasHeight) || presetDimensions.height)));
    const targetFormat = resolveOutputExtension(payload.targetFormat || 'mp4', 'montage.mp4');
    const safeCrf = Math.max(0, Math.min(45, Number(payload.crf) || 20));
    const preset: EncodingSpeedPreset = payload.preset || 'veryfast';

    const outputFilename = `montage_studio_${jobId}.${targetFormat}`;
    const outputPath = path.join(OUTPUTS_DIR, outputFilename);

    const { args, totalDurationSec } = buildComposeArgs({
      v1Clips: resolvedV1,
      v2Overlays: resolvedV2,
      textLayers: resolvedTexts,
      a1Clips: resolvedA1,
      outputPath,
      targetFormat,
      width,
      height,
      fps: 30,
      crf: safeCrf,
      preset,
    });

    const job: ConversionJob = {
      id: jobId,
      mediaId: resolvedV1[0]?.mediaId || resolvedA1[0]?.mediaId || 'compose',
      sourceName: `مونتاج (${resolvedV1.length} مرئي · ${resolvedV2.length} GIF · ${resolvedTexts.length} نص · ${resolvedA1.length} صوت)`,
      outputFilename,
      targetFormat,
      mode: 'compose',
      status: 'running',
      progress: 0,
      speed: '0x',
      fps: 0,
      currentTimeSec: 0,
      totalDurationSec,
      sourceSizeBytes: 0,
      commandPreview: formatCommandPreview(args),
      createdAt: new Date().toISOString(),
    };

    jobsStore.set(jobId, job);

    const child = spawn(FFMPEG_BIN, args);
    activeProcesses.set(jobId, child);
    child.on('error', (err) => {
      activeProcesses.delete(jobId);
      for (const tempPath of tempPngPaths) {
        if (fs.existsSync(tempPath)) fs.unlink(tempPath, () => {});
      }
      removePartialOutput(outputPath);
      job.status = 'failed';
      job.errorMessage = `تعذر تشغيل FFmpeg: ${err.message}`;
    });

    let stderrTail = '';
    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString();
      stderrTail = (stderrTail + text).slice(-2500);
      const lines = text.split(/[\r\n]+/);
      for (const line of lines) {
        const parsed = parseFfmpegProgressLine(line, totalDurationSec);
        if (parsed) {
          job.currentTimeSec = parsed.currentTimeSec;
          job.progress = parsed.progress;
          job.speed = parsed.speed;
          job.fps = parsed.fps;
        }
      }
    });

    child.on('close', (code) => {
      activeProcesses.delete(jobId);
      for (const p of tempPngPaths) {
        if (fs.existsSync(p)) fs.unlink(p, () => {});
      }
      if (job.status === 'failed') return;
      if (job.status === 'cancelled') {
        removePartialOutput(outputPath);
        return;
      }

      if (code === 0 && fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0) {
        void finalizeOutputJob(job, jobId, outputPath, outputFilename);
      } else {
        removePartialOutput(outputPath);
        job.status = 'failed';
        job.errorMessage =
          stderrTail.split('\n').filter(Boolean).slice(-4).join(' | ') || 'فشلت عملية تصدير المونتاج.';
      }
    });

    res.status(201).json({ job });
  });

  app.post('/api/jobs/:id/cancel', (req, res) => {
    const job = jobsStore.get(req.params.id);
    const proc = activeProcesses.get(req.params.id);
    if (!job) {
      res.status(404).json({ error: 'المهمة غير موجودة.' });
      return;
    }
    if (job.status === 'running') {
      job.status = 'cancelled';
      if (proc) {
        proc.kill('SIGTERM');
        activeProcesses.delete(req.params.id);
      }
      // When FFmpeg has exited but FFprobe is still validating the output,
      // the finalizer will see this status and discard the unfinished result.
    }
    res.json({ job });
  });

  app.get('/api/outputs/:filename/download', (req, res) => {
    const safeName = path.basename(req.params.filename);
    const filePath = path.join(OUTPUTS_DIR, safeName);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'الملف الناتج غير موجود.' });
      return;
    }
    res.download(filePath, safeName);
  });

  app.get('/api/outputs/:filename/stream', (req, res) => {
    const safeName = path.basename(req.params.filename);
    const filePath = path.join(OUTPUTS_DIR, safeName);
    if (!fs.existsSync(filePath)) {
      res.status(404).end();
      return;
    }
    streamFileWithRanges(req, res, filePath, guessMimeType(safeName, 'video'));
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(ROOT_DIR, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`FramePro Studio server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
