"""Run a command inside a board over its forwarded SSH port.
usage: python tools/gssh.py <port> <user> <password> <command...>
"""
import sys, paramiko
port, user, pw, cmd = int(sys.argv[1]), sys.argv[2], sys.argv[3], ' '.join(sys.argv[4:])
c = paramiko.SSHClient()
c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
c.connect('127.0.0.1', port=port, username=user, password=pw, timeout=20, banner_timeout=60, auth_timeout=60, look_for_keys=False, allow_agent=False)
_, out, err = c.exec_command(cmd, timeout=120)
sys.stdout.buffer.write(out.read()); sys.stdout.buffer.write(err.read())
c.close()
