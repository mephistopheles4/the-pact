# two.py <pipe|sock> <seconds> <hook command>: the same call from a program that is not node.
import json, socket, subprocess, sys, time
variant, secs, command = sys.argv[1], float(sys.argv[2]), sys.argv[3]
data = json.dumps({"x": "x" * 1024 * 1024}).encode()
runs = stuck = other = 0
end = time.time() + secs
while time.time() < end:
    runs += 1
    try:
        if variant == "pipe":
            r = subprocess.run(["/bin/sh", "-c", command], input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=15)
            if b'"deny"' not in r.stdout: other += 1
        else:
            a, b = socket.socketpair()
            p = subprocess.Popen(["/bin/sh", "-c", command], stdin=b, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            b.close(); a.sendall(data); a.shutdown(socket.SHUT_WR)
            try: p.wait(15)
            finally: p.kill(); a.close()
    except subprocess.TimeoutExpired:
        stuck += 1; print("STUCK", variant, flush=True)
    except OSError as e:
        other += 1; print("OTHER", variant, e, flush=True)
print("TALLY " + json.dumps({"py-" + variant: {"runs": runs, "stuck": stuck, "other": other}}))
