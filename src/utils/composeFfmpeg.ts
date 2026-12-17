import type {
  ComposeAudioClip,
  ComposeResolution,
  ComposeOverlayClip,
  ComposeTextClip,
  ComposeVisualClip,
  EncodingSpeedPreset,
  MediaKind,
  OverlayMotion,
} from '../../shared/ffmpegTypes';

export interface ResolvedVisualInput extends ComposeVisualClip {
  path: string;
  kind: MediaKind;
  hasAudio: boolean;
}

export interface ResolvedOverlayInput extends ComposeOverlayClip {
  path: string;
  kind: MediaKind;
}

export interface ResolvedTextLayerInput {
  id: string;
  pngPath: string;
  startSec: number;
  durationSec: number;
  fadeInSec?: number;
  fadeOutSec?: number;
}

export interface ResolvedAudioInput extends ComposeAudioClip {
  path: string;
}

export function computeComposeDimensions(
  resolution: ComposeResolution
): { width: number; height: number } {
  switch (resolution) {
    case '1080p':
      return { width: 1920, height: 1080 };
    case 'vertical_1080':
      return { width: 1080, height: 1920 };
    case 'square_1080':
      return { width: 1080, height: 1080 };
    case '2160p':
      return { width: 3840, height: 2160 };
    default:
      return { width: 1280, height: 720 };
  }
}

export function computeComposeDurationSec(params: {
  v1Clips: Array<Pick<ComposeVisualClip, 'startSec' | 'durationSec'>>;
  v2Overlays: Array<Pick<ComposeOverlayClip, 'startSec' | 'durationSec'>>;
  textClips: Array<Pick<ComposeTextClip, 'startSec' | 'durationSec'>>;
  a1Clips: Array<Pick<ComposeAudioClip, 'startSec' | 'durationSec'>>;
}): number {
  let maxEnd = 0;
  for (const list of [params.v1Clips, params.v2Overlays, params.textClips, params.a1Clips]) {
    for (const c of list) {
      const end = Math.max(0, c.startSec) + Math.max(0.1, c.durationSec);
      if (end > maxEnd) maxEnd = end;
    }
  }
  return Math.max(1, Number(maxEnd.toFixed(3)));
}

export function computeOverlayMotionCoords(params: {
  xPct: number;
  yPct: number;
  canvasW: number;
  canvasH: number;
  startSec: number;
  durationSec: number;
  motion: OverlayMotion;
}): { xExpr: string; yExpr: string } {
  const cx = Math.round((params.xPct / 100) * params.canvasW);
  const cy = Math.round((params.yPct / 100) * params.canvasH);
  const baseX = `${cx}-w/2`;
  const baseY = `${cy}-h/2`;
  const st = params.startSec.toFixed(3);
  const dur = Math.max(0.1, params.durationSec).toFixed(3);

  switch (params.motion) {
    case 'slide_lr':
      return {
        xExpr: `(${baseX})-140+280*(t-${st})/${dur}`,
        yExpr: baseY,
      };
    case 'slide_rl':
      return {
        xExpr: `(${baseX})+140-280*(t-${st})/${dur}`,
        yExpr: baseY,
      };
    case 'float':
      return {
        xExpr: baseX,
        yExpr: `(${baseY})+20*sin((t-${st})*3.5)`,
      };
    case 'bounce':
      return {
        xExpr: `(${baseX})+36*sin((t-${st})*3)`,
        yExpr: `(${baseY})-24*abs(sin((t-${st})*4))`,
      };
    default:
      return { xExpr: baseX, yExpr: baseY };
  }
}

export function buildComposeArgs(params: {
  v1Clips: ResolvedVisualInput[];
  v2Overlays: ResolvedOverlayInput[];
  textLayers: ResolvedTextLayerInput[];
  a1Clips: ResolvedAudioInput[];
  outputPath: string;
  targetFormat: string;
  width: number;
  height: number;
  fps: number;
  crf: number;
  preset: EncodingSpeedPreset;
}): { args: string[]; totalDurationSec: number } {
  const {
    v1Clips,
    v2Overlays,
    textLayers,
    a1Clips,
    outputPath,
    targetFormat,
    width,
    height,
    fps,
    crf,
    preset,
  } = params;

  const totalDurationSec = computeComposeDurationSec({
    v1Clips,
    v2Overlays,
    textClips: textLayers,
    a1Clips,
  });

  const safeW = Math.max(2, Math.round(width / 2) * 2);
  const safeH = Math.max(2, Math.round(height / 2) * 2);
  const safeFps = Math.max(15, Math.min(60, Math.round(fps)));

  const args: string[] = ['-y', '-hide_banner', '-threads', '0'];
  const filterParts: string[] = [];
  let inputIdx = 0;

  filterParts.push(
    `color=c=black:s=${safeW}x${safeH}:r=${safeFps}:d=${totalDurationSec.toFixed(3)}[base0]`
  );
  let currentVideoLabel = 'base0';
  let stepIdx = 0;

  const audioInputLabels: string[] = [];

  // Base silent track ensures exact totalDurationSec and clean mixing even when tracks have gaps
  filterParts.push(
    `anullsrc=r=48000:cl=stereo:d=${totalDurationSec.toFixed(3)}[asilent]`
  );
  audioInputLabels.push('[asilent]');

  // 1. Visual Track V1 (videos + multiple images)
  const sortedV1 = [...v1Clips].sort((a, b) => a.startSec - b.startSec);
  for (const clip of sortedV1) {
    const idx = inputIdx++;
    const startSec = Math.max(0, clip.startSec);
    const dur = Math.max(0.1, clip.durationSec);
    const endSec = startSec + dur;
    const isStaticImage = clip.kind === 'image';

    if (isStaticImage) {
      args.push('-loop', '1', '-t', dur.toFixed(3), '-i', clip.path);
    } else if (clip.kind === 'gif') {
      args.push('-ignore_loop', '0', '-i', clip.path);
    } else {
      if (clip.sourceOffsetSec > 0) {
        args.push('-ss', clip.sourceOffsetSec.toFixed(3));
      }
      args.push('-t', dur.toFixed(3), '-i', clip.path);
    }

    const vPrepLabel = `v1prep_${idx}`;
    const nextVideoLabel = `vstep_${++stepIdx}`;

    filterParts.push(
      `[${idx}:v]trim=duration=${dur.toFixed(3)},scale=${safeW}:${safeH}:force_original_aspect_ratio=decrease,pad=${safeW}:${safeH}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${safeFps},format=yuv420p,setpts=PTS-STARTPTS+${startSec.toFixed(3)}/TB[${vPrepLabel}]`
    );
    filterParts.push(
      `[${currentVideoLabel}][${vPrepLabel}]overlay=0:0:enable='between(t,${startSec.toFixed(3)},${endSec.toFixed(3)})':eof_action=pass[${nextVideoLabel}]`
    );
    currentVideoLabel = nextVideoLabel;

    if (clip.kind === 'video' && clip.hasAudio && clip.volume > 0) {
      const audLabel = `aud_v1_${idx}`;
      const delayMs = Math.round(startSec * 1000);
      const vol = Math.max(0, Math.min(2, clip.volume)).toFixed(2);
      const delayFilter = delayMs > 0 ? `,adelay=${delayMs}|${delayMs}` : '';
      filterParts.push(
        `[${idx}:a]atrim=0:${dur.toFixed(3)},asetpts=PTS-STARTPTS,volume=${vol},aresample=48000,aformat=channel_layouts=stereo${delayFilter}[${audLabel}]`
      );
      audioInputLabels.push(`[${audLabel}]`);
    }
  }

  // 2. Overlay Track V2 (Animated GIFs & floating movable images)
  for (const ov of v2Overlays) {
    const idx = inputIdx++;
    const startSec = Math.max(0, ov.startSec);
    const dur = Math.max(0.1, ov.durationSec);
    const endSec = startSec + dur;
    const targetOverlayW = Math.max(24, Math.round(((ov.wPct / 100) * safeW) / 2) * 2);
    const opacity = Math.max(0, Math.min(1, ov.opacity ?? 1));
    const rotationDeg = ov.rotationDeg ?? 0;
    const playbackRate = Math.max(0.25, Math.min(4, ov.playbackRate ?? 1));

    if (ov.kind === 'gif') {
      args.push('-ignore_loop', '0', '-i', ov.path);
    } else {
      args.push('-loop', '1', '-t', dur.toFixed(3), '-i', ov.path);
    }

    const { xExpr, yExpr } = computeOverlayMotionCoords({
      xPct: ov.xPct,
      yPct: ov.yPct,
      canvasW: safeW,
      canvasH: safeH,
      startSec,
      durationSec: dur,
      motion: ov.motion,
    });

    const ovLabel = `ov_${idx}`;
    const nextVideoLabel = `vstep_${++stepIdx}`;

    filterParts.push(
      `[${idx}:v]trim=duration=${(dur * playbackRate).toFixed(3)},setpts=(PTS-STARTPTS)/${playbackRate.toFixed(3)},fps=${safeFps},scale=${targetOverlayW}:-2,format=rgba,colorchannelmixer=aa=${opacity.toFixed(3)},rotate=${rotationDeg}*PI/180:ow=rotw(iw):oh=roth(ih):c=none,setpts=PTS-STARTPTS+${startSec.toFixed(3)}/TB[${ovLabel}]`
    );
    filterParts.push(
      `[${currentVideoLabel}][${ovLabel}]overlay=x='${xExpr}':y='${yExpr}':enable='between(t,${startSec.toFixed(3)},${endSec.toFixed(3)})':eof_action=pass[${nextVideoLabel}]`
    );
    currentVideoLabel = nextVideoLabel;
  }

  // 3. Text Track T1 (Pre-rendered pixel-perfect transparent PNG layers using Windows fonts + RTL shaping)
  for (const txt of textLayers) {
    const idx = inputIdx++;
    const startSec = Math.max(0, txt.startSec);
    const dur = Math.max(0.1, txt.durationSec);
    const endSec = startSec + dur;

    args.push('-loop', '1', '-t', dur.toFixed(3), '-i', txt.pngPath);

    const txtLabel = `txt_${idx}`;
    const nextVideoLabel = `vstep_${++stepIdx}`;
    const fadeIn = Math.max(0, Math.min(dur, txt.fadeInSec ?? 0));
    const fadeOut = Math.max(0, Math.min(dur, txt.fadeOutSec ?? 0));
    const alphaFilters = [
      fadeIn > 0 ? `fade=t=in:st=0:d=${fadeIn.toFixed(3)}:alpha=1` : '',
      fadeOut > 0 ? `fade=t=out:st=${Math.max(0, dur - fadeOut).toFixed(3)}:d=${fadeOut.toFixed(3)}:alpha=1` : '',
    ].filter(Boolean).join(',');
    filterParts.push(
      `[${idx}:v]format=rgba${alphaFilters ? ',' + alphaFilters : ''},setpts=PTS-STARTPTS+${startSec.toFixed(3)}/TB[${txtLabel}]`
    );
    filterParts.push(
      `[${currentVideoLabel}][${txtLabel}]overlay=0:0:enable='between(t,${startSec.toFixed(3)},${endSec.toFixed(3)})':eof_action=pass[${nextVideoLabel}]`
    );
    currentVideoLabel = nextVideoLabel;
  }

  // 4. Audio Track A1
  for (const aud of a1Clips) {
    const idx = inputIdx++;
    const startSec = Math.max(0, aud.startSec);
    const dur = Math.max(0.1, aud.durationSec);

    if (aud.sourceOffsetSec > 0) {
      args.push('-ss', aud.sourceOffsetSec.toFixed(3));
    }
    args.push('-t', dur.toFixed(3), '-i', aud.path);

    const audLabel = `aud_a1_${idx}`;
    const delayMs = Math.round(startSec * 1000);
    const vol = Math.max(0, Math.min(2, aud.volume)).toFixed(2);
    const delayFilter = delayMs > 0 ? `,adelay=${delayMs}|${delayMs}` : '';

    filterParts.push(
      `[${idx}:a]atrim=0:${dur.toFixed(3)},asetpts=PTS-STARTPTS,volume=${vol},aresample=48000,aformat=channel_layouts=stereo${delayFilter}[${audLabel}]`
    );
    audioInputLabels.push(`[${audLabel}]`);
  }

  filterParts.push(
    `${audioInputLabels.join('')}amix=inputs=${audioInputLabels.length}:duration=longest:dropout_transition=0:normalize=0,atrim=duration=${totalDurationSec.toFixed(3)}[outa]`
  );
  filterParts.push(`[${currentVideoLabel}]format=yuv420p[outv]`);

  args.push('-filter_complex', filterParts.join(';'));
  args.push('-map', '[outv]', '-map', '[outa]');
  args.push('-t', totalDurationSec.toFixed(3));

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

  if (targetFormat === 'mp4' || targetFormat === 'mov') {
    args.push('-movflags', '+faststart');
  }

  args.push(outputPath);
  return { args, totalDurationSec };
}
