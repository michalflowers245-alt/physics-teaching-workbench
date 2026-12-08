import {dirname,join,relative,sep} from 'node:path';
import {writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {ffmpeg,runTool,verifyClip,probeVideo} from './production-media.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const frameScript=join(here,'..','scripts','render-physics-frame.swift');
const canvas={width:1920,height:1080,windowWidth:1696,windowHeight:832,left:112,top:124};
// Conservative stylus-tap repair: short impulsive samples are interpolated; untouched samples remain unchanged.
const voiceImpulseFilter='adeclick=window=55:overlap=75:threshold=3:burst=2:method=save';
const voiceToneFilter=[voiceImpulseFilter,'highpass=f=80:poles=2','equalizer=f=3500:t=q:w=1.2:g=1.5'].join(',');
// Leave headroom for AAC true-peak overshoot; verify the encoded delivery at or below -1.5 dBTP.
const voiceLoudness={integrated:-16,truePeak:-2,range:11};

async function measuredVoiceLoudness({source,dir,dualMono,onProgress}){
  const settings=`I=${voiceLoudness.integrated}:TP=${voiceLoudness.truePeak}:LRA=${voiceLoudness.range}`+
    (dualMono?':dual_mono=true':'');
  const result=await runTool(ffmpeg,['-nostdin','-hide_banner','-v','info','-i',source,'-map','0:a:0','-vn',
    '-af',`${voiceToneFilter},loudnorm=${settings}:print_format=json`,'-progress','pipe:1','-nostats','-f','null','-'],
    {cwd:dir,timeout:900_000,captureStderr:true,onProgress});
  const block=[...result.stderr.matchAll(/\{\s*"input_i"\s*:[\s\S]*?\}/gu)].at(-1)?.[0];
  if(!block)throw new Error('无法读取人声音轨的两遍响度测量结果');
  const measured=JSON.parse(block);
  for(const key of ['input_i','input_tp','input_lra','input_thresh','target_offset']){
    if(!Number.isFinite(Number(measured[key])))throw new Error(`响度测量值无效：${key}`);
  }
  return {settings,measured};
}

async function composeKnowledgeLayout({source,dir,geometry,duration,slides,onProgress,onStage}){
  if(!slides?.length)return source;
  const panel=join(dir,'knowledge-panel.mp4');
  const combined=join(dir,'knowledge-composed.mp4');
  const list=slides.map(slide=>{
    const name=relative(dir,slide.image).split(sep).join('/');
    if(!/^cards\/knowledge-\d+\.png$/.test(name)||!Number.isFinite(slide.duration)||slide.duration<=0)throw new Error('课堂知识图卡时间段无效');
    return `file '${name}'\nduration ${slide.duration.toFixed(4)}`;
  });
  list.push(`file '${relative(dir,slides.at(-1).image).split(sep).join('/')}'`);
  await writeFile(join(dir,'knowledge-panel.txt'),list.join('\n')+'\n',{mode:0o600});
  onStage?.('生成右侧知识图卡画面');
  await runTool(ffmpeg,['-nostdin','-v','error','-y','-f','concat','-safe','1','-i','knowledge-panel.txt',
    '-vf','scale=416:832:flags=lanczos,setsar=1,fps=30','-t',String(duration),'-an','-c:v','libx264','-preset','veryfast',
    '-crf','18','-pix_fmt','yuv420p','-movflags','+faststart','-progress','pipe:1','-nostats',panel],
    {cwd:dir,timeout:900_000,onProgress:(seconds)=>onProgress?.('生成右侧知识图卡画面',seconds,duration)});
  const filter='[0:v:0]scale=1280:832:force_original_aspect_ratio=decrease:flags=lanczos,pad=1280:832:(ow-iw)/2:(oh-ih)/2:color=white,setsar=1[lesson];'+
    '[1:v:0]scale=416:832:force_original_aspect_ratio=decrease:flags=lanczos,pad=416:832:(ow-iw)/2:(oh-ih)/2:color=white,setsar=1[knowledge];'+
    '[lesson][knowledge]hstack=inputs=2:shortest=1,setsar=1,format=yuv420p[outv]';
  onStage?.('合成原视频与右侧图卡');
  await runTool(ffmpeg,['-nostdin','-v','error','-y','-i',source,'-i',panel,'-filter_complex',filter,
    '-map','[outv]','-map','0:a:0','-shortest','-fps_mode:v','passthrough','-c:v','libx264','-preset','veryfast',
    '-crf','18','-profile:v','high','-pix_fmt','yuv420p','-c:a','copy','-movflags','+faststart','-progress','pipe:1','-nostats',combined],
    {cwd:dir,timeout:900_000,onProgress:(seconds)=>onProgress?.('合成原视频与右侧图卡',seconds,duration)});
  return combined;
}

export async function applyPhysicsFrame({source,output,dir,geometry,title,expectedDuration,slides,onProgress,onStage}){
  const frame=join(dir,'physics-frame.png');
  const label=String(title||'物理知识点').replace(/\s+/gu,' ').trim().slice(0,16)||'物理知识点';
  await runTool('/usr/bin/swift',[frameScript,label,frame],{timeout:120_000});

  const fps=Math.max(1,Math.min(120,Number(geometry.fps)||30));
  const lessonSource=await composeKnowledgeLayout({source,dir,geometry,duration:expectedDuration,slides,onProgress,onStage});
  const sourceInfo=await probeVideo(lessonSource);
  const dualMono=sourceInfo.audio.channels===1;
  onStage?.('分析人声音轨与响度');
  const {measured}=await measuredVoiceLoudness({source:lessonSource,dir,dualMono,
    onProgress:(seconds)=>onProgress?.('分析人声音轨与响度',seconds,expectedDuration)});
  const normalizer=`loudnorm=I=${voiceLoudness.integrated}:TP=${voiceLoudness.truePeak}:LRA=${voiceLoudness.range}`+
    `:measured_I=${measured.input_i}:measured_TP=${measured.input_tp}:measured_LRA=${measured.input_lra}`+
    `:measured_thresh=${measured.input_thresh}:offset=${measured.target_offset}:linear=true`+
    (dualMono?':dual_mono=true':'')+':print_format=json';
  const filter=`[0:v:0]scale=${canvas.windowWidth}:${canvas.windowHeight}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${canvas.windowWidth}:${canvas.windowHeight}:(ow-iw)/2:(oh-ih)/2:color=white,setsar=1[lesson];[1:v:0]format=rgba[frame];[frame][lesson]overlay=${canvas.left}:${canvas.top}:format=auto,format=yuv420p[outv]`;
  onStage?.('添加物理外框并导出最终成片');
  await runTool(ffmpeg,['-nostdin','-v','error','-y','-i',lessonSource,
    '-loop','1','-framerate',String(fps),'-i',frame,
    '-filter_complex',filter,'-map','[outv]','-map','0:a:0','-af',`${voiceToneFilter},${normalizer}`,'-shortest',
    '-fps_mode:v','passthrough','-c:v','libx264','-preset','veryfast','-crf','18','-profile:v','high','-pix_fmt','yuv420p',
    '-c:a','aac','-b:a',dualMono?'160k':'192k','-ar',String(sourceInfo.audio.sample_rate||48000),
    '-ac',String(sourceInfo.audio.channels||1),'-t',String(expectedDuration),'-movflags','+faststart','-progress','pipe:1','-nostats',output],
    {cwd:dir,timeout:900_000,onProgress:(seconds)=>onProgress?.('添加物理外框并导出最终成片',seconds,expectedDuration)});

  const resultGeometry={width:canvas.width,height:canvas.height,fps};
  const duration=await verifyClip(output,expectedDuration,resultGeometry);
  return {duration,mode:'初中物理亮色外框',frame:'初中物理亮色外框',voiceProcessing:{method:'FFmpeg 温和脉冲修复、清晰化与两遍响度规范化',impulseNoiseReduction:{filter:'adeclick',windowMs:55,overlapPercent:75,threshold:3,burstPercent:2,method:'save'},highPassHz:80,presenceEqHz:3500,presenceEqDb:1.5,targetLufs:voiceLoudness.integrated,targetTruePeakDbtp:voiceLoudness.truePeak,dualMono}};
}
