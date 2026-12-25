# Starts Claude Code in a terminal with an empty home, accepts the default theme with one Enter, chooses nothing at a sign-in screen, and waits for its session file.
import fcntl, glob, json, os, pty, re, select, signal, struct, sys, termios, time
binary, home, work, out = sys.argv[1:]
env = {'HOME': home, 'PATH': '/usr/bin:/bin:/usr/sbin:/sbin', 'TERM': 'xterm-256color', 'LANG': 'en_US.UTF-8',
       'DISABLE_AUTOUPDATER': '1', 'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC': '1'}
pid, fd = pty.fork()
if pid == 0:
    os.chdir(work)
    os.execve(binary, [binary], env)
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 40, 120, 0, 0))
screen, found, ended, entered = b'', None, False, False
plain = lambda b: re.sub(rb'[^a-z]', b'', re.sub(rb'\x1b\[[0-9;?]*[a-zA-Z]', b'', b).lower())
start = time.time()
end = start + 50
while time.time() < end and found is None and not ended:
    if select.select([fd], [], [], 0.5)[0]:
        try:
            chunk = os.read(fd, 65536)
        except OSError:
            chunk = b''
        ended = not chunk
        screen += chunk
    if not entered and time.time() > start + 10 and b'textstyle' in plain(screen):
        os.write(fd, b'\r')
        entered, before = True, len(screen)
    for p in glob.glob(home + '/.claude/sessions/*.json'):
        try:
            with open(p) as f:
                doc = json.load(f)
        except ValueError:
            continue
        found = {'pidDomain': doc.get('pidDomain'), 'named': os.path.basename(p) == '%d.json' % pid}
if not ended:
    os.kill(pid, signal.SIGTERM)
text = plain(screen[before:] if entered else screen)
print('theme accepted:', entered)
print('session file:', 'written' if found else 'none', '| program ended by itself:', ended, '| screen bytes:', len(screen))
print('screen shows:', [w for w in ('textstyle', 'theme', 'login', 'loginmethod', 'trust', 'error') if w.encode() in text])
print('sessions folder made:', os.path.isdir(home + '/.claude/sessions'), '| entries in it:', len(glob.glob(home + '/.claude/sessions/*') + glob.glob(home + '/.claude/sessions/.*')))
if not found:
    sys.exit(1)
with open(out, 'w') as f:
    json.dump(found, f)
