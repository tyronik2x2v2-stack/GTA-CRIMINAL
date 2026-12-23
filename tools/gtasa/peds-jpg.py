import sys,os,glob,json,struct
from PIL import Image
d=sys.argv[1]; m={}
for f in glob.glob(d+'/tex/*.png'):
    im=Image.open(f).convert('RGBA')
    if im.getextrema()[3][0]>=128:
        n=f[:-4]+'.jpg'; im.convert('RGB').save(n,quality=86,optimize=True); os.remove(f); m[os.path.basename(f)]=os.path.basename(n)
for g in glob.glob(d+'/*.glb'):
    b=open(g,'rb').read(); n=struct.unpack_from('<I',b,12)[0]; j=json.loads(b[20:20+n]); rest=b[20+n:]
    for i in j.get('images',[]):
        q=i['uri'][4:]; q=m.get(q,q); i['uri']='tex/'+q; i['name']=q; i['mimeType']='image/jpeg' if q.endswith('jpg') else 'image/png'; i.pop('mimeType')
    s=json.dumps(j,separators=(',',':')).encode(); s+=b' '*(-len(s)%4)
    open(g,'wb').write(b[:8]+struct.pack('<III',20+len(s)+len(rest),len(s),0x4E4F534A)+s+rest)
print(len(m))
