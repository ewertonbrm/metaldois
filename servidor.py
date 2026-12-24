# Teste no computador:  python servidor.py   e abra http://localhost:8000
import http.server, os, functools
pasta = os.path.dirname(os.path.abspath(__file__))
h = http.server.SimpleHTTPRequestHandler
h.extensions_map = {**h.extensions_map, '.js': 'text/javascript', '.webmanifest': 'application/manifest+json'}
http.server.ThreadingHTTPServer(('127.0.0.1', 8000), functools.partial(h, directory=pasta)).serve_forever()
