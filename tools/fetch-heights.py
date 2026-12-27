# IGN BD TOPO buildings (Etalab open licence) -> bdtopo.json: [lon, lat, ring, height to the gutter, floors, year, use, wall, roof]
import json,urllib.request,concurrent.futures as cf,time,sys
B=(2.2800,48.8355,2.3770,48.8915);U='https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=BDTOPO_V3:batiment&OUTPUTFORMAT=application/json&SRSNAME=EPSG:4326&COUNT=5000&STARTINDEX=%d&SORTBY=cleabs&BBOX=%f,%f,%f,%f,EPSG:4326'
def get(b,i):
    for k in range(4):
        try:return json.load(urllib.request.urlopen(urllib.request.Request(U%((i,)+b),headers={'User-Agent':'city-map-builder/1.0'}),timeout=60))
        except Exception as e:err=e;time.sleep(3)
    raise err
def tile(b):
    o=[];i=0
    while True:
        d=get(b,i);o+=d['features'];i+=5000
        if len(d['features'])<5000:return o
nx,ny=4,3;T=[(B[0]+(B[2]-B[0])*i/nx,B[1]+(B[3]-B[1])*j/ny,B[0]+(B[2]-B[0])*(i+1)/nx,B[1]+(B[3]-B[1])*(j+1)/ny) for i in range(nx) for j in range(ny)]
S={}
with cf.ThreadPoolExecutor(4) as ex:
    for fs in ex.map(tile,T):
        for f in fs:S[f['properties']['cleabs']]=f
print(len(S));f=next(iter(S.values()));print({k:v for k,v in f['properties'].items() if v is not None})
out=[]
for f in S.values():
    p=f['properties'];g=f['geometry'];r=g['coordinates'][0][0] if g['type']=='MultiPolygon' else g['coordinates'][0];r=[[round(q[0],6),round(q[1],6)] for q in r]
    out.append([r,p.get('hauteur'),p.get('nombre_d_etages'),(p.get('date_d_apparition') or '')[:4],p.get('usage_1'),p.get('nature'),p.get('materiaux_des_murs'),p.get('materiaux_de_la_toiture')])
json.dump(out,open(sys.argv[1],'w'))
