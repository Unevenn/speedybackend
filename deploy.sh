#!/bin/bash

# -----------------------------
# Deploy script
# -----------------------------

# Sunucu bilgileri
USER="root"
HOST="142.132.232.113"
REMOTE_DIR="/home/speedy_backend"
SSH_KEY="$HOME/.ssh/deploy_key"  # Şifresiz bağlantı için private key

# PM2'nin tam yolu
PM2_PATH="/root/.nvm/versions/node/v24.5.0/bin/pm2"

# Dosyaları rsync ile gönder (exclude.txt kullanılıyor)
rsync -avz --delete --exclude-from='exclude.txt' ./ -e "ssh -i $SSH_KEY" $USER@$HOST:$REMOTE_DIR

# Sunucuda npm install ve PM2 restart
ssh -i $SSH_KEY $USER@$HOST "export PATH=/root/.nvm/versions/node/v24.5.0/bin:\$PATH && cd $REMOTE_DIR && $PM2_PATH restart all"


echo "✅ Deploy tamamlandı!"
