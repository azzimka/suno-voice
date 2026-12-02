#!/usr/bin/env bash
set -euo pipefail

# One-time setup script for an Ubuntu/Debian Oracle Cloud VM (ARM64 or x86_64).
# Run as: sudo bash setup-ubuntu.sh

APP_DIR="/opt/sona"
RUN_USER="${SUDO_USER:-ubuntu}"

echo "[1/5] Installing Python, Caddy, rsync, and UFW..."
apt-get update -y
apt-get install -y python3 python3-venv python3-pip rsync caddy ufw

echo "[2/5] Preparing $APP_DIR directories..."
mkdir -p "$APP_DIR/backend" "$APP_DIR/data"
chown -R "$RUN_USER:$RUN_USER" "$APP_DIR"

echo "[3/5] Allowing HTTP/HTTPS in UFW and Oracle iptables..."
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

# Oracle Cloud Ubuntu images sometimes include a default REJECT rule in iptables
if iptables -L INPUT -n --line-numbers | grep -q "REJECT"; then
  iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT || true
  iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT || true
  if command -v netfilter-persistent >/dev/null 2>&1; then
    netfilter-persistent save || true
  fi
fi

echo "[4/5] Installing systemd service..."
cp "$(dirname "$0")/sona-backend.service" /etc/systemd/system/sona-backend.service
sed -i "s/^User=.*/User=$RUN_USER/" /etc/systemd/system/sona-backend.service
sed -i "s/^Group=.*/Group=$RUN_USER/" /etc/systemd/system/sona-backend.service
systemctl daemon-reload
systemctl enable sona-backend

echo "[5/5] Next steps:"
echo "  1. Create $APP_DIR/.env with GROQ_API_KEY, SONA_CORS_ORIGINS, and SONA_DB_PATH=/opt/sona/data/sona.db"
echo "  2. Edit /etc/caddy/Caddyfile with your API domain (see deploy/oracle/Caddyfile) and run: sudo systemctl reload caddy"
echo "  3. Add your Oracle Cloud Security List ingress rules for TCP 80 and 443 in OCI Console."
echo "  4. Allow $RUN_USER to restart sona-backend without password (for GitHub Actions CD):"
echo "     echo '$RUN_USER ALL=(ALL) NOPASSWD: /bin/systemctl restart sona-backend, /bin/systemctl is-active sona-backend' | sudo tee /etc/sudoers.d/sona-deploy"
