# "Fake VPS" (spec 12.5, ADR-23): Docker-in-Docker + OpenSSH. It accepts deploys over SSH exactly like a
# real server: key-only login for the `deploy` user, which belongs to the `docker` group.
FROM docker:27-dind

# --upgrade: the dind base ships an older openssh-client-common that conflicts with openssh-server.
RUN apk add --no-cache --upgrade openssh-server openssh-client-common bash curl
RUN (getent group docker >/dev/null || addgroup -S docker) \
 && adduser -D -s /bin/bash deploy \
 && addgroup deploy docker \
 # sshd refuses locked accounts even for key logins: give `deploy` a random password nobody knows.
 && echo "deploy:$(head -c 32 /dev/urandom | base64)" | chpasswd \
 && mkdir -p /opt/taskflow \
 && chown deploy:deploy /opt/taskflow

RUN printf '%s\n' \
      'Port 22' \
      'PasswordAuthentication no' \
      'KbdInteractiveAuthentication no' \
      'PubkeyAuthentication yes' \
      'PermitRootLogin no' \
      'AllowUsers deploy' \
      'X11Forwarding no' \
      'AllowTcpForwarding no' \
      > /etc/ssh/sshd_config

COPY entrypoint.sh /usr/local/bin/fake-vps-entrypoint.sh
RUN chmod +x /usr/local/bin/fake-vps-entrypoint.sh

EXPOSE 22 80 443
ENTRYPOINT ["fake-vps-entrypoint.sh"]
