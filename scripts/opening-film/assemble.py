"""Build the opening film: shots in order, voices on cue, ducked music, optional burned subtitles."""
import json, subprocess, os, sys
D = '/tmp/film'
S = json.load(open(f'{D}/script.json'))
SHOT = 10.0
def dur(p): return float(subprocess.run(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',p],capture_output=True,text=True).stdout or 0)
shots = [s for s in S if os.path.exists(f"{D}/shots/{s['n']}.mp4")]
# 1) video track: shots that continue the last one cut straight on; a new scene dips through black
os.makedirs(f'{D}/norm', exist_ok=True)
fresh = {s['n'] for s in S if 'start' in s} | {17, 18}
for k, s in enumerate(shots):
    n = s['n']; nxt = shots[k+1]['n'] if k+1 < len(shots) else None
    f = []
    if n in fresh: f.append(f"fade=t=in:st=0:d={1.2 if k == 0 else 0.45}")
    if nxt is None: f.append(f'fade=t=out:st={SHOT-1.8}:d=1.8')
    elif nxt in fresh: f.append(f'fade=t=out:st={SHOT-0.45}:d=0.45')
    vf = ','.join(['fps=24','scale=1280:714','setsar=1'] + f + ['format=yuv420p'])
    subprocess.run(['ffmpeg','-loglevel','error','-y','-i',f"{D}/shots/{n}.mp4",'-t',str(SHOT),'-an','-vf',vf,'-c:v','libx264','-preset','veryfast','-crf','19',f'{D}/norm/{n}.mp4'],check=True)
lst = f'{D}/concat.txt'
open(lst,'w').write(''.join(f"file 'norm/{s['n']}.mp4'\n" for s in shots))
subprocess.run(['ffmpeg','-loglevel','error','-y','-f','concat','-safe','0','-i',lst,'-an','-c','copy',f'{D}/video.mp4'],check=True)
total = len(shots) * SHOT
# 2) voice track: each line 1.2 s into its shot
cues, inputs, filt = [], [], []
for i, s in enumerate(shots):
    v = f"{D}/vo/{s['n']}.mp3"
    if not os.path.exists(v): continue
    t = i * SHOT + 1.2
    cues.append({'n': s['n'], 't': round(t, 2), 'end': round(t + dur(v), 2), 'who': s['who'], 'jp': s['jp'], 'en': s['en']})
    inputs += ['-i', v]
    k = len(inputs)//2 - 1
    filt.append(f'[{k}:a]adelay={int(t*1000)}|{int(t*1000)},volume=1.6[v{k}]')
n = len(inputs)//2
filt.append(''.join(f'[v{k}]' for k in range(n)) + f'amix=inputs={n}:normalize=0,apad=whole_dur={total}[voice]')
subprocess.run(['ffmpeg','-loglevel','error','-y',*inputs,'-filter_complex',';'.join(filt),'-map','[voice]','-t',str(total),'-ar','44100','-ac','2',f'{D}/voice.wav'],check=True)
# 3) music under it, dipping while someone speaks
music = f'{D}/music.mp3'
if os.path.exists(music):
    subprocess.run(['ffmpeg','-loglevel','error','-y','-i',f'{D}/voice.wav','-i',music,'-filter_complex',
        f'[1:a]atrim=0:{total},afade=t=out:st={total-4}:d=4,volume=0.55[m];[m][0:a]sidechaincompress=threshold=0.03:ratio=6:attack=20:release=600[duck];[duck][0:a]amix=inputs=2:normalize=0[a]',
        '-map','[a]','-ar','44100','-ac','2',f'{D}/mix.wav'],check=True)
else:
    os.replace(f'{D}/voice.wav', f'{D}/mix.wav')
json.dump(cues, open(f'{D}/cues.json','w'), ensure_ascii=False, indent=1)
# 4) the film for the game (no burned text: the game shows the lines itself, with furigana)
subprocess.run(['ffmpeg','-loglevel','error','-y','-i',f'{D}/video.mp4','-i',f'{D}/mix.wav','-c:v','copy','-c:a','aac','-b:a','160k','-shortest','-movflags','+faststart',f'{D}/opening.mp4'],check=True)
# 5) a preview with subtitles (Japanese over English)
def ts(x): h=int(x//3600); m=int(x%3600//60); s=x%60; return f'{h}:{m:02d}:{s:05.2f}'
ass = ['[Script Info]','PlayResX: 1280','PlayResY: 714','[V4+ Styles]',
 'Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, BorderStyle, Outline, Shadow, Alignment, MarginV',
 'Style: JP,Noto Sans CJK JP,38,&H00FFFFFF,&H00301810,&H80000000,1,1,3,1,2,70',
 'Style: EN,Noto Sans CJK JP,24,&H00E0E8FF,&H00301810,&H80000000,0,1,2,1,2,30',
 '[Events]','Format: Layer, Start, End, Style, Text']
for c in cues:
    e = max(c['end'] + 0.8, c['t'] + 3.0)
    ass.append(f"Dialogue: 0,{ts(c['t'])},{ts(e)},JP,{c['jp']}")
    ass.append(f"Dialogue: 0,{ts(c['t'])},{ts(e)},EN,{c['en']}")
open(f'{D}/subs.ass','w').write('\n'.join(ass)+'\n')
subprocess.run(['ffmpeg','-loglevel','error','-y','-i',f'{D}/opening.mp4','-vf',f'ass={D}/subs.ass','-c:v','libx264','-preset','veryfast','-crf','22','-c:a','copy',f'{D}/Opening-film-preview.mp4'],check=True)
print('shots', len(shots), 'length', total, 's')
