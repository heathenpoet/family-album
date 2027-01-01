import json,re
from playwright.sync_api import sync_playwright
U='http://localhost:8200';PG='/home/claude/archive/pages/IMG_3809.jpg';W=dict(admin='admin words here',add='family words here',view='looking words here')
def wf(pg,js,timeout=30000):
  for _ in range(timeout//250):
    if pg.evaluate('()=>!!('+js+')'):return
    pg.wait_for_timeout(250)
  raise Exception('never: '+js)
def D(pg):
  j=pg.evaluate("async()=>(await(await fetch('/api/sync',{method:'POST',headers:{'x-album':'1'},body:'{}'})).json()).shards");o={k:{} for k in('photos','pages','people','links')}
  for k,x in j.items():o[k.split('/')[1]].update(x['docs'])
  return o
def has(pg,n):
  for _ in range(80):
    if len(D(pg)['photos'])>=n:return
    pg.wait_for_timeout(400)
  raise Exception('not saved')
with sync_playwright() as p:
  b=p.chromium.launch(args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required']);errs=[]
  def user(**k):
    c=b.new_context(viewport=k.get('vp') or {'width':1180,'height':800},permissions=['microphone'],accept_downloads=True);pg=c.new_page();pg.on('pageerror',lambda e:errs.append(str(e)));pg.on('console',lambda m:m.type=='error' and '401' not in m.text and errs.append(m.text));return pg
  def login(pg,w):pg.goto(U+'/#album');pg.fill('#p',w);pg.click('button');pg.wait_for_selector('#cog',timeout=8000);pg.wait_for_timeout(700)
  o=user();o.set_extra_http_headers({'x-owner':'1'});o.goto(U+'/setup')
  for k in W:o.fill('#'+k,W[k])
  o.click('button');o.wait_for_selector('#cog');o.close();a=user();login(a,W['admin']);print('empty to begin with:',len(D(a)['photos']))
  a.click('#cog');a.set_input_files('#rsf','/tmp/all.zip');a.wait_for_timeout(1000);print(a.inner_text('#rst'));a.click('#rsgo');has(a,2);a.wait_for_timeout(2500);x,y=json.load(open('/tmp/before.json')),D(a)
  st=lambda d:{k:{'s':len(v['sounds'])} if 0 else {f:v.get(f) for f in('desc','date','place','people','tags','w','h','box','straight','added','page')}|{'faces':v.get('faces'),'n':[(z['title'] if 'title' in z else '',z['secs']) for z in v.get('sounds') or []]} for k,v in d['photos'].items()}
  X,Y=st(x),st(y);[print(k,f,str(X[k][f])[:200],'->',str(Y.get(k,{}).get(f))[:200]) for k in X for f in X[k] if X[k][f]!=Y.get(k,{}).get(f)]
  print('photos same',st(x)==st(y),'people same',x['people']==y['people'],'pages',len(x['pages'])==len(y['pages']))
  a.evaluate("location.hash='album'");a.wait_for_timeout(900);a.keyboard.press('Escape');print('pictures load',a.evaluate("[...document.querySelectorAll('#albumb img')].map(i=>i.naturalWidth>0)"));v=user();login(v,W['view']);print('viewer note hidden',v.is_hidden('#note'));print('ERR',errs);b.close()
