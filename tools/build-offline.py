#!/usr/bin/env python3
"""암호와 수 사이트 전체 오프라인판 만들기

    python3 tools/build-offline.py            # 오늘 날짜 기준으로 만들기
    python3 tools/build-offline.py 2026-12-10 # 기준 날짜를 직접 정하기

결과: learning-fair/ciphers-and-numbers-offline.html (파일 하나)
- 메인 화면(입구 암호 문제는 뺌)과 site-config.js의 TOOLS에 있는 모든 페이지를 파일 하나에 넣는다.
- 썸네일, QR 프로그램(tools/vendor/qrcode.min.js), IBM Plex Mono 글꼴(tools/vendor/*.woff2)도 넣는다.
- 유튜브 영상 자리에는 "인터넷이 연결되면 볼 수 있어요" 안내를 띄운다.
- QR코드는 온라인 사이트 주소로 연결된다(외부 손님은 자기 휴대폰 데이터로 접속).
- 제출은 인터넷이 없으면 전송되지 않는다.
사이트를 고친 뒤 오프라인판에도 반영하려면 이 스크립트를 다시 실행하고 결과 파일을 main에 올린다.
파이썬 기본 기능만 쓴다(추가 설치 없음).
"""
import base64, datetime, json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VENDOR = os.path.join(ROOT, "tools", "vendor")
OUT = os.path.join(ROOT, "learning-fair", "ciphers-and-numbers-offline.html")
SITE = "https://ciphers-and-numbers.github.io/"


def read(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as f:
        return f.read()


def b64(data):
    return base64.b64encode(data).decode()


def js_safe(code):
    """<script> 안에 그대로 넣을 때 태그가 끝나 버리지 않게 한다."""
    return code.replace("</script", "<\\/script")


def sub_once(pattern, repl, text, what, flags=0):
    new, n = re.subn(pattern, repl, text, count=1, flags=flags)
    if n != 1:
        sys.exit(f"바꿀 곳을 찾지 못함: {what}")
    return new


def replace_once(old, new, text, what):
    if text.count(old) != 1:
        sys.exit(f"바꿀 곳을 찾지 못함: {what} ({text.count(old)}곳)")
    return text.replace(old, new)


# ---------- 각 페이지 ----------
PAGE_HEAD = """<script>/* 오프라인판: 파일 안에서 열릴 때 생기는 문제를 막는다 */
(function(){
  for (const k of ["replaceState","pushState"]) { const o = history[k].bind(history); history[k] = function(){ try { return o.apply(null, arguments); } catch (e) {} }; }
  document.addEventListener("click", function(e){
    const a = e.target.closest && e.target.closest("a[href]"); if (!a) return;
    const h = a.getAttribute("href");
    if (/^(https?:|mailto:|tel:|#|javascript:)/i.test(h)) return;
    e.preventDefault(); parent.postMessage({ cnOffline: "home" }, "*");
  }, true);
})();</script>
<style>.video.video-off{display:flex;align-items:center;justify-content:center;background:#f4f1e9;border:1.5px dashed #c9c4b8;border-radius:14px;min-height:180px;aspect-ratio:16/9}
.video-off-msg{font-weight:700;color:#6b6f74;text-align:center;padding:16px;line-height:1.6}</style>
"""
VIDEO_OFF = '<div class="video video-off"><div class="video-off-msg">🎬 인터넷이 연결되면 볼 수 있어요</div></div>'


def build_page(folder):
    html = read(f"{folder}/index.html")
    # 공통 파일을 안에 넣기
    def inline_js(m):
        return "<script>\n" + js_safe(read(m.group(1))) + "\n</script>"
    html = re.sub(r'<script src="\.\./(site-config\.js|common/[\w.-]+\.js)(?:\?[^"]*)?"></script>', inline_js, html)
    html = re.sub(r'<link[^>]*href="\.\./(common/[\w.-]+\.css)(?:\?[^"]*)?"[^>]*>',
                  lambda m: "<style>\n" + read(m.group(1)) + "\n</style>", html)
    # 유튜브 영상 자리
    html, nvid = re.subn(r'<div class="video"><iframe data-src="[^"]*"[^>]*></iframe></div>', VIDEO_OFF, html)
    html = sub_once(r"<head>", "<head>\n" + PAGE_HEAD, html, f"{folder} <head>")
    left = re.findall(r'(?:src|href)="\.\./(?!#)[^"]*"', html)
    left = [x for x in left if not x.startswith('href="../#')]
    if left:
        sys.exit(f"{folder}: 안에 넣지 못한 파일이 있음 {left[:3]}")
    if "youtube-nocookie.com/embed" in html.replace("youtube-nocookie.com/embed/ID", ""):
        sys.exit(f"{folder}: 바꾸지 못한 영상이 있음")
    return html, nvid


cfg = read("site-config.js")
folders = []
for f in re.findall(r'url:\s*"\./([a-z0-9-]+)/"', cfg):
    if f not in folders and os.path.isfile(os.path.join(ROOT, f, "index.html")):
        folders.append(f)
pages, videos = {}, 0
for f in folders:
    html, n = build_page(f)
    videos += n
    pages[f] = b64(html.encode("utf-8"))

# ---------- 썸네일 ----------
thumbs = {}
MIME = {"png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "webp": "image/webp"}
for f in folders:
    for ext in ["png", "jpg", "jpeg", "webp"]:
        p = os.path.join(ROOT, "thumbnails", f"{f}.{ext}")
        if os.path.isfile(p):
            with open(p, "rb") as fh:
                thumbs[f] = f"data:{MIME[ext]};base64," + b64(fh.read())
            break

# ---------- 메인 화면 ----------
main = read("index.html")
main = sub_once(r'\s*<!-- 입구의 암호 문제.*?</script>', "", main, "입구 암호 문제(head)", re.S)
main = sub_once(r'\s*<section class="gate".*?</section>', "", main, "입구 암호 문제(section)", re.S)
main = sub_once(r'\s*<script src="\./gate\.js[^"]*"></script>', "", main, "gate.js")
main = re.sub(r'\s*<link rel="preconnect"[^>]*>', "", main)
fonts = ""
for w in (400, 500, 600):
    with open(os.path.join(VENDOR, f"ibm-plex-mono-{w}.woff2"), "rb") as fh:
        fonts += (f"@font-face{{font-family:'IBM Plex Mono';font-style:normal;font-weight:{w};"
                  f"src:url(data:font/woff2;base64,{b64(fh.read())}) format('woff2')}}\n")
main = sub_once(r'<link href="https://fonts\.googleapis\.com/css2\?family=IBM\+Plex\+Mono[^"]*" rel="stylesheet">',
                "<style>\n" + fonts + "</style>", main, "구글 글꼴")
main = sub_once(r'<link rel="stylesheet" href="\./style\.css[^"]*">', lambda m: "<style>\n" + read("style.css") + "\n</style>", main, "style.css")
with open(os.path.join(VENDOR, "qrcode.min.js"), encoding="utf-8") as fh:
    qrjs = fh.read()
main = sub_once(r'<script src="https://cdnjs\.cloudflare\.com/ajax/libs/qrcodejs/1\.0\.0/qrcode\.min\.js"></script>',
                lambda m: "<script>\n" + js_safe(qrjs) + "\n</script>", main, "QR 프로그램")

script = read("script.js")
script = replace_once("img.src = `./thumbnails/${folder}.${extensions[index++]}`;",
                      "index = extensions.length; if (window.CN_THUMBS && window.CN_THUMBS[folder]) img.src = window.CN_THUMBS[folder]; else tryNext();",
                      script, "썸네일")
script = replace_once("new URL(tool.url, window.location.href).href", f'new URL(tool.url, "{SITE}").href', script, "카드 QR 주소")
script = replace_once('openQr(document.title, window.location.href.split("#")[0]);', f'openQr(document.title, "{SITE}");', script, "사이트 QR 주소")
THUMB_PLACEHOLDER = "<script>window.CN_THUMBS = __THUMBS__;</script>\n"
cfg_tag = re.search(r'<script src="\./site-config\.js[^"]*"></script>', main)
if not cfg_tag:
    sys.exit("site-config.js 줄을 찾지 못함")
main = main[:cfg_tag.start()] + THUMB_PLACEHOLDER + main[cfg_tag.start():]
for name, code in [("site-config.js", cfg), ("script.js", script), ("hero-reel.js", read("hero-reel.js"))]:
    main = sub_once(r'<script src="\./' + re.escape(name) + r'[^"]*"></script>',
                    lambda m, c=code: "<script>\n" + js_safe(c) + "\n</script>", main, name)
if re.search(r'(?:src|href)="\./(?!#)[^"]*\.(?:js|css)', main):
    sys.exit("메인 화면에 안에 넣지 못한 파일이 남음")

day = datetime.date.fromisoformat(sys.argv[1]) if len(sys.argv) > 1 else datetime.date.today()
stamp = f"{day.year}년 {day.month}월 {day.day}일 기준"

SHELL = """
<!-- ===== 오프라인판 전용 ===== -->
<style>
#cnOff{position:fixed;right:12px;bottom:12px;z-index:80;display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end;max-width:calc(100% - 24px)}
#cnOff .tag{font:600 12px 'IBM Plex Mono',monospace;background:#15171a;color:#d9f24f;border-radius:999px;padding:8px 12px}
.cn-btn{font:700 15px Pretendard,"Apple SD Gothic Neo","Noto Sans KR",sans-serif;border:0;border-radius:999px;padding:10px 16px;cursor:pointer;background:#fff;color:#15171a;box-shadow:0 4px 14px rgba(21,23,26,.18)}
.cn-btn.dark{background:#ff5a30;color:#fff}
#cnApp{position:fixed;inset:0;z-index:90;background:#fff;display:none}
#cnApp.on{display:block}
#cnApp .bar{position:absolute;left:0;right:0;top:0;height:56px;display:flex;align-items:center;gap:8px;padding:0 10px;background:#15171a;box-sizing:border-box}
#cnApp .bar .ttl{flex:1;min-width:0;color:#fff;font:700 15px Pretendard,"Noto Sans KR",sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#cnApp .bar .note{color:#9aa1a7;font-size:12px;white-space:nowrap}
#cnApp iframe{position:absolute;left:0;right:0;bottom:0;top:56px;width:100%;height:calc(100% - 56px);border:0;background:#fff}
@media (max-width:620px){#cnApp .bar .note{display:none} .cn-btn{font-size:13px;padding:9px 12px}}
</style>
<div id="cnOff"><span class="tag">오프라인판 · __STAMP__</span><button class="cn-btn" type="button" data-cn="qr">사이트 QR</button><button class="cn-btn" type="button" data-cn="reset">처음부터 (답 지우기)</button></div>
<div id="cnApp" role="dialog" aria-label="자료 보기"><div class="bar"><button class="cn-btn dark" type="button" data-cn="home">← 홈으로</button><span class="ttl" id="cnTitle"></span><span class="note">제출은 인터넷이 될 때만 전송돼요</span><button class="cn-btn" type="button" data-cn="qr">사이트 QR</button><button class="cn-btn" type="button" data-cn="reset">처음부터</button></div><iframe id="cnFrame" title="자료"></iframe></div>
<script>
(function(){
  const PAGES = __PAGES__;
  const app = document.getElementById("cnApp"), frame = document.getElementById("cnFrame");
  let current = null;
  function utf8(s){ const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new TextDecoder().decode(u); }
  function title(folder){ const t = (typeof TOOLS !== "undefined" ? TOOLS : []).find(x => x.url === "./" + folder + "/"); return t ? t.title : folder; }
  function open(folder){ current = folder; frame.srcdoc = utf8(PAGES[folder]); document.getElementById("cnTitle").textContent = title(folder); app.classList.add("on"); }
  function home(){ app.classList.remove("on"); frame.srcdoc = ""; current = null; }
  document.addEventListener("click", function(e){
    const b = e.target.closest && e.target.closest("[data-cn]");
    if (b) {
      const k = b.getAttribute("data-cn");
      if (k === "home") home();
      if (k === "qr") document.getElementById("siteQrBtn").click();
      if (k === "reset" && confirm("지금까지 쓴 답을 모두 지우고 처음부터 할까요?")) {
        try { localStorage.clear(); sessionStorage.clear(); } catch (err) {}
        if (current) open(current);
      }
      return;
    }
    const a = e.target.closest && e.target.closest("a[href]"); if (!a) return;
    const m = (a.getAttribute("href") || "").match(/^\\.\\/([a-z0-9-]+)\\/?$/);
    if (m && PAGES[m[1]]) { e.preventDefault(); open(m[1]); }
  }, true);
  addEventListener("message", function(e){ if (e.data && e.data.cnOffline === "home") home(); });
})();
</script>
"""
shell = SHELL.replace("__STAMP__", stamp).replace("__PAGES__", json.dumps(pages))
main = replace_once("window.CN_THUMBS = __THUMBS__;", "window.CN_THUMBS = " + json.dumps(thumbs) + ";", main, "썸네일 목록")
main = replace_once("</body>", shell + "</body>", main, "</body>")
main = replace_once("<title>암호와 수</title>", "<title>암호와 수 (오프라인판)</title>", main, "제목")
with open(OUT, "w", encoding="utf-8") as fh:
    fh.write(main)
print(f"만듦: {os.path.relpath(OUT, ROOT)} ({os.path.getsize(OUT)//1024} KB) · 페이지 {len(pages)}개 · 썸네일 {len(thumbs)}개 · 영상 자리 {videos}곳 · {stamp}")
