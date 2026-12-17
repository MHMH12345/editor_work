import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Scissors, Sliders, Sparkles, Terminal } from 'lucide-react';
import type {
  EncodingSpeedPreset,
  MediaItem,
  OperationMode,
  QualityConfig,
  TrimConfig,
} from '../../shared/ffmpegTypes';
import {
  buildFfmpegArgs,
  canStreamCopyToContainer,
  estimateOutputBytes,
  formatBytes,
  formatCommandPreview,
  getFormatMeta,
  POPULAR_FORMATS,
} from '../utils/ffmpegCommand';

interface QualityConverterPanelProps {
  media: MediaItem | null;
  mode: OperationMode;
  trim: TrimConfig;
  quality: QualityConfig;
  onChangeMode: (mode: OperationMode) => void;
  onChangeQuality: (next: QualityConfig) => void;
  onStartJob: () => void;
  onOpenFormatsExplorer: () => void;
  isSubmitting: boolean;
}

function getCrfQualityLabel(crf: number): string {
  if (crf === 0) return 'بدون فقدان تام';
  if (crf <= 16) return 'جودة سينمائية فائقة';
  if (crf <= 21) return 'جودة عالية جداً (موصى به)';
  if (crf <= 26) return 'جودة متوازنة وحجم ممتاز';
  if (crf <= 32) return 'ضغط قوي للمشاركة السريعة';
  return 'ضغط أقصى / حجم صغير جداً';
}

const SPEED_PRESETS: Array<{ value: EncodingSpeedPreset; label: string }> = [
  { value: 'ultrafast', label: 'أقصى سرعة' },
  { value: 'superfast', label: 'سريع جداً' },
  { value: 'veryfast', label: 'سريع ومتوازن' },
  { value: 'fast', label: 'سريع بجودة أعلى' },
  { value: 'medium', label: 'قياسي متوازن' },
  { value: 'slow', label: 'ضغط احترافي بطيء' },
];

const VIDEO_CODEC_LABELS: Record<string, string> = {
  libx264: 'H.264 (الأكثر توافقاً)',
  libx265: 'H.265 / HEVC (حجم أصغر)',
  'libvpx-vp9': 'VP9 (للويب عالي الدقة)',
  libvpx: 'VP8 (ويب قياسي)',
  'libaom-av1': 'AV1 (ضغط حديث فائق)',
  mpeg4: 'MPEG-4 (قياسي قديم)',
  libxvid: 'Xvid (لصيغ AVI)',
  mpeg2video: 'MPEG-2 (للبث التلفزيوني)',
  flv: 'FLV (فيديو فلاش)',
};

const AUDIO_CODEC_LABELS: Record<string, string> = {
  aac: 'AAC (متوافق وعالي الجودة)',
  libmp3lame: 'MP3 (الأكثر انتشاراً)',
  libopus: 'Opus (حجم صغير وجودة نقية)',
  flac: 'FLAC (صوت نقي بدون فقدان)',
  pcm_s16le: 'PCM غير مضغوط (WAV)',
  ac3: 'Dolby AC-3',
  libvorbis: 'Vorbis (OGG)',
};

export const QualityConverterPanel: React.FC<QualityConverterPanelProps> = ({
  media,
  mode,
  trim,
  quality,
  onChangeMode,
  onChangeQuality,
  onStartJob,
  onOpenFormatsExplorer,
  isSubmitting,
}) => {
  const [showCliPreview, setShowCliPreview] = useState(false);

  if (!media) {
    return (
      <aside
        dir="rtl"
        aria-label="إعدادات التحويل والجودة"
        className="w-full lg:w-[340px] xl:w-[370px] shrink-0 border-t lg:border-t-0 lg:border-s border-[#232B3A] bg-[#0E131C] p-6 flex items-center justify-center text-center"
      >
        <p className="text-xs text-slate-400">
          اختر ملفاً لضبط صيغة التصدير، إعدادات الجودة، أو القص بدون فقدان.
        </p>
      </aside>
    );
  }

  const formatMeta = getFormatMeta(quality.targetFormat);
  const isAudioOnlyOutput = Boolean(formatMeta?.audioOnly);
  const isAnimatedImage = quality.targetFormat === 'gif' || quality.targetFormat === 'webp';
  const copyCompatible = canStreamCopyToContainer(media, quality.targetFormat);
  const estimatedBytes = estimateOutputBytes(media, trim, quality, mode);
  const sizeRatioPct =
    media.sizeBytes > 0 ? Math.round((estimatedBytes / media.sizeBytes) * 100) : 100;

  const previewArgs = buildFfmpegArgs({
    inputPath: media.originalName,
    outputPath: `output.${formatMeta?.ext || quality.targetFormat}`,
    media,
    mode,
    trim,
    quality,
  });

  const handleSelectFormat = (formatId: string) => {
    const meta = getFormatMeta(formatId);
    const nextVideoCodec =
      meta && meta.supportedVideoCodecs.length > 0
        ? meta.supportedVideoCodecs[0]
        : quality.videoCodec;
    const nextAudioCodec =
      meta && meta.supportedAudioCodecs.length > 0
        ? meta.supportedAudioCodecs[0]
        : quality.audioCodec;

    onChangeQuality({
      ...quality,
      targetFormat: formatId,
      videoCodec: nextVideoCodec,
      audioCodec: nextAudioCodec,
      videoMode:
        quality.videoMode === 'copy' && !canStreamCopyToContainer(media, formatId)
          ? 'crf'
          : quality.videoMode,
    });
  };

  return (
    <aside
      dir="rtl"
      aria-label="إعدادات التحويل والجودة"
      className="w-full lg:w-[340px] xl:w-[370px] shrink-0 border-t lg:border-t-0 lg:border-s border-[#232B3A] bg-[#0E131C] flex flex-col min-h-0"
    >
      {/* Operation Mode Segmented Tabs */}
      <div className="p-3.5 border-b border-[#232B3A] space-y-2.5">
        <h2 className="text-sm font-semibold text-slate-100 text-start">وضع المعالجة والتصدير</h2>
        <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#141A26] border border-[#232B3A]">
          <button
            type="button"
            onClick={() => onChangeMode('trim')}
            className={`py-1.5 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              mode === 'trim'
                ? 'bg-amber-500 text-[#0B0E14] font-semibold'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            قص سريع
          </button>
          <button
            type="button"
            onClick={() => onChangeMode('convert')}
            className={`py-1.5 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              mode === 'convert'
                ? 'bg-amber-500 text-[#0B0E14] font-semibold'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            تحويل وجودة
          </button>
          <button
            type="button"
            onClick={() => onChangeMode('trim_convert')}
            className={`py-1.5 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              mode === 'trim_convert'
                ? 'bg-amber-500 text-[#0B0E14] font-semibold'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            قص + تحويل
          </button>
        </div>
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3.5">
        {mode === 'trim' ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-[#232B3A] bg-[#121722] p-3.5 space-y-2 text-start">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                <Scissors className="w-4 h-4 shrink-0" />
                <span>
                  {trim.precision === 'lossless_copy'
                    ? 'قص فوري بدون فقدان للجودة'
                    : 'قص بدقة الإطار الكاملة'}
                </span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                {trim.precision === 'lossless_copy' ? (
                  <>
                    ينسخ مسارات الفيديو والصوت مباشرة بدون إعادة ضغط (<bdi dir="ltr">-c copy</bdi>)،
                    مما يحافظ على الجودة الأصلية بنسبة <bdi dir="ltr">100%</bdi> وبسرعة فائقة.
                  </>
                ) : (
                  <>
                    يعيد ترميز الإطارات المقطوعة بدقة عالية (<bdi dir="ltr">CRF 16</bdi>) لضمان بداية
                    ونهاية نظيفة تماماً عند أي لحظة تختارها.
                  </>
                )}
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Target Format */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="target-format-select"
                  className="text-xs font-semibold text-slate-200 text-start"
                >
                  صيغة التصدير
                </label>
                <button
                  type="button"
                  onClick={onOpenFormatsExplorer}
                  className="text-[11px] text-amber-400 hover:text-amber-300 underline-offset-2 hover:underline cursor-pointer whitespace-nowrap"
                >
                  تصفح كل صيغ <bdi dir="ltr">FFmpeg</bdi>
                </button>
              </div>

              <select
                id="target-format-select"
                value={quality.targetFormat}
                onChange={(e) => handleSelectFormat(e.target.value)}
                dir="rtl"
                className="w-full bg-[#121722] border border-[#232B3A] rounded-lg px-3 py-2 text-xs text-slate-100 text-start focus:outline-none focus:border-amber-500 cursor-pointer"
              >
                <optgroup label="صيغ الفيديو الشائعة والاحترافية">
                  {POPULAR_FORMATS.filter((f) => f.category === 'video').map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="صيغ الصوت (بدون فقدان ومضغوطة)">
                  {POPULAR_FORMATS.filter((f) => f.category === 'audio' && media.hasAudio).map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="صور متحركة">
                  {POPULAR_FORMATS.filter((f) => f.category === 'image' && media.kind !== 'audio').map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </optgroup>
                {!formatMeta && (
                  <option value={quality.targetFormat}>{quality.targetFormat.toUpperCase()}</option>
                )}
              </select>

              {copyCompatible && (
                <button
                  type="button"
                  onClick={() =>
                    onChangeQuality({
                      ...quality,
                      videoMode: 'copy',
                      audioMode: 'copy',
                      resolution: 'original',
                      fps: 'original',
                    })
                  }
                  className="w-full text-start text-[11px] text-emerald-300 bg-emerald-950/35 hover:bg-emerald-950/55 border border-emerald-800/50 rounded-md px-2.5 py-1.5 transition-colors cursor-pointer"
                >
                  تفعيل النسخ الفوري بدون إعادة ترميز (متوافق مع هذه الصيغة)
                </button>
              )}
            </div>

            {/* Video Quality Controls */}
            {!isAudioOnlyOutput && media.hasVideo && !isAnimatedImage && (
              <div className="pt-2.5 border-t border-[#1D2432] space-y-3">
                <div className="flex items-center gap-2">
                  <Sliders className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <h3 className="text-xs font-semibold text-slate-200 text-start">
                    التحكم في جودة الفيديو
                  </h3>
                </div>

                <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-[#141A26] border border-[#232B3A]">
                  <button
                    type="button"
                    onClick={() => onChangeQuality({ ...quality, videoMode: 'copy' })}
                    className={`py-1.5 px-1.5 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                      quality.videoMode === 'copy'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    نسخ الأصل
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeQuality({ ...quality, videoMode: 'crf' })}
                    className={`py-1.5 px-1.5 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                      quality.videoMode === 'crf'
                        ? 'bg-[#232B3A] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    جودة ثابتة
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeQuality({ ...quality, videoMode: 'bitrate' })}
                    className={`py-1.5 px-1.5 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                      quality.videoMode === 'bitrate'
                        ? 'bg-[#232B3A] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    معدل بت محدد
                  </button>
                </div>

                {quality.videoMode === 'crf' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-300">
                        درجة الجودة <bdi dir="ltr">(CRF)</bdi>
                      </span>
                      <span dir="ltr" className="font-mono-tabular text-amber-400 font-semibold">
                        CRF {quality.crf}
                      </span>
                    </div>
                    <div dir="ltr" className="space-y-1">
                      <input
                        type="range"
                        aria-label="مستوى الجودة CRF"
                        min={0}
                        max={45}
                        step={1}
                        value={quality.crf}
                        onChange={(e) =>
                          onChangeQuality({ ...quality, crf: Number(e.target.value) })
                        }
                        className="studio-range w-full"
                      />
                      <div className="flex items-center justify-between text-[10.5px] text-slate-400">
                        <span className="font-mono-tabular">0</span>
                        <bdi dir="rtl" className="text-slate-200 font-medium">
                          {getCrfQualityLabel(quality.crf)}
                        </bdi>
                        <span className="font-mono-tabular">45</span>
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-slate-500">
                        <bdi dir="rtl">أعلى جودة</bdi>
                        <bdi dir="rtl">أصغر حجم</bdi>
                      </div>
                    </div>
                  </div>
                )}

                {quality.videoMode === 'bitrate' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-300">معدل البت المستهدف</span>
                      <span dir="ltr" className="font-mono-tabular text-amber-400 font-semibold">
                        {quality.videoBitrateKbps} kbps
                      </span>
                    </div>
                    <div dir="ltr">
                      <input
                        type="range"
                        aria-label="معدل البت للفيديو"
                        min={300}
                        max={20000}
                        step={100}
                        value={quality.videoBitrateKbps}
                        onChange={(e) =>
                          onChangeQuality({ ...quality, videoBitrateKbps: Number(e.target.value) })
                        }
                        className="studio-range w-full"
                      />
                      <div className="flex items-center justify-between text-[10px] font-mono-tabular text-slate-500 mt-0.5">
                        <span>300 kbps</span>
                        <span>20000 kbps</span>
                      </div>
                    </div>
                  </div>
                )}

                {quality.videoMode !== 'copy' && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="space-y-1 text-xs text-start min-w-0">
                      <span className="text-slate-400 block">ترميز الفيديو</span>
                      <select
                        dir="rtl"
                        value={quality.videoCodec}
                        onChange={(e) =>
                          onChangeQuality({ ...quality, videoCodec: e.target.value })
                        }
                        className="w-full bg-[#121722] border border-[#232B3A] rounded-md px-2.5 py-1.5 text-xs text-slate-100 text-start focus:outline-none focus:border-amber-500 cursor-pointer"
                      >
                        {(formatMeta?.supportedVideoCodecs || ['libx264', 'libx265', 'libvpx-vp9']).map(
                          (c) => (
                            <option key={c} value={c}>
                              {VIDEO_CODEC_LABELS[c] || c}
                            </option>
                          )
                        )}
                      </select>
                    </label>

                    <label className="space-y-1 text-xs text-start min-w-0">
                      <span className="text-slate-400 block">سرعة التحويل</span>
                      <select
                        dir="rtl"
                        value={quality.preset}
                        onChange={(e) =>
                          onChangeQuality({
                            ...quality,
                            preset: e.target.value as EncodingSpeedPreset,
                          })
                        }
                        className="w-full bg-[#121722] border border-[#232B3A] rounded-md px-2.5 py-1.5 text-xs text-slate-100 text-start focus:outline-none focus:border-amber-500 cursor-pointer"
                      >
                        {SPEED_PRESETS.map((p) => (
                          <option key={p.value} value={p.value}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="space-y-1 text-xs text-start min-w-0">
                      <span className="text-slate-400 block">دقة العرض</span>
                      <select
                        dir="rtl"
                        value={quality.resolution}
                        onChange={(e) =>
                          onChangeQuality({
                            ...quality,
                            resolution: e.target.value as QualityConfig['resolution'],
                          })
                        }
                        className="w-full bg-[#121722] border border-[#232B3A] rounded-md px-2.5 py-1.5 text-xs text-slate-100 text-start focus:outline-none focus:border-amber-500 cursor-pointer"
                      >
                        <option value="original">الأصلية</option>
                        <option value="2160p">{`\u20664K (2160p)\u2069`}</option>
                        <option value="1080p">{`\u2066Full HD (1080p)\u2069`}</option>
                        <option value="720p">{`\u2066HD (720p)\u2069`}</option>
                        <option value="480p">{`\u2066SD (480p)\u2069`}</option>
                        <option value="360p">360p</option>
                      </select>
                    </label>

                    <label className="space-y-1 text-xs text-start min-w-0">
                      <span className="text-slate-400 block">معدل الإطارات</span>
                      <select
                        dir="rtl"
                        value={String(quality.fps)}
                        onChange={(e) =>
                          onChangeQuality({
                            ...quality,
                            fps:
                              e.target.value === 'original'
                                ? 'original'
                                : (Number(e.target.value) as QualityConfig['fps']),
                          })
                        }
                        className="w-full bg-[#121722] border border-[#232B3A] rounded-md px-2.5 py-1.5 text-xs text-slate-100 text-start focus:outline-none focus:border-amber-500 cursor-pointer"
                      >
                        <option value="original">الأصلية</option>
                        <option value="60">60 إطار/ث</option>
                        <option value="30">30 إطار/ث</option>
                        <option value="24">24 إطار/ث</option>
                        <option value="15">15 إطار/ث</option>
                      </select>
                    </label>
                  </div>
                )}
              </div>
            )}

            {/* Audio Quality Controls */}
            {media.hasAudio && !isAnimatedImage && (
              <div className="pt-2.5 border-t border-[#1D2432] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-slate-200 text-start">جودة الصوت</h3>
                  <div className="inline-flex rounded-md bg-[#141A26] p-0.5 border border-[#232B3A]">
                    <button
                      type="button"
                      onClick={() => onChangeQuality({ ...quality, audioMode: 'copy' })}
                      className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                        quality.audioMode === 'copy'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'text-slate-400'
                      }`}
                    >
                      نسخ
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeQuality({ ...quality, audioMode: 'encode' })}
                      className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                        quality.audioMode === 'encode' ? 'bg-[#232B3A] text-white' : 'text-slate-400'
                      }`}
                    >
                      تحكم
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeQuality({ ...quality, audioMode: 'mute' })}
                      className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                        quality.audioMode === 'mute' ? 'bg-rose-500/20 text-rose-300' : 'text-slate-400'
                      }`}
                    >
                      كتم
                    </button>
                  </div>
                </div>

                {quality.audioMode === 'encode' && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="space-y-1 text-xs text-start min-w-0">
                      <span className="text-slate-400 block">ترميز الصوت</span>
                      <select
                        dir="rtl"
                        value={quality.audioCodec}
                        onChange={(e) =>
                          onChangeQuality({ ...quality, audioCodec: e.target.value })
                        }
                        className="w-full bg-[#121722] border border-[#232B3A] rounded-md px-2.5 py-1.5 text-xs text-slate-100 text-start focus:outline-none focus:border-amber-500 cursor-pointer"
                      >
                        {(
                          formatMeta?.supportedAudioCodecs || [
                            'aac',
                            'libmp3lame',
                            'libopus',
                            'flac',
                            'pcm_s16le',
                          ]
                        ).map((c) => (
                          <option key={c} value={c}>
                            {AUDIO_CODEC_LABELS[c] || c}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="space-y-1 text-xs text-start min-w-0">
                      <span className="text-slate-400 block">معدل بت الصوت</span>
                      <select
                        dir="rtl"
                        value={quality.audioBitrateKbps}
                        disabled={quality.audioCodec === 'flac' || quality.audioCodec === 'pcm_s16le'}
                        onChange={(e) =>
                          onChangeQuality({ ...quality, audioBitrateKbps: Number(e.target.value) })
                        }
                        className="w-full bg-[#121722] border border-[#232B3A] rounded-md px-2.5 py-1.5 text-xs text-slate-100 text-start disabled:opacity-50 focus:outline-none focus:border-amber-500 cursor-pointer"
                      >
                        <option value={96}>96 كيلوبت/ث</option>
                        <option value={128}>128 كيلوبت/ث</option>
                        <option value={192}>192 كيلوبت/ث</option>
                        <option value={256}>256 كيلوبت/ث</option>
                        <option value={320}>320 كيلوبت/ث</option>
                      </select>
                    </label>

                    <label className="space-y-1 text-xs text-start min-w-0">
                      <span className="text-slate-400 block">تردد الصوت</span>
                      <select
                        dir="rtl"
                        value={String(quality.audioSampleRate)}
                        onChange={(e) =>
                          onChangeQuality({
                            ...quality,
                            audioSampleRate:
                              e.target.value === 'original'
                                ? 'original'
                                : (Number(e.target.value) as 48000 | 44100),
                          })
                        }
                        className="w-full bg-[#121722] border border-[#232B3A] rounded-md px-2.5 py-1.5 text-xs text-slate-100 text-start focus:outline-none focus:border-amber-500 cursor-pointer"
                      >
                        <option value="original">الأصلي</option>
                        <option value="48000">48000 هرتز</option>
                        <option value="44100">44100 هرتز</option>
                      </select>
                    </label>

                    <label className="space-y-1 text-xs text-start min-w-0">
                      <span className="text-slate-400 block">القنوات</span>
                      <select
                        dir="rtl"
                        value={String(quality.audioChannels)}
                        onChange={(e) =>
                          onChangeQuality({
                            ...quality,
                            audioChannels:
                              e.target.value === 'original'
                                ? 'original'
                                : (Number(e.target.value) as 2 | 1),
                          })
                        }
                        className="w-full bg-[#121722] border border-[#232B3A] rounded-md px-2.5 py-1.5 text-xs text-slate-100 text-start focus:outline-none focus:border-amber-500 cursor-pointer"
                      >
                        <option value="original">الأصلية</option>
                        <option value="2">ستيريو (قناتان)</option>
                        <option value="1">أحادي (قناة واحدة)</option>
                      </select>
                    </label>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* Estimated Size + CLI Command Preview */}
        <div className="pt-3 border-t border-[#1D2432] space-y-2.5">
          <div className="flex items-center justify-between text-xs gap-2">
            <span className="text-slate-400">الحجم التقريبي للملف الناتج:</span>
            <span className="font-mono-tabular text-slate-100 font-semibold">
              <bdi dir="ltr">
                ~{formatBytes(estimatedBytes)}
                {sizeRatioPct <= 200 ? ` (${sizeRatioPct}%)` : ''}
              </bdi>
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowCliPreview((v) => !v)}
            className="w-full flex items-center justify-between text-[11px] text-slate-400 hover:text-slate-200 py-1 cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5 shrink-0" />
              <span>
                معاينة أمر <bdi dir="ltr">FFmpeg</bdi>
              </span>
            </span>
            {showCliPreview ? (
              <ChevronUp className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 shrink-0" />
            )}
          </button>

          {showCliPreview && (
            <pre
              dir="ltr"
              className="p-2.5 rounded-md bg-[#080B10] border border-[#232B3A] text-[11px] font-mono-tabular text-slate-300 overflow-x-auto whitespace-pre-wrap break-all text-left"
            >
              {formatCommandPreview(previewArgs)}
            </pre>
          )}
        </div>
      </div>

      {/* Primary Action CTA Footer */}
      <div className="p-3.5 border-t border-[#232B3A] bg-[#0B0F17]">
        <button
          type="button"
          onClick={onStartJob}
          disabled={isSubmitting}
          className="w-full py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-[#0B0E14] text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          {mode === 'trim' ? <Scissors className="w-4 h-4 shrink-0" /> : <Sparkles className="w-4 h-4 shrink-0" />}
          <span>
            {isSubmitting
              ? 'جاري بدء المعالجة...'
              : mode === 'trim'
                ? 'بدء القص والتصدير'
                : mode === 'trim_convert'
                  ? 'بدء القص والتحويل'
                  : 'بدء التحويل والتصدير'}
          </span>
        </button>
      </div>
    </aside>
  );
};
