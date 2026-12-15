#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 24.04 server for Lesson Studio. Run as root:  bash setup-server.sh
# Safe to run twice. It installs the system pieces only; the app itself is installed by deploy.sh (run as the "lesson" user).
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then echo "Run this as root (use: sudo bash setup-server.sh)"; exit 1; fi

echo "== 1/8 Updating the system"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get upgrade -y
apt-get install -y ca-certificates curl gnupg git ufw build-essential python3 python3-dev python3-venv python3-pip fonts-dejavu-core debian-keyring debian-archive-keyring apt-transport-https unattended-upgrades

echo "== 2/8 Swap file (video work can use a lot of memory for a moment)"
if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "== 3/8 Firewall: only SSH, web and secure web"
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

echo "== 4/8 Node.js 24"
if ! command -v node >/dev/null || ! node -v | grep -q '^v24'; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y nodejs
fi

echo "== 5/8 Caddy (the front door: gets the https certificate by itself later)"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi

echo "== 6/8 The 'lesson' user, folders and the video maker's Python environment"
id lesson >/dev/null 2>&1 || adduser --disabled-password --gecos "" lesson
mkdir -p /opt/lesson-studio /var/lib/lesson-studio/work /etc/lesson-studio
chmod 700 /var/lib/lesson-studio
chown lesson:lesson /opt/lesson-studio /var/lib/lesson-studio /var/lib/lesson-studio/work
chown root:lesson /etc/lesson-studio && chmod 750 /etc/lesson-studio
if [ ! -d /opt/venv ]; then python3 -m venv /opt/venv; fi
/opt/venv/bin/pip install --upgrade pip playwright
# The libraries Chromium needs (this part needs root; the browser itself is downloaded later by deploy.sh).
/opt/venv/bin/playwright install-deps chromium
chown -R lesson:lesson /opt/venv
# Lets deploy.sh (run as "lesson") restart just these two programs, and nothing else.
echo 'lesson ALL=(root) NOPASSWD: /usr/bin/systemctl restart lesson-web lesson-worker' > /etc/sudoers.d/lesson
chmod 440 /etc/sudoers.d/lesson

echo "== 7/8 A read-only key so this server can download the code from GitHub"
sudo -u lesson mkdir -p /home/lesson/.ssh
if [ ! -f /home/lesson/.ssh/github_deploy ]; then
  sudo -u lesson ssh-keygen -t ed25519 -f /home/lesson/.ssh/github_deploy -N "" -C "lesson-studio-server-deploy" -q
fi
sudo -u lesson bash -c 'cat > /home/lesson/.ssh/config <<EOF
Host github.com
  IdentityFile ~/.ssh/github_deploy
  IdentitiesOnly yes
  StrictHostKeyChecking accept-new
EOF
chmod 600 /home/lesson/.ssh/config'

echo "== 8/8 Done. Copy these into place next."
echo
echo "Add this key at GitHub: your repository, Settings, Deploy keys, Add deploy key (leave 'Allow write access' OFF):"
echo
cat /home/lesson/.ssh/github_deploy.pub
echo
echo "Then follow deploy/README.md from step 2."
