#!/usr/bin/env python3
"""CoTrader — local no-cache server + admin panel API (English console output)."""
import errno
import gzip
import http.server
import json
import os
import re
import shutil
import socketserver
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request
import webbrowser

DEFAULT_PORT = 8619


def resolve_port():
    """پورت سرور از متغیر محیطی PORT — فقط اگر پورتی معتبر و غیرصفر باشد.
    دلیل: در بعضی محیط‌ها PORT=0 ست است؛ سوکت با پورت 0 روی یک پورت *تصادفیِ*
    سیستم bind می‌شود و آدرس همیشگی 8619 از دست می‌رود. مقدار نامعتبر هم نباید
    اپ را با Traceback از کار بیندازد."""
    raw = (os.environ.get('PORT') or '').strip()
    try:
        port = int(raw)
    except (TypeError, ValueError):
        return DEFAULT_PORT
    return port if 1 <= port <= 65535 else DEFAULT_PORT


PORT = resolve_port()
ROOT = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(ROOT, 'data')
TOOLS = os.path.join(ROOT, 'tools')
ADMIN_FILE = os.path.join(ROOT, 'admin.html')
BACKUPS_DIR = os.path.join(DATA, 'backups')
STATS_FILE = os.path.join(DATA, 'admin-stats.json')
CONFIG_FILE = os.path.join(DATA, 'config.json')
UPD_DIR = os.path.join(DATA, '_updates')
os.makedirs(UPD_DIR, exist_ok=True)

SYMBOL_RE = re.compile(r'^[A-Z0-9=.\-^]{1,16}$')
JOBS = {}      # symbol -> {'proc':..., 'log': [...], 'state': 'running'|'done'|'error'}
LOCKS = threading.Lock()


def load_manifest():
    p = os.path.join(DATA, 'manifest.json')
    try:
        with open(p, encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        pass
    # بازکردن gz به عنوان fallback
    try:
        with gzip.open(os.path.join(DATA, 'manifest.json.gz'), 'rt', encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return None


def read_stats():
    try:
        with open(STATS_FILE, encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return {'postedAt': None, 'counters': {}}


def write_stats(obj):
    try:
        with open(STATS_FILE, 'w', encoding='utf-8') as f:
            json.dump(obj, f, ensure_ascii=False, indent=1)
    except Exception:
        pass


def read_config():
    """data/config.json — تنظیمات مشترک سرور/دانلودر (فعلاً فقط پروکسی)."""
    try:
        with open(CONFIG_FILE, encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return {}


def write_config(cfg):
    try:
        with open(CONFIG_FILE, 'w', encoding='utf-8') as f:
            json.dump(cfg, f, ensure_ascii=False, indent=1)
        return True
    except Exception:
        return False


def configured_proxy():
    """آدرس پروکسی ثبت‌شده در تنظیمات (یا متغیر محیطی) — ممکن است خالی باشد."""
    cfg = read_config()
    addr = str(cfg.get('proxy') or '').strip()
    if not addr:
        addr = (os.environ.get('COTRADER_PROXY') or '').strip()
    return addr or None


def proxy_ok():
    """پروکسی ثبت‌شده در دسترس است؟ (بدون پروکسیِ ثبت‌شده = بی‌ربط)"""
    addr = configured_proxy()
    if not addr:
        return False
    try:
        conn = urllib.request.urlopen(addr, timeout=2)
        conn.close()
        return True
    except Exception:
        return False


def binance_direct_ok():
    """آیا بایننس بدون پروکسی در دسترس است؟ (برای نمایش وضعیت منبع دانلود)"""
    try:
        conn = urllib.request.urlopen('https://api.binance.com/api/v3/ping', timeout=3)
        conn.close()
        return True
    except Exception:
        return False


def disk_free_mb():
    try:
        return shutil.disk_usage(DATA).free // (1024 * 1024)
    except Exception:
        return -1


class Handler(http.server.SimpleHTTPRequestHandler):

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, must-revalidate')
        self.send_header('Pragma', 'no-cache')
        super().end_headers()

    def log_message(self, fmt, *args):
        sys.stdout.write('  ' + (fmt % args) + '\n')

    # ---------- helpers ----------
    def send_json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def read_body(self):
        n = int(self.headers.get('Content-Length') or 0)
        if n <= 0 or n > 30 * 1024 * 1024:
            return None
        return self.rfile.read(n)

    # ---------- routing ----------
    def do_GET(self):
        path = self.path.split('?')[0]
        if path == '/admin':
            try:
                with open(ADMIN_FILE, encoding='utf-8') as f:
                    body = f.read().encode('utf-8')
                self.send_response(200)
                self.send_header('Content-Type', 'text/html; charset=utf-8')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            except FileNotFoundError:
                self.send_json({'error': 'admin.html not found'}, 404)
                return
        if path == '/api/manifest':
            man = load_manifest()
            self.send_json({'ok': man is not None, 'manifest': man})
            return
        if path == '/api/health':
            man = load_manifest()
            gz_ok = True
            p = os.path.join(DATA, 'manifest.json.gz')
            if os.path.exists(p):
                try:
                    with gzip.open(p, 'rt', encoding='utf-8') as f:
                        json.load(f)
                except Exception:
                    gz_ok = False
            self.send_json({'ok': True, 'diskFreeMB': disk_free_mb(), 'manifestOk': man is not None,
                            'manifestGzOk': gz_ok, 'proxy': proxy_ok(),
                            'proxyAddr': configured_proxy(),
                            'direct': binance_direct_ok(),
                            'updatedAt': man.get('generated') if man else None})
            return
        if path == '/api/config':
            cfg = read_config()
            self.send_json({'ok': True, 'proxy': cfg.get('proxy') or '',
                            'proxyAlive': proxy_ok(), 'direct': binance_direct_ok()})
            return
        if path == '/api/stats':
            self.send_json(read_stats())
            return
        if path == '/api/backups':
            try:
                files = sorted(os.listdir(BACKUPS_DIR))
            except OSError:
                files = []
            out = []
            for name in files:
                if not name.endswith('.json'):
                    continue
                fp = os.path.join(BACKUPS_DIR, name)
                out.append({'name': name, 'size': os.path.getsize(fp),
                            'ts': os.path.getmtime(fp) * 1000})
            out.sort(key=lambda x: -x['ts'])
            self.send_json({'backups': out[:50]})
            return
        m = re.match(r'^/api/backups/([^/]+)$', path)
        if m:
            name = os.path.basename(m.group(1))
            fp = os.path.join(BACKUPS_DIR, name)
            if not os.path.exists(fp):
                self.send_json({'error': 'not found'}, 404)
                return
            with open(fp, 'rb') as f:
                body = f.read()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Content-Disposition', f'attachment; filename="{name}"')
            self.end_headers()
            self.wfile.write(body)
            return
        m = re.match(r'^/api/update-status/(.+)$', path)
        if m:
            sym = urllib.parse.unquote(m.group(1))   # نمادهایی مثل BZ=F / ^GSPC درصدکدگذاری می‌شوند
            job = JOBS.get(sym)
            if not job:
                self.send_json({'state': 'idle'})
                return
            self.send_json({'state': job['state'], 'log': job['log'][-20:], 'code': job.get('code')})
            return
        m = re.match(r'^/api/raw/([a-z0-9][a-z0-9._-]{0,63})$', path)
        if m:
            # بایت‌های gz را زیر URL بدون پسوند و content-type معمولی می‌دهیم:
            # مدیریت دانلود (IDM) درخواست‌های *.gz مرورگر را می‌رباید و بدنه خالی برمی‌گرداند؛
            # مرورگر خودش با DecompressionStream باز می‌کند، پس اینجا چیزی لو نمی‌دهیم
            fname = m.group(1) + '.json.gz'
            fp = os.path.join(DATA, fname)
            if not os.path.isfile(fp):
                self.send_json({'error': 'not found'}, 404)
                return
            with open(fp, 'rb') as f:
                body = f.read()
            self.send_response(200)
            self.send_header('Content-Type', 'application/octet-stream')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        # بقیه: فایل استاتیک
        super().do_GET()

    def do_POST(self):
        path = self.path.split('?')[0]
        if path == '/api/config':
            try:
                body = json.loads(self.read_body() or b'{}')
            except Exception:
                body = {}
            addr = str(body.get('proxy') or '').strip()
            if addr and not re.match(r'^https?://[\w.\-:]+$', addr):
                self.send_json({'ok': False, 'error': 'bad proxy url (http://host:port)'}, 400)
                return
            cfg = read_config()
            if addr:
                cfg['proxy'] = addr
            else:
                cfg.pop('proxy', None)
            if write_config(cfg):
                self.send_json({'ok': True, 'proxy': addr, 'saved': True})
            else:
                self.send_json({'ok': False, 'error': 'cannot write config.json'}, 500)
            return
        if path == '/api/stats':
            try:
                body = json.loads(self.read_body() or b'{}')
            except Exception:
                body = {}
            counters = body.get('counters')
            if not isinstance(counters, dict):
                self.send_json({'ok': False, 'error': 'bad counters'}, 400)
                return
            stats = read_stats()
            stats['postedAt'] = time.time() * 1000
            stats['counters'] = counters
            write_stats(stats)
            self.send_json({'ok': True})
            return
        if path == '/api/backups':
            body = self.read_body()
            if not body:
                self.send_json({'ok': False, 'error': 'no body'}, 400)
                return
            try:
                json.loads(body.decode('utf-8'))
            except Exception:
                self.send_json({'ok': False, 'error': 'invalid json'}, 400)
                return
            os.makedirs(BACKUPS_DIR, exist_ok=True)
            name = 'backup-%s.json' % time.strftime('%Y%m%d-%H%M%S')
            with open(os.path.join(BACKUPS_DIR, name), 'wb') as f:
                f.write(body)
            self.send_json({'ok': True, 'name': name})
            return
        if path == '/api/backups/restore':
            body = json.loads(self.read_body() or b'{}')
            name = os.path.basename(body.get('name') or '')
            fp = os.path.join(BACKUPS_DIR, name)
            if not name.endswith('.json') or not os.path.exists(fp):
                self.send_json({'ok': False, 'error': 'not found'}, 404)
                return
            with open(fp, 'rb') as f:
                data = f.read()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        m = re.match(r'^/api/backups/delete$', path)
        if m:
            body = json.loads(self.read_body() or b'{}')
            if body.get('confirm') != 'yes':   # توکن تأییدِ رفت‌وبرگشتی
                self.send_json({'ok': False, 'error': 'confirm token required'}, 400)
                return
            name = os.path.basename(body.get('name') or '')
            fp = os.path.join(BACKUPS_DIR, name)
            if name.endswith('.json') and os.path.exists(fp):
                os.remove(fp)
                self.send_json({'ok': True})
                return
            self.send_json({'ok': False, 'error': 'not found'}, 404)
            return
        m = re.match(r'^/api/update/(.+)$', path)
        if m:
            sym = urllib.parse.unquote(m.group(1))   # نمادهایی مثل GC=F درصدکدگذاری می‌شوند
            if not SYMBOL_RE.match(sym) or not load_manifest():
                self.send_json({'ok': False, 'error': 'bad symbol'}, 400)
                return
            man = load_manifest()
            short = next((s['short'] for s in man.get('symbols', []) if s['sym'] == sym or s['short'] == sym), None)
            if not short:
                self.send_json({'ok': False, 'error': 'symbol not in manifest'}, 404)
                return
            with LOCKS:
                if JOBS.get(short, {}).get('state') == 'running':
                    self.send_json({'ok': False, 'error': 'already running'}, 409)
                    return
                log_path = os.path.join(UPD_DIR, f'{short}.log')
                try:
                    proc = subprocess.Popen(
                        [sys.executable, os.path.join(TOOLS, 'download_data.py'), '--only', short],
                        stdout=open(log_path, 'a', encoding='utf-8'),
                        stderr=subprocess.STDOUT, cwd=ROOT)
                    JOBS[short] = {'proc': proc, 'state': 'running', 'log': [], 'code': None}
                except Exception as e:
                    self.send_json({'ok': False, 'error': str(e)}, 500)
                    return
            def wait_job(short=short, proc=proc):
                code = proc.wait()
                with LOCKS:
                    JOBS[short]['state'] = 'done' if code == 0 else 'error'
                    JOBS[short]['code'] = code
                    try:
                        with open(os.path.join(UPD_DIR, f'{short}.log'), encoding='utf-8') as f:
                            JOBS[short]['log'] = f.read().splitlines()[-200:]
                    except Exception:
                        pass
            threading.Thread(target=wait_job, daemon=True).start()
            self.send_json({'ok': True, 'started': short})
            return
        m = re.match(r'^/api/symbols/add$', path)
        if m:
            try:
                body = json.loads(self.read_body() or b'{}')
            except Exception:
                body = {}
            sym = str(body.get('sym') or '').strip().upper()
            src = body.get('source') or ('binance' if '=' not in sym and '^' not in sym else 'yahoo')
            if not SYMBOL_RE.match(sym):
                self.send_json({'ok': False, 'error': 'نماد نامعتبر است'}, 400)
                return
            log_path = os.path.join(UPD_DIR, f'_add_{sym}.log')
            try:
                proc = subprocess.Popen(
                    [sys.executable, os.path.join(TOOLS, 'download_data.py'), '--add', sym, '--source', src],
                    stdout=open(log_path, 'a', encoding='utf-8'),
                    stderr=subprocess.STDOUT, cwd=ROOT)
                JOBS['_' + sym] = {'proc': proc, 'state': 'running', 'log': [], 'code': None}
            except Exception as e:
                self.send_json({'ok': False, 'error': str(e)}, 500)
                return
            def wait_add(sym=sym, proc=proc):
                code = proc.wait()
                with LOCKS:
                    JOBS['_' + sym]['state'] = 'done' if code == 0 else 'error'
                    JOBS['_' + sym]['code'] = code
                    try:
                        with open(os.path.join(UPD_DIR, f'_add_{sym}.log'), encoding='utf-8') as f:
                            JOBS['_' + sym]['log'] = f.read().splitlines()[-200:]
                    except Exception:
                        pass
            threading.Thread(target=wait_add, daemon=True).start()
            self.send_json({'ok': True, 'job': '_' + sym})
            return
        m = re.match(r'^/api/manifest/rebuild$', path)
        if m:
            with LOCKS:
                if JOBS.get('_rebuild', {}).get('state') == 'running':
                    self.send_json({'ok': False, 'error': 'already running'}, 409)
                    return
                log_path = os.path.join(UPD_DIR, '_rebuild.log')
                try:
                    proc = subprocess.Popen(
                        [sys.executable, os.path.join(TOOLS, 'download_data.py'), '--rebuild-manifest'],
                        stdout=open(log_path, 'a', encoding='utf-8'),
                        stderr=subprocess.STDOUT, cwd=ROOT)
                    JOBS['_rebuild'] = {'proc': proc, 'state': 'running', 'log': [], 'code': None}
                except Exception as e:
                    self.send_json({'ok': False, 'error': str(e)}, 500)
                    return
            def wait_rebuild(proc=proc):
                code = proc.wait()
                with LOCKS:
                    JOBS['_rebuild']['state'] = 'done' if code == 0 else 'error'
                    JOBS['_rebuild']['code'] = code
                    try:
                        with open(os.path.join(UPD_DIR, '_rebuild.log'), encoding='utf-8') as f:
                            JOBS['_rebuild']['log'] = f.read().splitlines()[-200:]
                    except Exception:
                        pass
            threading.Thread(target=wait_rebuild, daemon=True).start()
            self.send_json({'ok': True, 'job': '_rebuild'})
            return
        m = re.match(r'^/api/reset-skills$', path)
        if m:
            try:
                body = json.loads(self.read_body() or b'{}')
            except Exception:
                body = {}
            if body.get('confirm') != 'yes':
                self.send_json({'ok': False, 'error': 'confirm token required'}, 400)
                return
            # کلید مهارت‌ها از فایل پشتیبان اخیر حذف می‌شود (ساختارِ localStorage از مرورگر مدیریت می‌شود)
            self.send_json({'ok': True, 'note': 'این عملیات از پنل، فایل پشتیبان می‌سازد؛ پاک‌کردن واقعی در مرورگر انجام می‌شود'})
            return
        self.send_json({'error': 'unknown endpoint'}, 404)


class ThreadingServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def main():
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8', errors='replace')

    try:
        httpd = ThreadingServer(('127.0.0.1', PORT), Handler)
    except OSError as e:
        busy = getattr(e, 'errno', None) == errno.EADDRINUSE or getattr(e, 'winerror', None) == 10048
        if busy:
            print('ERROR: port %d is already in use.' % PORT)
            print('A previous CoTrader server is probably still running.')
            print('Opening the app in your browser now...')
            webbrowser.open('http://localhost:%d' % PORT)
            sys.exit(0)
        print('ERROR: cannot bind port %d — %s' % (PORT, e))
        print('Set another port, e.g.  PORT=8700 python serve.py')
        sys.exit(1)

    url = 'http://localhost:%d' % PORT
    print('=' * 46)
    print('  CoTrader — Bar Replay Simulator')
    print('=' * 46)
    print('  Server running at: %s' % url)
    print('  Admin panel:        %s/admin' % url)
    print('  Keep this window OPEN while using the app.')
    print('  Press Ctrl+C here to stop the server.')
    print('=' * 46)
    print('')
    print('  Opening your browser... (if it does not open,')
    print('  paste this address into your browser yourself: %s)' % url)
    print('')
    try:
        if '--no-browser' not in sys.argv:
            threading.Timer(0.8, lambda: webbrowser.open(url)).start()
        httpd.serve_forever()
    except KeyboardInterrupt:
        print('')
        print('  Server stopped. Goodbye!')
        httpd.server_close()
        sys.exit(0)


if __name__ == '__main__':
    main()
