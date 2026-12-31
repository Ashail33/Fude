"""Cut one recorded chunk into per-line clips: whisper word times + kana alignment to the known lines."""
import sys, json, subprocess, wave, difflib, re, numpy as np, os
from faster_whisper import WhisperModel
import pykakasi
kks = pykakasi.kakasi()
def kana(t):
    t = re.sub(r'[^\w\u3040-\u30ff\u4e00-\u9fff]', '', t)
    return ''.join(x['hira'] for x in kks.convert(t))
_m = None
def model():
    global _m
    _m = _m or WhisperModel('small', device='cpu', compute_type='int8')
    return _m
def silences(path):
    out = subprocess.run(['ffmpeg','-hide_banner','-i',path,'-af','silencedetect=noise=-38dB:d=0.18','-f','null','-'],capture_output=True,text=True).stderr
    s = [float(x) for x in re.findall(r'silence_start: ([0-9.]+)', out)]
    e = [float(x) for x in re.findall(r'silence_end: ([0-9.]+)', out)]
    return list(zip(s, e))
def run(mp3, lines, outdir, start_index=0):
    wav = mp3 + '.wav'
    subprocess.run(['ffmpeg','-loglevel','error','-y','-i',mp3,'-ar','16000','-ac','1',wav],check=True)
    w = wave.open(wav); sr = w.getframerate(); a = np.frombuffer(w.readframes(w.getnframes()),dtype=np.int16).astype(np.float32)/32768
    dur = len(a)/sr
    segs, _ = model().transcribe(a, language='ja', word_timestamps=True, condition_on_previous_text=False)
    # whisper characters (as kana) each with a time
    hk, ht = [], []
    for s in segs:
        for wd in s.words:
            k = kana(wd.word)
            for i, ch in enumerate(k):
                hk.append(ch); ht.append(wd.start + (wd.end - wd.start) * (i + 0.5) / max(1, len(k)))
    # expected characters with line ids
    ek, eid = [], []
    for li, l in enumerate(lines):
        for ch in kana(l['say']): ek.append(ch); eid.append(li)
    sm = difflib.SequenceMatcher(None, ek, hk, autojunk=False)
    t_of = [None] * len(ek)
    for b in sm.get_matching_blocks():
        for j in range(b.size): t_of[b.a + j] = ht[b.b + j]
    # first/last matched time per line, and match ratio
    first, last, hits = {}, {}, {}
    for i, li in enumerate(eid):
        if t_of[i] is None: continue
        first.setdefault(li, t_of[i]); last[li] = t_of[i]; hits[li] = hits.get(li, 0) + 1
    sil = silences(mp3)
    def gap_near(t, lo, hi):
        # the silence midpoint closest to t inside (lo, hi); else t
        best = None
        for s, e in sil:
            m = (s + e) / 2
            if lo < m < hi and (best is None or abs(m - t) < abs(best - t)): best = m
        return best if best is not None else t
    n = len(lines); cuts = [0.0]
    for li in range(n - 1):
        if li in last and li + 1 in first:
            cuts.append(gap_near((last[li] + first[li + 1]) / 2, last[li], first[li + 1] + 0.05))
        else:
            cuts.append(None)
    cuts.append(dur)
    res = []
    for li, l in enumerate(lines):
        total = len(kana(l['say'])) or 1
        ratio = hits.get(li, 0) / total
        a0, a1 = cuts[li], cuts[li + 1]
        ok = a0 is not None and a1 is not None and ratio >= 0.6 and a1 - a0 > 0.3
        name = None
        if ok:
            name = f'{start_index + li}.mp3'
            subprocess.run(['ffmpeg','-loglevel','error','-y','-ss',f'{max(0,a0-0.02):.3f}','-to',f'{a1:.3f}','-i',mp3,
                            '-af','silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,afade=t=in:d=0.01',
                            '-ac','1','-b:a','64k',os.path.join(outdir,name)],check=True)
        res.append({'jp': l['jp'], 'file': name, 'ratio': round(ratio, 2)})
    return res
if __name__ == '__main__':
    mp3, linesf, outdir = sys.argv[1:4]
    os.makedirs(outdir, exist_ok=True)
    r = run(mp3, json.load(open(linesf)), outdir)
    print(json.dumps(r, ensure_ascii=False, indent=0))
