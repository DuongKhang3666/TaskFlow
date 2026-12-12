#!/bin/sh
# Starts dockerd (DinD) in the background, waits until it answers, then runs sshd in the foreground.
set -eu

: "${DEPLOY_PUBLIC_KEY:?DEPLOY_PUBLIC_KEY must contain the public SSH key allowed to deploy}"

# Key-only access for the deploy user.
ssh_dir=/home/deploy/.ssh
mkdir -p "$ssh_dir"
printf '%s\n' "$DEPLOY_PUBLIC_KEY" >"$ssh_dir/authorized_keys"
chown -R deploy:deploy "$ssh_dir"
chmod 700 "$ssh_dir"
chmod 600 "$ssh_dir/authorized_keys"

# Host keys are generated once per container (the volume does not persist /etc/ssh on purpose).
ssh-keygen -A >/dev/null

mkdir -p /opt/taskflow
chown deploy:deploy /opt/taskflow

# Unix socket only: no unauthenticated TCP listener, no TLS cert generation. The socket group is `docker`.
dockerd-entrypoint.sh dockerd --host=unix:///var/run/docker.sock >/var/log/dockerd.log 2>&1 &

echo "fake-vps: waiting for the inner Docker daemon..."
attempt=0
until docker info >/dev/null 2>&1; do
  attempt=$((attempt + 1))
  if [ "$attempt" -ge 60 ]; then
    echo "fake-vps: dockerd did not become ready, last log lines:" >&2
    tail -n 30 /var/log/dockerd.log >&2
    exit 1
  fi
  sleep 1
done
echo "fake-vps: dockerd ready, starting sshd on :22"

exec /usr/sbin/sshd -D -e
