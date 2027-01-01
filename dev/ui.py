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
  o=user();o.set_extra_http_headers({'x-owner':'1'});o.goto(U+'/setup');o.screenshot(path='/tmp/s1.png')
  for k in W:o.fill('#'+k,W[k])
  o.click('button');o.wait_for_selector('#cog');print('owner set up, now',o.evaluate("document.documentElement.dataset.role"));o.close()
  a=user();a.goto(U+'/#album');a.fill('#p','wrong one');a.click('button');a.wait_for_timeout(500);print('wrong:',a.inner_text('#say'));a.screenshot(path='/tmp/s2.png');login(a,W['admin'])
  a.click('#nava');a.set_input_files('#file',PG);wf(a,"document.querySelectorAll('.crop').length>1",timeout=40000);n=a.locator('.crop').count();a.click('#save');has(a,n);a.wait_for_timeout(800);print('saved',n,'photos')
  k=sorted(D(a)["photos"])[1];a.evaluate("k=>location.hash='edit-'+k",k);wf(a,"document.querySelectorAll('#pic .face').length>2",timeout=30000)
  a.fill('#f_desc','Ann and friends');a.fill('#f_date','about 1938');a.locator('#pic .face').nth(0).click();a.fill('#askn','Ann Lee');a.keyboard.press('Enter');a.wait_for_timeout(1200)
  a.click('#sndrec');a.wait_for_timeout(3500);a.click('#recs');a.wait_for_selector('.snd audio',timeout=15000);a.wait_for_timeout(800)
  print('sound plays',a.evaluate("async()=>{const x=document.querySelector('.snd audio');x.muted=true;await x.play();await new Promise(r=>setTimeout(r,900));return x.currentTime>0.3}"))
  a.reload();a.wait_for_timeout(1500);print('still signed in, kept:',a.input_value('#f_desc'),a.input_value('#f_date'),a.locator('.snd audio').count())
  c=user();login(c,W['add']);c.evaluate("k=>location.hash='edit-'+k",k);c.wait_for_timeout(900);print('family:',c.evaluate("document.documentElement.dataset.role"),{i:c.locator(i).first.is_visible() for i in('#bin','.sdel','#nava','#navf','#recrop','#f_desc')});c.screenshot(path='/tmp/s3.png')
  c.fill('#f_place','Cornwall');c.keyboard.press('Tab');c.wait_for_timeout(900);a.mouse.move(5,5);a.mouse.wheel(0,10);a.wait_for_timeout(21000);print('admin sees it arrive:',a.input_value('#f_place'))
  c.click('#cog');print('family cog',{i:c.locator(i).first.is_visible() for i in('#dlb','#rsb','#autob','#account')});c.keyboard.press('Escape');c.click('#navq');print('family steps',c.inner_text('#gtoc h3 >> nth=0'),c.locator('.gstep').count())
  v=user(vp={'width':390,'height':780});v.goto(U+'/#edit-'+k);v.fill('#p',W['view']);v.click('button');v.wait_for_selector('#cog');v.wait_for_timeout(1000);print('viewer sent to',v.evaluate("location.hash"),{i:v.locator(i).first.is_visible() for i in('#navb','#navp','#navf','#nava','#navq')});v.screenshot(path='/tmp/s4.png')
  v.evaluate("k=>location.hash='photo-'+k",k);v.wait_for_timeout(900);print('viewer photo',v.is_visible('#vedit'),v.is_visible('#vpic img'));v.screenshot(path='/tmp/s5.png');v.evaluate("location.hash='people'");v.wait_for_timeout(300);print(v.evaluate("location.hash"));v.evaluate("k=>location.hash='photo-'+k",k);v.wait_for_timeout(500);v.click('#vcap a >> nth=0');v.wait_for_timeout(600);print('name tap ->',v.evaluate("location.hash"),v.input_value('#q'),v.locator('#albumb a').count())
  v.click('#navq');v.wait_for_timeout(300);print('viewer guide',v.inner_text('#gpos'));v.click('#gtoc summary');v.screenshot(path='/tmp/s6.png',full_page=True);[v.click('#gnext') for _ in range(4)];v.wait_for_timeout(200);print(v.inner_text('#gpos'),v.inner_text('#gnext'),v.evaluate("document.documentElement.scrollWidth"))
  src='/_blob/'+D(a)['photos'][k]['img'];x=user();r=x.goto(U+src);print('photo link, not signed in:',r.status,x.inner_text('body')[:40])
  a.click('#cog');a.wait_for_timeout(200)
  with a.expect_download(timeout=60000) as d:a.click('#dlb')
  d.value.save_as('/tmp/all.zip');before=json.dumps(D(a));print('download',d.value.suggested_filename);a.click('#autob button >> nth=0');a.wait_for_timeout(600);a.screenshot(path='/tmp/s7.png');a.keyboard.press('Escape')
  open('/tmp/before.json','w').write(before);a.click('#cog');a.click('#account button:has-text("Sign out")');a.wait_for_selector('#p');print('signed out');print('ERR',errs);b.close()
