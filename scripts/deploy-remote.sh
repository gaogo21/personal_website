#!/bin/bash
# Invoked by ./deploy over SSH. Code-only deployment; never import local data.
set -Eeuo pipefail
id=${1:?release ID required}
digest=${2:?SHA256 required}
[[ "$id" =~ ^[0-9]{8}T[0-9]{6}Z-[0-9a-f]{8}$ && "$digest" =~ ^[0-9a-f]{64}$ ]]
base=/opt/personal-website
archive="$base/incoming/$id.tgz"
stage="$base/staging/$id"
backup="$base/backups/$id"
export PATH="$base/runtime/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
exec 9>"$base/deploy.lock"
flock -n 9 || { echo 'Another deployment is running.' >&2; exit 1; }
new_live=0
stopped=0
was_active=0
systemctl is-active --quiet personal-website.service && was_active=1
finish() {
  result=$?
  trap - EXIT INT TERM
  set +e
  if (( result != 0 && stopped )); then
    echo 'Deployment failed; restoring previous code. Database is not restored.' >&2
    systemctl stop personal-website.service
    if [[ -d "$backup" ]]; then
      if [[ -d "$base/app" ]]; then mv "$base/app" "$base/staging/failed-$id"; fi
      mv "$backup" "$base/app"
    elif (( new_live )); then
      mv "$base/app" "$base/staging/failed-$id"
    fi
    if (( was_active )); then systemctl start personal-website.service; fi
  fi
  rm -rf -- "$stage" "$base/staging/failed-$id"
  rm -f -- "$archive" "$base/incoming/$id.sh"
  exit "$result"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
test -f /var/lib/personal-website/content.sqlite
test -f /etc/personal-website/environment
available=$(df -Pk "$base" | awk 'NR==2 {print $4}')
(( available > 1048576 )) || { echo 'At least 1 GiB free space is required.' >&2; exit 1; }
echo "$digest  $archive" | sha256sum --check --status
mkdir -m 755 "$stage"
tar -xzf "$archive" --no-same-owner -C "$stage"
test -f "$stage/server/start.js"
test -f "$stage/dist/index.html"
test ! -e "$stage/.fieldnotes"
cd "$stage"
npm ci --omit=dev --no-audit --no-fund --cache "$base/npm-cache"
# Test startup with a disposable database, never the production data directory.
python3 - <<'PY'
import os, subprocess, tempfile, urllib.request, re, json
with tempfile.TemporaryDirectory(prefix='personal-website-preflight-') as data:
    env={**os.environ,'FIELDNOTES_DATA':data,'PORT':'0','FIELDNOTES_HOST':'127.0.0.1','FIELDNOTES_PUBLIC_ORIGIN':''}
    with tempfile.TemporaryFile(mode='w+') as log:
        p=subprocess.Popen(['node','server/start.js'],env=env,stdout=subprocess.PIPE,stderr=log,text=True)
        try:
            # select prevents an indefinitely blocked startup from stopping deployment.
            import select
            if not select.select([p.stdout],[],[],20)[0]: raise RuntimeError('Startup timed out')
            line=p.stdout.readline()
            match=re.search(r'http://127\.0\.0\.1:\d+',line)
            if not match: raise RuntimeError('Startup failed: '+line)
            with urllib.request.urlopen(match[0]+'/api/session',timeout=10) as response:
                assert json.load(response)['setup'] is True
            print('Preflight passed with disposable database.',flush=True)
        finally:
            p.terminate()
            try: p.wait(timeout=10)
            except subprocess.TimeoutExpired: p.kill(); p.wait()
PY
chown -R root:root "$stage"
chmod -R go-w "$stage"
cd "$base"
# Rotate only managed code backups; data lives outside this tree.
python3 - <<'PY'
from pathlib import Path
import re, shutil
base=Path('/opt/personal-website/backups')
if Path('/opt/personal-website/app').exists():
    backups=sorted(p for p in base.iterdir() if p.is_dir() and not p.is_symlink() and re.fullmatch(r'\d{8}T\d{6}Z-[0-9a-f]{8}',p.name))
    while len(backups)>=3:
        old=backups.pop(0)
        print('Removing oldest code backup:',old.name,flush=True)
        shutil.rmtree(old)
PY
stopped=1
systemctl stop personal-website.service
if [[ -d "$base/app" ]]; then mv "$base/app" "$backup"; fi
new_live=1
mv "$stage" "$base/app"
systemctl start personal-website.service
healthy=0
for attempt in $(seq 1 30); do
  if systemctl is-active --quiet personal-website.service && curl -fsS --max-time 2 http://127.0.0.1:5186/api/session 2>/dev/null | python3 -c 'import json,sys; assert json.load(sys.stdin)["setup"] is False' 2>/dev/null; then
    healthy=1
    break
  fi
  sleep 1
done
(( healthy )) || { echo 'Production health check failed.' >&2; exit 1; }
stopped=0
echo "Release $id is live; database remains /var/lib/personal-website/content.sqlite"
