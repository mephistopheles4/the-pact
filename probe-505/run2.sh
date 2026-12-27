# usage: run2.sh <seconds> <variant>...
secs=$1; shift; pids=
hook=$(node probe-505/two.mts print 0)
for v in "$@"; do
  case $v in py-*) python3 probe-505/two.py "${v#py-}" "$secs" "$hook" & ;; *) node probe-505/two.mts "$v" "$secs" & ;; esac
  pids="$pids $!"
done
seen=" "; shown=0; end=$(( $(date +%s) + secs + 20 ))
while [ "$(date +%s)" -lt "$end" ]; do
  for p in $(ps -axo pid=,etime=,command= | grep '/bin/sh -c' | grep antigravity.mjs | grep -v grep | awk '{n=split($2,a,":"); if (a[n]+60*a[n-1]>=6) print $1}'); do
    case "$seen" in *" $p "*) continue;; esac
    seen="$seen$p "; shown=$((shown+1)); [ $shown -gt 6 ] && continue
    par=$(ps -o ppid= -p "$p" | tr -d ' ')
    echo "=== old hook $p, sender $par: $(ps -o command= -p "$par" | cut -c1-90)"
    for q in $(pgrep -P "$p"); do ps -o pid,stat,command -p "$q" | tail -1; lsof -nP -p "$q" -a -d 0,1; done
    echo "--- sender"; lsof -nP -p "$par" -a -d 0-40 | grep -iE "unix|pipe"
    sudo -n sample "$par" 1 -mayDie 2>/dev/null | grep -E "Thread_|kevent|poll|shutdown|write|select|read|Sync" | head -25
  done
  sleep 1
done
wait $pids
