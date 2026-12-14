"""Build the local, attributed four-source evaluation gallery. No camera roll scanning."""
import json
from pathlib import Path
from html import escape
import shutil
from hashlib import sha256

ROOT = Path(__file__).resolve().parents[1] / '.cache'
dest = ROOT / 'gallery'
dest.mkdir(exist_ok=True)
samples = [
    ('双猫相拥', 'Two_cats_holding_each_other_and_hugging.webm', 'the Technophant', 'by-sa/4.0',
     '两只猫头靠头。画面末尾曝光突然变化，初测最后一帧全透明。复测去掉了这一帧。'),
    ('毯子上的打闹', 'Play_fight_between_cats.webmhd.webm', 'Erik Zachte', 'by-sa/3.0',
     '黑猫探身，浅色猫仰躺回应。两只都在选段中，浅色猫有时被标成狗。观察重叠时爪子和脸的边缘。'),
    ('小狗抢位置', 'Puppiesplaying-tokyoarea-jan7-2020.webm', 'Nesnad', 'by/4.0',
     '两只幼犬隔着窝边互动。浅色幼犬容易融入窝垫，透明版的目标编号也有跳变。互动小窗能保留第二只的反应。'),
    ('猫群里的单猫特写', 'Cat_and_kittens.webm', 'Catfan', 'by-sa/3.0',
     '系统选中了一只猫凑近镜头的画面。这段只算单宠神态样本。首轮曾把人和猫的重合区域擦空，复测检查脸部是否保留。')
]
rows = []
for number, (title, source, author, license_id, notes) in enumerate(samples,1):
    records = []
    folder = dest / str(number)
    folder.mkdir(exist_ok=True)
    for run in ['evaluation','corrected','framed']:
        path = ROOT / run / str(number)
        r = json.loads((path/'summary.json').read_text(encoding='utf-8'))
        assert not r['errors'] and r['actual']
        shutil.copyfile(path/'top.gif',folder/(run+'.gif'))
        shutil.copyfile(path/'summary.json',folder/(run+'.json'))
        records.append(r)
    base, fixed, scene = records
    first = base['choices'][0]
    assert all(a['hash']==base['hash'] and a['choices'][0]==first for a in records)
    clip = ROOT/'films'/base['input']
    assert sha256(clip.read_bytes()).hexdigest() == base['hash']
    shutil.copyfile(clip,folder/'video.mp4')
    shutil.copyfile(ROOT/'evaluation'/str(number)/'selection.jpg',folder/'selection.jpg')
    def label(meta):
        return escape(meta['result'].split(' · ')[0])+'　'+meta['actual']['begin']+'–'+meta['actual']['finish']+' s'
    license_name='CC '+license_id.replace('/',' ').upper()
    rows.append(f"""
    <section id="s{number}">
      <div class="heading"><h2><span>0{number}</span>　{title}</h2><strong>{escape(first['label'])}　{first['start']} – {first['end']} 秒</strong></div>
      <div class="grid">
        <figure><video src="{number}/video.mp4" data-a="{first['start']}" data-b="{first['end']}" muted controls playsinline autoplay></video>
          <figcaption>原视频 · 同一选段<small><button>播放全部 {base['duration']:.1f} 秒</button>　<a href="{number}/video.mp4">打开片源</a></small></figcaption></figure>
        <figure><a href="{number}/evaluation.gif"><img src="{number}/evaluation.gif" alt="首轮盲测"></a>
          <figcaption>透明贴纸 · 首轮<small>{label(base)}</small></figcaption></figure>
        <figure><a href="{number}/corrected.gif"><img src="{number}/corrected.gif" alt="修正蒙版"></a>
          <figcaption>透明贴纸 · 复测<small>{label(fixed)}</small></figcaption></figure>
        <figure><a href="{number}/framed.gif"><img src="{number}/framed.gif" alt="固定取景保留原景"></a>
          <figcaption>互动小窗 · 原景<small>{label(scene)}</small></figcaption></figure>
      </div>
      <p>{notes}</p>
      <small>峰值 {first['peak']} 秒　·　首轮耗时 {base['totalMs']/1000:.1f} 秒　·　<a href="{number}/selection.jpg">查看彩色蒙版与定位点</a>　·　<a href="{number}/evaluation.json">测试记录</a></small>
      <small>素材　<a href="https://commons.wikimedia.org/wiki/File:{source}">{source.replace('_',' ')}</a> · {author} · <a href="https://creativecommons.org/licenses/{license_id}/">{license_name}</a></small>
    </section>""")

page = """<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>帧爪 · 四组真实宠物视频选段实验</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#fbf6ee;color:#332d2c;font:15px/1.65 system-ui,"Microsoft YaHei",sans-serif}
main{width:min(1420px,94%);margin:36px auto}h1{font-size:clamp(28px,4vw,46px);letter-spacing:-1px;margin:0}h2{margin:0;font-size:21px}
a,button{font:inherit;color:#a34622;cursor:pointer;background:none;border:0;padding:0;text-decoration:underline;text-underline-offset:3px}
section{padding:22px;margin:23px 0;background:white;border-radius:24px;border:1px solid #eadfce;box-shadow:0 4px #eee4d7}
.heading{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:9px}span{color:#f65b2a}strong{font-size:14px;color:#1e6a53;background:#e9f7ed;border-radius:40px;padding:5px 13px}
.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin:17px 0}figure{margin:0}figcaption{font-weight:650;padding-top:6px}
img,video{display:block;width:100%;aspect-ratio:1;border-radius:12px;object-fit:contain;background:#25242a}
img{background:conic-gradient(#ede8df 25%,#fff 0 50%,#ede8df 0 75%,#fff 0) 0 0/22px 22px}
small{display:block;color:#766c67;font-size:13px;font-weight:400;overflow-wrap:anywhere}p{margin:10px 0}
@media(max-width:900px){.grid{grid-template-columns:1fr 1fr}section{padding:13px}.grid{gap:8px}}
</style><main><a href="http://127.0.0.1:8768/">FramePaw Web 5　打开工作室 ↗</a>
<h1>一次选段，三种输出</h1>
<p>四段真实视频，各取开头最多 20 秒。锁定规则后自动选第一名，复测沿用同一时段。点击 GIF 查看大图。</p>
<small>原视频默认循环播放选段，浏览器中的动图独立计时。素材经截取、缩放、静音和转码，GIF 另经裁剪、调色、抠图或加边。各组改编延续所列素材许可。</small>
""" + ''.join(rows) + """
</main><script>
for(const video of document.querySelectorAll('video')){
 const a=+video.dataset.a,b=+video.dataset.b,btn=video.parentElement.querySelector('button'),title=btn.textContent
 function reset(){video.currentTime=video.loop?0:a;video.play().catch(()=>{})}
 video.addEventListener('timeupdate',()=>{if(!video.loop&&video.currentTime>=b&&!video.seeking)video.currentTime=a})
 video.onended=reset
 btn.onclick=()=>{video.loop=!video.loop;btn.textContent=video.loop?'只播推荐段':title;reset()}
 if(video.readyState)reset();else video.onloadedmetadata=reset
}
</script></html>"""
(dest/'index.html').write_text(page,encoding='utf-8')
