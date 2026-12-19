# cmp.py — measure.html の結果を比べる。uv run --with numpy --with pillow python ../cmp.py <基準> <比べる>...（out/ で実行）
import json,sys,numpy as np
from PIL import Image
names=sys.argv[1:]
J={n:json.load(open(n+'.json')) for n in names}
for n in names: print(n, 'subgroup-matrix' in str(J[n]['gpu']['features']), round(J[n]['load_s']), round(J[n]['gen_s']), [s[:8] for s in J[n]['latent_sha']], J[n]['image_sha'][:8])
ref=names[0]
for o in names[1:]:
  a=np.fromfile(ref+'.bin',np.float32).reshape(4,-1); b=np.fromfile(o+'.bin',np.float32).reshape(4,-1)
  print(ref,'vs',o)
  for k in range(4): print(' step',k,'maxabs %.3g rms %.3g scale %.3g'%(np.abs(a[k]-b[k]).max(),np.sqrt(((a[k]-b[k])**2).mean()),np.abs(a[k]).mean()))
  A=np.asarray(Image.open(ref+'.png')).astype(int); B=np.asarray(Image.open(o+'.png')).astype(int)
  d=np.abs(A-B); print(' img maxdiff',d.max(),'mean %.3f'%d.mean(),'pix differ %.3f'%(d.max(-1)>0).mean(), 'pix >8: %.4f'%(d.max(-1)>8).mean())
