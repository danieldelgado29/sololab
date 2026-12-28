"""Local browser integration test server. Uses genuine downloaded model/runtime files.
No production source is altered; only model/runtime URL literals in the test response.
"""
import os
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
ROOT = Path(__file__).resolve().parents[1]
MODEL = Path(os.environ['SOLOLAB_TEST_MODEL']).resolve()
ORT = Path(os.environ['SOLOLAB_TEST_ORT']).resolve()
os.chdir(ROOT)
class Handler(SimpleHTTPRequestHandler):
    def translate_path(self,path):
        url=path.split('?',1)[0]
        if url=='/__model.onnx':return str(MODEL)
        if url.startswith('/__ort/'):return str(ORT / Path(url).name)
        return super().translate_path(path)
    def do_GET(self):
        if self.path.split('?',1)[0]=='/stems-worker.mjs':
            body=(ROOT/'stems-worker.mjs').read_text().replace(
                'https://huggingface.co/StemSplitio/htdemucs-6s-onnx/resolve/49df9b6989cf2150840ea65b0bef77a2e471b678/htdemucs_6s_fp16weights.onnx',
                'http://127.0.0.1:8328/__model.onnx').replace(
                'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/',
                'http://127.0.0.1:8328/__ort/').encode()
            self.send_response(200);self.send_header('Content-Type','text/javascript');self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body);return
        super().do_GET()
if __name__=='__main__':ThreadingHTTPServer(('127.0.0.1',8328),Handler).serve_forever()
