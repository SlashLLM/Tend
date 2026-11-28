// Assembles demo/record.mjs output into one narrated MP4 with chapter cards.
// Usage: node demo/assemble.mjs <scratch video dir>   → <dir>/tend-walkthrough.mp4 + chapters.txt
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const DIR = process.argv[2];
const T = JSON.parse(fs.readFileSync(path.join(DIR, 'timeline.json'), 'utf8'));
const DUR = JSON.parse(fs.readFileSync(path.join(DIR, 'durations.json'), 'utf8'));
const VO = path.join(DIR, 'vo');
const WORK = path.join(DIR, 'parts');
fs.rmSync(WORK, { recursive: true, force: true });
fs.mkdirSync(WORK, { recursive: true });
const W = 1440, H = 900, BG = '0xF6F1EA', INK = '0x2B2A28', ACCENT = '0xB4540F';
const FONT = 'C\\:/Windows/Fonts/segoeui.ttf', BOLD = 'C\\:/Windows/Fonts/segoeuib.ttf';
const ENC = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2'];

const CARDS = {
  c0: ['Tend', 'A walkthrough of everything new'],
  c1: ['Part 1', 'Getting started'],
  c2: ['Part 2', 'The needs analysis, and a plan made together'],
  c3: ['Part 3', 'A Centre Leader’s day'],
  c4: ['Part 4', 'Aisha, the educator'],
  c5: ['Part 5', 'Mentors'],
  c6: ['Part 6', 'HQ and admin'],
  c7: ['That’s everything', 'Local demo data · made-up people'],
};
const ff = (args) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: ['ignore', 'inherit', 'inherit'] });
const txt = (name, s) => {
  const p = path.join(WORK, name);
  fs.writeFileSync(p, s);
  return p.replace(/\\/g, '/').replace(/^([A-Za-z]):/, '$1\\:');
};

const parts = [];
const chapters = [];
let clock = 0;
let i = 0;
for (const shot of T.shots) {
  const out = path.join(WORK, `${String(i++).padStart(3, '0')}.mp4`);
  if (shot.kind === 'card') {
    const [big, small] = CARDS[shot.id];
    const dur = (DUR[shot.id] ?? 2) + 1.4;
    const vf = [
      `drawtext=fontfile='${BOLD}':textfile='${txt(`${shot.id}a.txt`, big)}':fontcolor=${ACCENT}:fontsize=84:x=(w-text_w)/2:y=h/2-110`,
      `drawtext=fontfile='${FONT}':textfile='${txt(`${shot.id}b.txt`, small)}':fontcolor=${INK}:fontsize=44:x=(w-text_w)/2:y=h/2+10`,
      `fade=in:st=0:d=0.4,fade=out:st=${(dur - 0.4).toFixed(2)}:d=0.4`,
    ].join(',');
    ff(['-f', 'lavfi', '-i', `color=c=${BG}:s=${W}x${H}:r=30:d=${dur}`, '-i', path.join(VO, `${shot.id}.wav`), '-filter_complex', `[0:v]${vf}[v];[1:a]aresample=48000,adelay=500|500,apad[a]`, '-map', '[v]', '-map', '[a]', '-t', String(dur), ...ENC, out]);
    if (/^c[1-6]$/.test(shot.id)) chapters.push(`${fmt(clock)} ${big} — ${small}`);
    clock += dur;
    parts.push(out);
    continue;
  }
  const dur = (shot.to - shot.from) / 1000;
  const inputs = [];
  for (const name of shot.segs) inputs.push('-ss', ((shot.from - T.segs[name].t0) / 1000).toFixed(3), '-t', dur.toFixed(3), '-i', T.segs[name].video);
  let vgraph;
  if (shot.kind === 'full') vgraph = `[0:v]fps=30,scale=${W}:${H},setsar=1[v]`;
  else if (shot.kind === 'split') {
    const lab = (n, s) => `drawtext=fontfile='${BOLD}':textfile='${txt(`lab${i}${n}.txt`, s)}':fontcolor=${ACCENT}:fontsize=30:x=(w-text_w)/2:y=22`;
    // each half was recorded at 940×1100, so it is shown at ~0.76 scale (readable), filling its side
    vgraph = `[0:v]fps=30,scale=-2:${H - 74}[a];[1:v]fps=30,scale=-2:${H - 74}[b];` +
      `color=c=${BG}:s=${W}x${H}:r=30[bg];[bg][a]overlay=(${W / 2}-w)/2:70:shortest=1[t];[t][b]overlay=${W / 2}+(${W / 2}-w)/2:70,` +
      `${lab('a', 'Nadia (educator)').replace('(w-text_w)/2', '362-text_w/2')},${lab('b', 'Sandra (Centre Leader)').replace('(w-text_w)/2', '1078-text_w/2')}[v]`;
  } else {
    // phone: the 412×860 recording, scaled up and framed in a simple device outline
    vgraph = `[0:v]fps=30,scale=-2:820[p];color=c=${BG}:s=${W}x${H}:r=30[bg];[bg]drawbox=x=(${W}-412)/2:y=24:w=412:h=852:color=${INK}:t=fill[f];[f][p]overlay=(W-w)/2:40:shortest=1,` +
      `drawtext=fontfile='${FONT}':textfile='${txt(`ph${i}.txt`, 'On Sandra’s phone')}':fontcolor=${INK}:fontsize=30:x=120:y=h/2-20[v]`;
  }
  const cues = T.cues.filter((c) => c.at >= shot.from - 50 && c.at < shot.to);
  const n = shot.segs.length;
  cues.forEach((c) => inputs.push('-i', path.join(VO, `${c.id}.wav`)));
  const agraph = cues.length
    ? cues.map((c, k) => { const d = Math.max(0, c.at - shot.from); return `[${n + k}:a]aresample=48000,adelay=${d}|${d}[c${k}]`; }).join(';') +
      `;${cues.map((_, k) => `[c${k}]`).join('')}amix=inputs=${cues.length}:normalize=0:dropout_transition=0,apad[a]`
    : `anullsrc=r=48000:cl=stereo[a]`;
  ff([...inputs, '-filter_complex', `${vgraph};${agraph}`, '-map', '[v]', '-map', '[a]', '-t', dur.toFixed(3), ...ENC, out]);
  clock += dur;
  parts.push(out);
}

const list = path.join(WORK, 'list.txt');
fs.writeFileSync(list, parts.map((p) => `file '${p.replace(/\\/g, '/')}'`).join('\n'));
const final = path.join(DIR, 'tend-walkthrough.mp4');
ff(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', final]);
fs.writeFileSync(path.join(DIR, 'chapters.txt'), chapters.join('\n') + `\n\nTotal ${fmt(clock)}\n`);
console.log(final, fmt(clock));

function fmt(s) {
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}
