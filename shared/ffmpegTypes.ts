export type MediaKind = 'video' | 'audio' | 'image' | 'gif';

export interface MediaStreamInfo {
  index: number;
  codecType: 'video' | 'audio' | 'subtitle' | 'data';
  codecName: string;
  codecLongName?: string;
  width?: number;
  height?: number;
  fps?: number;
  bitrate?: number;
  sampleRate?: number;
  channels?: number;
  channelLayout?: string;
  pixelFormat?: string;
  language?: string;
}

export interface MediaItem {
  id: string;
  filename: string;
  originalName: string;
  sizeBytes: number;
  durationSec: number;
  formatName: string;
  formatLongName: string;
  bitrate: number;
  kind: MediaKind;
  hasVideo: boolean;
  hasAudio: boolean;
  width?: number;
  height?: number;
  fps?: number;
  videoCodec?: string;
  audioCodec?: string;
  nativePlayable: boolean;
  streams: MediaStreamInfo[];
  createdAt: string;
  isSample?: boolean;
}

export type OperationMode = 'trim' | 'convert' | 'trim_convert' | 'merge' | 'compose';
export type MergeMode = 'fast_copy' | 'reencode_unified';
export type MergeResolution = 'first' | '1080p' | '720p' | '480p';

export type VideoQualityMode = 'copy' | 'crf' | 'bitrate';
export type AudioQualityMode = 'copy' | 'encode' | 'mute';
export type EncodingSpeedPreset =
  | 'ultrafast'
  | 'superfast'
  | 'veryfast'
  | 'faster'
  | 'fast'
  | 'medium'
  | 'slow';

export type TrimPrecisionMode = 'lossless_copy' | 'frame_accurate';

export interface TrimConfig {
  enabled: boolean;
  startSec: number;
  endSec: number;
  precision: TrimPrecisionMode;
}

export interface QualityConfig {
  targetFormat: string;
  videoMode: VideoQualityMode;
  videoCodec: string;
  crf: number;
  videoBitrateKbps: number;
  preset: EncodingSpeedPreset;
  resolution: 'original' | '2160p' | '1080p' | '720p' | '480p' | '360p';
  fps: 'original' | 60 | 30 | 24 | 15;
  audioMode: AudioQualityMode;
  audioCodec: string;
  audioBitrateKbps: number;
  audioSampleRate: 'original' | 48000 | 44100;
  audioChannels: 'original' | 2 | 1;
  faststart: boolean;
}

export type JobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface ConversionJob {
  id: string;
  mediaId: string;
  sourceName: string;
  outputFilename: string;
  targetFormat: string;
  mode: OperationMode;
  status: JobStatus;
  progress: number;
  speed: string;
  fps: number;
  currentTimeSec: number;
  totalDurationSec: number;
  sourceSizeBytes: number;
  outputSizeBytes?: number;
  commandPreview: string;
  errorMessage?: string;
  createdAt: string;
  completedAt?: string;
}

export interface FormatCapability {
  name: string;
  description: string;
  demuxing: boolean;
  muxing: boolean;
}

export interface CodecCapability {
  name: string;
  description: string;
  type: 'video' | 'audio' | 'subtitle';
  decoding: boolean;
  encoding: boolean;
}

export interface CapabilitiesResponse {
  ffmpegVersion: string;
  formats: FormatCapability[];
  codecs: CodecCapability[];
}

export type OverlayMotion = 'static' | 'slide_lr' | 'slide_rl' | 'float' | 'bounce';
export type ComposeResolution = '1080p' | '720p' | 'vertical_1080' | 'square_1080' | '2160p';

export interface ComposeVisualClip {
  id: string;
  mediaId: string;
  startSec: number;
  durationSec: number;
  sourceOffsetSec: number;
  volume: number;
}

export interface ComposeOverlayClip {
  id: string;
  mediaId: string;
  startSec: number;
  durationSec: number;
  xPct: number;
  yPct: number;
  wPct: number;
  motion: OverlayMotion;
  opacity?: number;
  rotationDeg?: number;
  playbackRate?: number;
}

export interface ComposeTextClip {
  id: string;
  text: string;
  fontFamily: string;
  fontSize: number;
  color: string;
  bgColor: string;
  hasBg: boolean;
  bold: boolean;
  startSec: number;
  durationSec: number;
  xPct: number;
  yPct: number;
  textAlign?: 'left' | 'center' | 'right';
  pngDataUrl?: string;
  fadeInSec?: number;
  fadeOutSec?: number;
}

export interface ComposeAudioClip {
  id: string;
  mediaId: string;
  startSec: number;
  durationSec: number;
  sourceOffsetSec: number;
  volume: number;
}

export interface ComposeRequestPayload {
  v1Clips: ComposeVisualClip[];
  v2Overlays: ComposeOverlayClip[];
  textClips: ComposeTextClip[];
  a1Clips: ComposeAudioClip[];
  targetFormat: string;
  resolution: ComposeResolution;
  canvasWidth?: number;
  canvasHeight?: number;
  crf: number;
  preset: EncodingSpeedPreset;
}

export interface SystemFontInfo {
  family: string;
  source: 'windows' | 'system' | 'builtin';
}
