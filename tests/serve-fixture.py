# Test-only HTTP server: deterministic calibration tones, never real songs or AI inference.
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
class Handler(SimpleHTTPRequestHandler):
 def do_GET(self):
  if self.path.split('?')[0]=='/stems-worker.mjs':
   js=b"""self.onmessage=e=>{const {left,right,trimStart,trimLength}=e.data;const stems=Array.from({length:6},(_,k)=>[left.slice(trimStart,trimStart+trimLength).map((v,i)=>k===4?.12*Math.sin(2*Math.PI*440*i/44100):k===1?.12*Math.sin(2*Math.PI*1320*i/44100):0),right.slice(trimStart,trimStart+trimLength).map((v,i)=>k===4?.12*Math.sin(2*Math.PI*550*i/44100):k===1?.12*Math.sin(2*Math.PI*1650*i/44100):0)]);postMessage({type:'complete',stems},stems.flat().map(x=>x.buffer));}"""
   self.send_response(200);self.send_header('Content-Type','text/javascript');self.send_header('Content-Length',str(len(js)));self.end_headers();self.wfile.write(js);return
  return super().do_GET()
ThreadingHTTPServer(('127.0.0.1',8328),Handler).serve_forever()
