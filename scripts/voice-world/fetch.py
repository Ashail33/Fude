import json, sys, os, re, subprocess
sys.path.insert(0, '/tmp/vo')
C = json.load(open('/tmp/chunks.json'))
norm = lambda t: re.sub(r'\s+', '', t)
by_text = {norm('\n'.join(l['say'] for l in c['lines'])): c for c in C}
from split import run
for f in sys.argv[1:]:
    d = json.load(open(f))
    for m in d.get('media', []):
        c = by_text.get(norm(m.get('prompt') or ''))
        if not c: print('no match', (m.get('prompt') or '')[:30]); continue
        out = f"/tmp/vo/out/{c['id']}"
        if os.path.exists(out + '/result.json'): continue
        os.makedirs(out, exist_ok=True)
        mp3 = f"/tmp/vo/c{c['id']}.mp3"
        subprocess.run(['curl', '-sL', '-o', mp3, m['url']], check=True)
        r = run(mp3, c['lines'], out)
        json.dump({'g': c['g'], 'lines': r}, open(out + '/result.json', 'w'), ensure_ascii=False)
        print(c['id'], c['g'], sum(1 for x in r if x['file']), '/', len(r), flush=True)
