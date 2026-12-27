# usage: run.sh <parallel loops> <seconds>
sw_vers; node --version; sysctl -n hw.ncpu
pids=
for i in $(seq "$1"); do node probe-505/loop.mts "$2" & pids="$pids $!"; done
seen=" "
end=$(( $(date +%s) + $2 + 30 ))
while [ "$(date +%s)" -lt "$end" ]; do
  # The hook's own processes older than 8 s: what each one waits on.
  ps -axo pid=,ppid=,etime=,stat=,wchan=,command= | grep antigravity.mjs | grep -v grep | while read -r pid ppid et rest; do
    s=$(echo "$et" | awk -F: '{print $NF+60*$(NF-1)}'); [ "$s" -ge 8 ] && echo "$pid"
  done > old.txt
  for p in $(cat old.txt); do
    case "$seen" in *" $p "*) continue;; esac
    seen="$seen$p "
    echo "=== old process $p"; ps -o pid,ppid,etime,stat,wchan,command -p "$p" | cut -c1-200
    for q in $p $(pgrep -P "$p"); do
      echo "--- $q"; ps -o pid,ppid,etime,stat,wchan,command -p "$q" | cut -c1-200
      lsof -nP -p "$q" -a -d 0,1,2,3,4,5 2>/dev/null
      sudo -n sample "$q" 1 -mayDie 2>/dev/null | sed -n '/Call graph/,/Total number/p' | head -60
    done
  done
  sleep 2
done
wait $pids
