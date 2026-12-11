# 1. Recupera l'ID del nodo Garage
NODE_ID=$(docker compose exec garage /garage status | awk '/NO ROLE ASSIGNED/ {print $1}')

# 2. Assegna capacità e zona al nodo singolo
docker compose exec garage /garage layout assign -z dc1 -c 3G $NODE_ID
docker compose exec garage /garage layout apply --version 1

# 3. Crea il bucket per le carte e abilita l'accesso web (così <img src="..."> carica le foto direttamente!)
docker compose exec garage /garage bucket create yugioh-cards
docker compose exec garage /garage bucket website --allow yugioh-cards

# 4. Crea la chiave API e autorizzala sul bucket
docker compose exec garage /garage key create ygo-app-key
docker compose exec garage /garage bucket allow --read --write --owner yugioh-cards --key ygo-app-key
