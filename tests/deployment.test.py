"""Exercise deployment rotation and rollback in an isolated Linux temp directory.

Run: python3 tests/deployment.test.py (requires node and flock).
Service management, npm and HTTP health checks are stubbed; no real service or
production database is accessed. The shell deployment state machine is real.
"""
import hashlib
import io
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import unittest


@unittest.skipUnless(shutil.which('flock') and shutil.which('node'), 'Linux, flock and Node.js required')
class DeploymentTest(unittest.TestCase):
    def test_rotation_failures_and_data_isolation(self):
        with tempfile.TemporaryDirectory(prefix='website-deploy-test-') as tmp:
            root = Path(tmp)
            base = root / 'code'
            data = root / 'data'
            data.mkdir()
            (data / 'content.sqlite').write_bytes(b'production-data-must-stay-identical')
            (data / 'image-generation.key').write_bytes(b'unchanged-key')
            baseline = {p.name: p.read_bytes() for p in data.iterdir()}
            envfile = root / 'environment'
            envfile.write_text('test config')
            for name in ['incoming', 'staging', 'backups', 'app', 'runtime/bin']:
                (base / name).mkdir(parents=True)
            (base / 'app/version').write_text('original')
            running = root / 'running'
            running.touch()
            binpath = base / 'runtime/bin'

            def executable(name, text):
                path = binpath / name
                path.write_text('#!/bin/bash\nset -eu\n' + text)
                path.chmod(0o755)

            (binpath / 'node').symlink_to(shutil.which('node'))
            executable('npm', 'test ! -f fail-install\n')
            executable('chown', 'exit 0\n')
            executable('sleep', 'exit 0\n')
            executable('seq', 'echo 1\n')
            executable('systemctl', f'''case "$1" in
is-active) test -f '{running}';;
stop) rm -f '{running}';;
start) touch '{running}';;
*) exit 1;;
esac
''')
            executable('curl', f'''test ! -f '{base}/app/fail-health'
echo '{{"setup":false}}'
''')
            template = (Path(__file__).resolve().parents[1] / 'scripts/deploy-remote.sh').read_text()
            template = template.replace('/opt/personal-website', str(base))
            template = template.replace('/var/lib/personal-website', str(data))
            template = template.replace('/etc/personal-website/environment', str(envfile))
            script = root / 'remote.sh'
            script.write_text(template)
            server = b'''const http=require('node:http');
const s=http.createServer((q,r)=>{r.setHeader('Content-Type','application/json');r.end('{"setup":true}')});
s.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+s.address().port));
process.on('SIGTERM',()=>s.close());
'''

            def deploy(number, failure=None):
                identifier = f'20261206T1200{number:02d}Z-{number:08x}'
                archive = base / 'incoming' / (identifier + '.tgz')
                files = {'server/start.js': server, 'dist/index.html': b'hello', 'version': str(number).encode()}
                if failure:
                    files[failure] = b'fail'
                with tarfile.open(archive, 'w:gz') as tar:
                    for name, content in files.items():
                        member = tarfile.TarInfo(name)
                        member.size = len(content)
                        member.mode = 0o644
                        tar.addfile(member, io.BytesIO(content))
                digest = hashlib.sha256(archive.read_bytes()).hexdigest()
                result = subprocess.run(['bash', str(script), identifier, digest], capture_output=True, text=True, timeout=45)
                self.assertEqual({p.name: p.read_bytes() for p in data.iterdir()}, baseline)
                self.assertEqual(list((base / 'staging').iterdir()), [])
                self.assertEqual(list((base / 'incoming').iterdir()), [])
                self.assertTrue(running.exists())
                return result

            for number in range(1, 5):
                result = deploy(number)
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                self.assertEqual((base / 'app/version').read_text(), str(number))
                self.assertEqual(len(list((base / 'backups').iterdir())), min(number, 3))
            self.assertEqual(sorted((p / 'version').read_text() for p in (base / 'backups').iterdir()), ['1', '2', '3'])
            result = deploy(5, 'fail-install')
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual((base / 'app/version').read_text(), '4')
            result = deploy(6, 'fail-health')
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual((base / 'app/version').read_text(), '4')
            self.assertIn('restoring previous code', result.stderr)


if __name__ == '__main__':
    unittest.main()
