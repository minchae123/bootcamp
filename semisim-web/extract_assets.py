"""Extract the user-provided Finalv1 Godot pack's stage preview assets and guides."""
from pathlib import Path
import struct,hashlib,re,json,sys
root=Path(__file__).resolve().parent; d=(Path(sys.argv[1]) if len(sys.argv)>1 else root.parent/'Finalv1.exe').read_bytes()
assert d[-4:]==b'GDPC'
s=len(d)-12-struct.unpack_from('<Q',d,len(d)-12)[0]; assert d[s:s+4]==b'GDPC'
base=s+struct.unpack_from('<Q',d,s+24)[0]; o=s+struct.unpack_from('<Q',d,s+32)[0]
count=struct.unpack_from('<I',d,o)[0];o+=4
for i in range(count):
 length=struct.unpack_from('<I',d,o)[0];o+=4;name=d[o:o+length].rstrip(b'\0').decode();o+=length
 pos,size=struct.unpack_from('<QQ',d,o); md=d[o+16:o+32];o+=36
 image=re.fullmatch(r'\.godot/imported/(p\d+)\.webp-[a-f0-9]+\.ctex',name)
 guide=re.fullmatch(r'guide/(p\d+)\.json',name)
 if not (image or guide):continue
 if int((image or guide)[1][1:])>8:continue
 data=d[base+pos:base+pos+size];assert hashlib.md5(data).digest()==md
 if image:
  k=data.find(b'RIFF');assert data[k+8:k+12]==b'WEBP';size=struct.unpack_from('<I',data,k+4)[0]+8
  (root/'assets'/f'{image[1]}.webp').write_bytes(data[k:k+size])
 else:
  json.loads(data);(root/'guides'/f'{guide[1]}.json').write_bytes(data)
print('Extracted',len(list((root/'assets').glob('*.webp'))),'images and',len(list((root/'guides').glob('*.json'))),'guides')
