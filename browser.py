"""Black box subpath tests. Use --live after deployment, with the same staged files."""
import argparse
import re
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import shutil
import subprocess
import threading
from urllib.parse import urljoin
from urllib.request import urlopen
from playwright.sync_api import sync_playwright
from release import ROOT, WEB


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


@contextmanager
def serve(path, live):
    if live:
        yield 'https://loaff123.github.io/bikewave/'
        return
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=path)) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            yield f'http://127.0.0.1:{server.server_port}/bikewave/'
        finally:
            server.shutdown()


def run(browser, base, width, height, folder, axe):
    page = browser.new_page(viewport=dict(width=width, height=height), has_touch=width<=390)
    page.set_default_timeout(8000)
    errors, hits, scans = [], set(), []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type in ('warning','error') else None)
    page.on('requestfailed', lambda r: errors.append((r.url,r.failure)))
    page.on('response',lambda r:hits.add(r.url) if r.ok or r.status==304 else errors.append(r.status))
    loc=page.locator

    def layout():
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')

    def audit(stage):
        if not axe:
            return
        if not page.evaluate("typeof axe === 'object'"):
            page.add_script_tag(path=axe)
        result=page.evaluate("""async () => {
          const a=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})
          return {pass:a.passes.length, review:a.incomplete.flatMap(v=>v.nodes.map(n=>[v.id,n.target[0],n.failureSummary])),
            violations:a.violations.map(v=>[v.id,v.nodes.slice(0,2).map(n=>[n.target,n.failureSummary])])}
        }""")
        review=result.pop('review')
        for rule,target,reason in review:
            assert rule=='color-contrast',(stage,target,reason)
            if loc(target).first.evaluate('e=>e.tagName==="text"'):
                # SVG text is isolated in the white top and left gutters.
                assert loc(target).evaluate_all("""nodes=>nodes.length>0 && nodes.every(e=>{
                  const box=e.getBBox()
                  return getComputedStyle(e).fill==='rgb(38, 62, 55)' &&
                    getComputedStyle(e.closest('.plot')).backgroundColor==='rgb(255, 255, 255)' &&
                    (box.y+box.height<26 || box.x+box.width<=Number(e.closest('svg').querySelector('line').getAttribute('x1')))
                })"""),target
                continue
            assert loc(target).first.evaluate("e=>['TD','TH'].includes(e.tagName)") or target in ['#sample' ,'#raw','#editTitle','#error','#use','#cancel','#schema','#speed','#shifts','#budget','label[for="raw"]'],(stage,target,reason)
            # Test text contrast against the opaque background directly.
            assert loc(target).evaluate("""e=>{
              const luminance=s=>{
                const v=s.match(/[0-9]+/g).map(Number).map(n=>n/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
                return .2126*v[0]+.7152*v[1]+.0722*v[2]
              }
              e.scrollIntoView({block:'center',inline:'center'})
              const r=e.getBoundingClientRect(),style=getComputedStyle(e)
              const bg=style.backgroundColor==='rgba(0, 0, 0, 0)'?getComputedStyle(e.parentElement).backgroundColor:style.backgroundColor
              const a=luminance(style.color), b=luminance(bg)
              return bg.startsWith('rgb(') && (Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5 &&
                [.2,.5,.8].every(i=>[.3,.7].every(j=>document.elementFromPoint(r.left+i*r.width,r.top+j*r.height)===e))
            }"""),target
        result['contrastChecks']=len(review)
        assert not result['violations'],(width,stage,result)
        scans.append([stage,result])

    def save(sel):
        with page.expect_download() as info:
            loc(sel).click()
        return info.value.path().read_bytes()

    def shots(suffix):
        page.evaluate("window.scrollTo(0,0)")
        page.mouse.move(0,0)
        layout()
        page.screenshot(path=folder/f'{width}{suffix}.jpg',full_page=True,quality=82)

    page.goto(base,wait_until='networkidle')
    assert {base,*[base+f for f in WEB if f.endswith(('.mjs','.css'))]}<=hits,hits
    def stats():
        return loc('#stats b').all_text_contents()
    def run_cli(*opts):
        return subprocess.check_output(['node','cli.mjs','demo',*opts],cwd=ROOT)
    original = ['16 s','17 s','16 s']
    assert stats()==original and loc('html').get_attribute('lang')=='en'
    assert loc('#chart polygon').count()==8 and loc('#chart pattern').count()==10
    shots('')
    audit('default')
    assert save('#csv')==run_cli('--csv')
    assert save('#results')==run_cli()
    assert json.loads(save('#input'))==json.loads((ROOT/'example.json').read_text())
    loc('#shifts').fill('0,9,0,9,0')
    loc('#apply').click()
    assert 'budget' in loc('#notice').inner_text()
    loc('#shifts').fill('1,0,0,0,0')
    loc('#apply').click()
    assert 'cap' in loc('#notice').inner_text()
    loc('#shifts').fill('0,0,0,0,0')
    loc('#shifts').press('Enter')
    assert stats()[0]=='8 s' and 'Manual' in loc('#mode').inner_text()
    loc('#after').click()
    loc('#costlist').click()
    assert loc('#costs div').count()==20
    loc('#costlist').click()
    loc('#edit').click()
    loc('#speed').click()
    loc('#slow').fill('30')
    loc('#convert').click()
    assert loc('#error').inner_text()
    loc('#slow').fill('15')
    loc('#convert').click()
    assert json.loads(loc('#raw').input_value())['legs'][0]==[210,30,51,30,51]
    loc('#use').click()
    assert stats()[0]=='0 s'
    loc('#sample').select_option('0')
    loc('#before').press('Enter')
    assert stats()==['8 s','12 s','8 s']
    assert b'Mill,forward,80,0,10' in save('#csv')
    loc('#budget').press('End')
    assert stats()[0]=='20 s' and loc('#next').is_disabled()
    loc('#budget').press('Home')
    assert stats()[0]=='8 s'
    loc('#next').click()
    assert stats()[0]=='9 s'
    loc('#reset').click()
    assert stats()==original
    loc('#lang').press('Space')
    assert loc('html').get_attribute('lang')=='zh-CN'
    shots('-zh')
    loc('#sample').select_option('1')
    assert stats()[0]=='17 s' and '72' in loc('#stats').inner_text()
    loc('#sample').select_option('2')
    assert stats()[0]=='0 s' and '波动' in loc('#warning').inner_text()
    layout()
    audit('no_band')
    loc('#edit').click()
    current=json.loads(loc('#raw').input_value())
    for bad in ['{}','[','{"cycle":7,"cycle":8}',json.dumps(current).replace('60','60.000000000000001',1)]:
        loc('#raw').fill(bad)
        loc('#use').click()
        assert loc('#error').inner_text()
    audit('editor')
    loc('#raw').press('Escape')
    assert not loc('dialog').is_visible() and stats()[0]=='0 s'
    loc('#edit').click()
    custom=dict(cycle=6,budget=0,signals=[['LongNameNumber'+str(i),0,3,0,3,0] for i in range(24)],
                legs=[[5000,900,900,900,900] for _ in range(23)])
    loc('#raw').fill(json.dumps(custom))
    loc('#use').click()
    assert stats()[0]=='3 s' and loc('#sample').input_value()=='3'
    assert loc('tbody tr').count()==24
    layout()
    loc('#sample').select_option('0')
    loc('#sample').select_option('3')
    assert json.loads(save('#input'))==custom
    page.reload(wait_until='networkidle')
    assert stats()==original and loc('html').get_attribute('lang')=='en'
    assert not errors and all(s.startswith(base) for s in hits),(errors,hits)
    print(json.dumps(dict(width=width,height=height,scans=scans,errors=errors,
                          resources=sorted(s[len(base):] for s in hits))),flush=True)
    page.close()
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('output',type=Path)
    parser.add_argument('--live',action='store_true')
    parser.add_argument('--axe',type=Path)
    args=parser.parse_args()
    args.output.mkdir(exist_ok=True,parents=True)
    target=args.output/'stage'/'bikewave'
    target.mkdir(exist_ok=True,parents=True)
    for f in WEB:
        shutil.copyfile(ROOT/f,target/f)
    assert sorted(p.name for p in target.iterdir())==sorted(WEB)
    with serve(target.parent,args.live) as base,sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=shutil.which('chromium'))
        print('Chromium',b.version,'live' if args.live else 'staged')
        for f in WEB:
            if f=='.nojekyll':
                continue
            with urlopen(urljoin(base, '' if f=='index.html' else f),timeout=20) as r:
                assert r.status==200 and r.read()==(ROOT/f).read_bytes(),(f,r.status)
        for w,h in [(1366,900),(390,844),(320,740),(768,1024)]:
            run(b,base,w,h,args.output,args.axe)
        b.close()
